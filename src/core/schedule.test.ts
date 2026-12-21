import { describe, expect, it } from "vitest";
import { compile, compileCapacity, demandHours } from "./compile";
import { emptyPlan, projectExample, studentExample } from "./examples";
import { gridFromWeekday } from "./week-grid";
import { schedule } from "./schedule";
import { createNodeSolver } from "./solver-node";
import type { PlanInput } from "./schema";
import { quantizeDay, layoutDay } from "./layout";

const solver = createNodeSolver();
const START = "2026-12-07"; // a Monday

function simple(overrides: Partial<PlanInput> = {}): PlanInput {
  const base = studentExample(START);
  return {
    ...base,
    horizon: { start: START, end: "2026-12-13" },
    capacity: { weekday: [4, 4, 4, 4, 4, 4, 4], exceptions: [], stats: [] },
    work: [],
    modifiers: { ...base.modifiers, buffer: 0 },
    ...overrides,
  };
}

describe("capacity compile", () => {
  it("applies weekday template, exceptions, then buffer", () => {
    const p = simple({
      capacity: { weekday: [5, 5, 5, 5, 5, 2, 0], exceptions: [{ id: "a", from: "2026-12-08", to: "2026-12-08", op: "set", value: 0, label: "" }], stats: [] },
      modifiers: { ...simple().modifiers, buffer: 0.2 },
    });
    const days = compileCapacity(p);
    expect(days.map((d) => d.concrete)).toEqual([5, 0, 5, 5, 5, 2, 0]);
    expect(days[0].capacity).toBeCloseTo(4);
  });

  it("smears occurrence rules as expected value", () => {
    const p = simple({
      capacity: { weekday: [4, 4, 4, 4, 4, 4, 4], exceptions: [], stats: [{ id: "x", kind: "occurrences", count: 2, hoursEach: 3.5, from: START, to: "2026-12-13", label: "" }] },
    });
    const total = compileCapacity(p).reduce((s, d) => s + d.expected, 0);
    expect(total).toBeCloseTo(28 - 7);
  });

  it("applies fraction rules", () => {
    const p = simple({
      capacity: { weekday: [6, 6, 6, 6, 6, 6, 6], exceptions: [], stats: [{ id: "x", kind: "fraction", fullFraction: 0.5, reducedHours: 2, from: START, to: "2026-12-13", label: "" }] },
    });
    expect(compileCapacity(p)[0].expected).toBeCloseTo(4);
  });
});

describe("demand", () => {
  it("derived = Σ units×h × difficulty × volume", () => {
    expect(demandHours({ kind: "derived", items: [{ id: "a", label: "", units: 10, hoursPerUnit: 2 }], difficulty: 1.5, volume: 1.2 }, 10)).toBeCloseTo(36);
  });
  it("rate scales with window length", () => {
    expect(demandHours({ kind: "rate", hours: 7, per: "week" }, 14)).toBeCloseTo(14);
  });
});

describe("scheduler", () => {
  it("meets a feasible fixed demand inside its window", async () => {
    const s = await schedule(simple({ work: [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 10 }, priority: 1, deadline: "2026-12-11" }] }), solver);
    expect(s.status).toBe("ok");
    expect(s.buckets[0].allocated).toBeCloseTo(10);
    // nothing after the deadline
    expect(s.alloc[0][5] + s.alloc[0][6]).toBe(0);
    // capacity respected
    for (const d of s.days) expect(d.allocated).toBeLessThanOrEqual(d.capacity + 1e-9);
  });

  it("finishes N days before the deadline, inherited from the parent, and keeps the real deadline", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "p", name: "Exams", color: "#fff", deadline: "2026-12-12", finishEarly: 2, demand: { kind: "fixed", hours: 0 } },
          { id: "a", parent: "p", name: "A", color: "#fff", demand: { kind: "fixed", hours: 8 } },
        ],
      }),
      solver,
    );
    const a = s.buckets.find((b) => b.id === "a")!;
    expect(a).toMatchObject({ to: "2026-12-10", deadline: "2026-12-12", shortfall: 0 });
    // nothing on the two days before the deadline, nor on it
    expect(s.alloc[0][4] + s.alloc[0][5]).toBe(0);
    expect(s.explanation.some((l) => l.includes("2 days before its"))).toBe(true);
  });

  it("ignores a finish-early margin that leaves no days, with a warning", async () => {
    const s = await schedule(
      simple({ work: [{ id: "a", name: "A", color: "#fff", start: "2026-12-10", deadline: "2026-12-11", finishEarly: 5, demand: { kind: "fixed", hours: 2 } }] }),
      solver,
    );
    expect(s.buckets[0].to).toBe("2026-12-11");
    expect(s.issues.some((i) => i.message.includes("finishing 5 days early"))).toBe(true);
  });

  it("shrinks a range estimate toward its min when the week is tight, before anything is short", async () => {
    // 28h available; 20h fixed + 10h planned (4h at least) → the range gives 2h
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "A", color: "#fff", priority: 0.5, demand: { kind: "fixed", hours: 20 } },
          { id: "b", name: "B", color: "#fff", priority: 3, demand: { kind: "fixed", hours: 10, min: 4, max: 12 } },
        ],
      }),
      solver,
    );
    const [a, b] = s.buckets;
    expect(a).toMatchObject({ allocated: 20, shortfall: 0 });
    expect(b).toMatchObject({ allocated: 8, shortfall: 0, shrunk: 2, slack: 4, minDemand: 4 });
    expect(s.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(s.weeks.reduce((t, w) => t + w.slack, 0)).toBeCloseTo(4);
    expect(s.explanation.some((l) => l.includes("shrunk by 2h"))).toBe(true);
  });

  it("gets its planned time when there is room, and is short only below its min", async () => {
    const roomy = await schedule(simple({ work: [{ id: "b", name: "B", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10, min: 4 } }] }), solver);
    expect(roomy.buckets[0]).toMatchObject({ allocated: 10, shrunk: 0, slack: 6 });
    const tight = await schedule(
      simple({ capacity: { weekday: [3, 0, 0, 0, 0, 0, 0], exceptions: [], stats: [] }, work: [{ id: "b", name: "B", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10, min: 4 } }] }),
      solver,
    );
    expect(tight.buckets[0]).toMatchObject({ allocated: 3, shortfall: 1, shrunk: 0 });
    expect(tight.issues.some((i) => i.message.includes("short of its minimum 4h"))).toBe(true);
  });

  it("keeps items under 15 minutes in an overcommitted week (rounded up to one slot)", async () => {
    const s = await schedule(
      simple({
        modifiers: { ...simple().modifiers, minSession: 0.5 },
        work: [
          { id: "big", name: "Big", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 40 } },
          { id: "a", name: "Charge light", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10 / 60 } },
          { id: "b", name: "Send material", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10 / 60 } },
        ],
      }),
      solver,
    );
    const [big, a, b] = s.buckets;
    expect([a.demand, a.allocated, a.shortfall]).toEqual([0.25, 0.25, 0]);
    expect([b.allocated, b.shortfall]).toEqual([0.25, 0]);
    expect(big.allocated).toBeCloseTo(27.5);
  });

  it("cuts essential work only after everything else, inherited from its group, and says what got no time", async () => {
    // 28h available, 40h of work: the essential chores keep their time even at low priority
    const s = await schedule(
      simple({
        work: [
          { id: "study", name: "Study", color: "#fff", priority: 3, demand: { kind: "fixed", hours: 30 } },
          { id: "life", name: "Life", color: "#fff", priority: 0.5, essential: true, demand: { kind: "fixed", hours: 0 } },
          { id: "meals", parent: "life", name: "Meal prep", color: "#fff", demand: { kind: "fixed", hours: 6 } },
          { id: "chores", parent: "life", name: "Chores", color: "#fff", demand: { kind: "fixed", hours: 4 } },
          { id: "fun", name: "Fun", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 2 } },
        ],
      }),
      solver,
    );
    const by = Object.fromEntries(s.buckets.map((b) => [b.id, b]));
    expect(by.meals).toMatchObject({ essential: true, shortfall: 0 });
    expect(by.chores).toMatchObject({ essential: true, shortfall: 0 });
    expect(by.study.allocated).toBeCloseTo(18);
    expect(by.fun.allocated).toBe(0);
    expect(s.issues.some((i) => i.message === "1 item gets no time at all: Fun.")).toBe(true);
  });

  it("reports shortfall and cuts the low-priority bucket first", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "hi", name: "Hi", color: "#fff", demand: { kind: "fixed", hours: 20 }, priority: 2 },
          { id: "lo", name: "Lo", color: "#000", demand: { kind: "fixed", hours: 20 }, priority: 1 },
        ],
      }),
      solver,
    );
    expect(s.buckets[0].shortfall).toBeLessThan(0.25);
    expect(s.buckets[1].shortfall).toBeCloseTo(12, 0);
    expect(s.issues.some((i) => i.severity === "error")).toBe(true);
  });

  it("gives spare capacity to share buckets in proportion to weight", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "A", color: "#fff", demand: { kind: "share", weight: 1 }, priority: 1 },
          { id: "b", name: "B", color: "#000", demand: { kind: "share", weight: 3 }, priority: 1 },
        ],
        modifiers: { ...simple().modifiers, mixing: 1 },
      }),
      solver,
    );
    const [a, b] = s.buckets.map((x) => x.allocated);
    expect(a + b).toBeCloseTo(28, 0);
    expect(b / a).toBeGreaterThan(2);
  });

  it("respects minimum session length", async () => {
    const s = await schedule(
      simple({
        horizon: { start: START, end: START },
        capacity: { weekday: [3, 3, 3, 3, 3, 3, 3], exceptions: [], stats: [] },
        work: [
          { id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 2.75 }, priority: 1 },
          { id: "b", name: "B", color: "#000", demand: { kind: "fixed", hours: 2 }, priority: 1, minSession: 1 },
        ],
      }),
      solver,
    );
    for (const row of s.alloc) for (const h of row) expect(h === 0 || h >= 0.75 - 1e-9).toBe(true);
  });

  it("fixes past days to actuals on re-plan", async () => {
    const s = await schedule(
      simple({
        work: [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 14 }, priority: 1 }],
        replanFrom: "2026-12-09",
      }),
      solver,
      [{ id: "x", at: 0, kind: "checkin", workId: "a", date: START, hours: 1, block: "day" }],
    );
    expect(s.alloc[0][0]).toBe(1);
    expect(s.alloc[0][1]).toBe(0);
    expect(s.buckets[0].allocated).toBeCloseTo(14);
  });

  it("keeps weekly totals close to the ideal pace when days are below min session", async () => {
    // 10h over 4 identical weeks: ideal 2.5h/week; daily share (~0.36h) is below the 0.75h minimum
    const s = await schedule(
      simple({
        horizon: { start: START, end: "2027-01-03" },
        capacity: { weekday: [4, 4, 4, 4, 4, 1, 1], exceptions: [], stats: [] },
        work: [{ id: "a", name: "A", color: "#fff", demand: { kind: "fixed", hours: 10 }, priority: 1 }],
      }),
      solver,
    );
    // the pace comes in ~1h30 sittings (TODO 14), so a week can be one sitting over or under
    for (const w of s.weeks) expect(Math.abs(w.hours[0] - 2.5)).toBeLessThanOrEqual(1);
  });

  it("explains a reversed horizon instead of failing", async () => {
    const s = await schedule(simple({ horizon: { start: "2026-12-13", end: START } }), solver);
    expect(s.days).toHaveLength(0);
    expect(s.issues.some((i) => i.severity === "error" && /ends before it starts/.test(i.message))).toBe(true);
  });

  it("handles a plan with no subjects", async () => {
    const s = await schedule(simple(), solver);
    expect(s.status).toBe("ok");
    expect(s.days.every((d) => d.allocated === 0)).toBe(true);
  });

  it("solves the full student example quickly", async () => {
    const s = await schedule(studentExample(START), solver);
    expect(s.status).not.toBe("failed");
    expect(s.solveMs).toBeLessThan(10_000);
    const plan = compile({ ...studentExample(START), actuals: [] });
    for (const b of plan.buckets) for (let d = 0; d < plan.days.length; d++) if (!b.days.includes(d)) expect(s.alloc[b.index][d]).toBe(0);
  });
});

describe("layout", () => {
  it("quantizes to 15 min without exceeding capacity", () => {
    const q = quantizeDay([1.3, 1.3, 1.3], 3.9);
    expect(q.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(3.9);
    for (const h of q) expect((h * 4) % 1).toBe(0);
  });
  it("blocks mode yields one session per bucket", () => {
    const s = layoutDay([
      { bucketIndex: 0, hours: 3, minSession: 0.75, mixing: 0, deadlineRank: 0 },
      { bucketIndex: 1, hours: 2, minSession: 0.75, mixing: 0, deadlineRank: 1 },
    ]);
    expect(s).toHaveLength(2);
  });
  it("a task's own mixing decides its pieces, not the day's average", () => {
    const s = layoutDay([
      { bucketIndex: 0, hours: 3, minSession: 0.5, mixing: 0, deadlineRank: 0 },
      { bucketIndex: 1, hours: 2, minSession: 0.5, mixing: 1, deadlineRank: 1 },
      { bucketIndex: 2, hours: 2, minSession: 0.5, mixing: 1, deadlineRank: 2 },
    ]);
    expect(s.filter((x) => x.bucketIndex === 0)).toHaveLength(1);
    expect(s.filter((x) => x.bucketIndex === 1).length).toBeGreaterThan(1);
  });
});

describe("mixing at its minimum", () => {
  it("a short task (a sitting or less left) is one session: never 15m on four days", () => {
    const p = emptyPlan("2026-12-07");
    p.horizon.end = "2026-12-13";
    p.capacity.weekGrid = gridFromWeekday([3, 3, 3, 3, 3, 3, 3], 9);
    p.capacity.weekday = [3, 3, 3, 3, 3, 3, 3];
    p.work = [
      { id: "scrum", name: "Scrum Work", color: "#222222", demand: { kind: "fixed", hours: 1.25 }, minSession: 0.25, mixing: 0 },
      { id: "long", name: "Long", color: "#222222", demand: { kind: "fixed", hours: 6 }, minSession: 0.25, mixing: 0 },
      { id: "mixed", name: "Mixed", color: "#222222", demand: { kind: "fixed", hours: 1.25 }, minSession: 0.25, mixing: 0.25 },
      { id: "daily", name: "Daily", color: "#222222", demand: { kind: "rate", hours: 3, per: "week" }, minSession: 0.25, mixing: 0 },
    ];
    const plan = compile({ ...p, actuals: [] });
    const min = (id: string) => plan.buckets.find((b) => b.bucket.id === id)!.minSession;
    expect(min("scrum")).toBe(1.25);
    // longer ones, a little mixing, or a rate keep their own minimum (blocks stay a preference)
    expect([min("long"), min("mixed"), min("daily")]).toEqual([0.25, 0.25, 0.25]);
  });
});

describe("nested work example", () => {
  it("schedules every part, inside inherited deadlines, with no shortfall", async () => {
    const input = projectExample(START);
    const s = await schedule(input, solver);
    expect(s.status).toBe("ok");
    const ids = s.buckets.map((b) => b.id);
    // parents without own time are not scheduled; the launch's own 2h is
    expect(ids).not.toContain("stab");
    expect(ids).toContain("app");
    expect(ids).toContain("pages");
    for (const b of s.buckets) if (b.mode === "fixed") expect(b.shortfall).toBeLessThan(0.25);
    // "Pages" inherits the launch deadline (day 25); "Release build" sets an earlier one (day 20)
    expect(s.buckets.find((b) => b.id === "pages")!.to).toBe(input.work.find((w) => w.id === "app")!.deadline);
    expect(s.buckets.find((b) => b.id === "build")!.to).toBe(input.work.find((w) => w.id === "build")!.deadline);
    // ~2 s alone, past 5 s with every core test in parallel
  }, 20_000);
});

describe("dependencies", () => {
  const fixedH = (hours: number) => ({ kind: "fixed" as const, hours });
  const finishDay = (s: Awaited<ReturnType<typeof schedule>>, i: number) => {
    let cum = 0;
    return s.alloc[i].findIndex((h) => (cum += h) >= s.buckets[i].demand - 0.01);
  };
  const firstDay = (s: Awaited<ReturnType<typeof schedule>>, i: number) => s.alloc[i].findIndex((h) => h > 0);

  it("starts work only once what it waits for is done, same day allowed, prerequisite first", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "A", color: "#fff", demand: fixedH(6) },
          { id: "b", name: "B", color: "#000", demand: fixedH(6), after: ["a"] },
        ],
      }),
      solver,
    );
    expect(s.buckets.map((b) => b.shortfall)).toEqual([0, 0]);
    const aDone = finishDay(s, 0);
    expect(firstDay(s, 1)).toBeGreaterThanOrEqual(aDone);
    for (const day of s.days) {
      const order = day.sessions.map((x) => x.bucketIndex);
      if (order.includes(0) && order.includes(1)) expect(order.lastIndexOf(0)).toBeLessThan(order.indexOf(1));
    }
    expect(s.explanation.some((l) => l.startsWith("B:") && l.includes("after A"))).toBe(true);
  });

  it("runs the parts of an in-order group one after another", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "g", name: "G", color: "#fff", demand: fixedH(0), inOrder: true },
          { id: "p1", parent: "g", name: "P1", color: "#fff", demand: fixedH(3) },
          { id: "p2", parent: "g", name: "P2", color: "#fff", demand: fixedH(3) },
          { id: "p3", parent: "g", name: "P3", color: "#fff", demand: fixedH(3) },
        ],
      }),
      solver,
    );
    for (const i of [1, 2]) expect(firstDay(s, i)).toBeGreaterThanOrEqual(finishDay(s, i - 1));
    expect(s.buckets.every((b) => b.shortfall === 0)).toBe(true);
  });

  it("fills small gaps with work that is ready while bigger work waits", async () => {
    // B (8h) waits for A (8h); C (2h) has no prerequisites and should not be pushed behind them
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "A", color: "#fff", demand: fixedH(8) },
          { id: "b", name: "B", color: "#fff", demand: fixedH(8), after: ["a"] },
          { id: "c", name: "C", color: "#fff", demand: fixedH(2), deadline: "2026-12-09" },
        ],
      }),
      solver,
    );
    expect(s.buckets.every((b) => b.shortfall === 0)).toBe(true);
    expect(firstDay(s, 1)).toBeGreaterThanOrEqual(finishDay(s, 0));
  });

  it("reports a chain that cannot fit before a deadline", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "Audit", color: "#fff", demand: fixedH(10) },
          { id: "b", name: "Build", color: "#fff", demand: fixedH(4), after: ["a"], deadline: "2026-12-08" },
        ],
      }),
      solver,
    );
    expect(s.issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/^Build can’t be finished by .*it waits on Audit\./));
    expect(s.buckets[1].allocated).toBe(0);
  });

  it("ignores loops with a warning instead of failing", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "a", name: "A", color: "#fff", demand: fixedH(2), after: ["b"] },
          { id: "b", name: "B", color: "#fff", demand: fixedH(2), after: ["a"] },
        ],
      }),
      solver,
    );
    expect(s.status).toBe("ok");
    expect(s.issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/wait for each other/));
  });
});

describe("work past the plan's end", () => {
  it("gets no time, isn't short or overcommitted, and the plan says why in an info note", async () => {
    const s = await schedule(
      simple({
        work: [
          { id: "late", name: "Inscribir eventos", color: "#fff", priority: 1, deadline: "2027-01-20", demand: { kind: "fixed", hours: 20 } },
          { id: "in", name: "Essay", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 2 } },
        ],
      }),
      solver,
    );
    expect(s.buckets.map((b) => b.id)).toEqual(["in"]);
    expect(s.afterEnd?.map((a) => a.workId)).toEqual(["late"]);
    expect(s.overcommit).toBeNull();
    const note = s.issues.find((i) => i.message.includes("Inscribir eventos"));
    expect(note?.severity).toBe("info");
    expect(note?.message).toBe("1 task isn't planned: Inscribir eventos (due Jan 20), after the plan ends Dec 13. Extend the plan to plan it.");
    expect(s.issues.filter((i) => i.severity !== "info")).toEqual([]);
  });
});

describe("a solver that runs out of time (TODO 'Before more days' A1)", () => {
  // the real solver, except that the whole-number model "times out" with the plan it had
  const timingOut = (had: (lp: string) => Promise<Record<string, number>>) => ({
    name: "timing out",
    async solve(lp: string, o?: Parameters<typeof solver.solve>[1]) {
      if (/^Binary|^General/m.test(lp)) return { status: "Time limit reached", objective: 0, values: await had(lp) };
      return solver.solve(lp, o);
    },
  });
  const plan = () => studentExample("2026-12-07");

  it("shows the relaxed plan, with a warning, when the plan it had is poor (here: empty)", async () => {
    const s = await schedule(plan(), timingOut(async () => ({})));
    expect(s.status).toBe("partial");
    expect(s.days.reduce((a, d) => a + d.allocated, 0)).toBeGreaterThan(10);
    expect(s.issues.some((i) => i.severity === "warning" && /ran out of time with a poor plan/.test(i.message))).toBe(true);
  });

  it("keeps the plan it had when it's close to the relaxed one", async () => {
    const s = await schedule(plan(), timingOut(async (lp) => (await solver.solve(lp)).values));
    expect(s.issues.some((i) => /poor plan/.test(i.message))).toBe(false);
    expect(s.issues.some((i) => /Solver stopped early/.test(i.message))).toBe(true);
  });
});

describe("many 'after' links (TODO 'Before more days' A2)", () => {
  it("says so for a chain with open windows (it can't be rewritten as dates), and suggests dates", async () => {
    const p = studentExample("2026-12-07");
    // 12 small parts, each after the one before, over the whole plan: one switch per waiting task per day
    const parent = p.work[0].id;
    for (let i = 0; i < 40; i++)
      p.work.push({ id: `chain${i}`, name: `Part ${i}`, color: "#60a5fa", parent, demand: { kind: "fixed", hours: 0.5 }, ...(i > 0 && { after: [`chain${i - 1}`] }) });
    // the warning comes from the model's size: no need to solve it here (it is slow, as it says)
    const stub = { name: "stub", solve: async () => ({ status: "Optimal", objective: 0, values: {} }) };
    const s = await schedule(p, stub);
    expect(s.issues.some((i) => /Many tasks wait for others/.test(i.message))).toBe(true);
    const plain = await schedule(studentExample("2026-12-07"), stub);
    expect(plain.issues.some((i) => /Many tasks wait for others/.test(i.message))).toBe(false);
  });
});
