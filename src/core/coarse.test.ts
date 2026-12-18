import { describe, expect, it } from "vitest";
import { coarseLayout, farCellStarts, nearEndDate, nearEndFor, roundCells, spreadCell } from "./coarse";
import { acceptEntry } from "./accept";
import type { LogEntry } from "./log";
import { compile } from "./compile";
import { addDays, weekdayIndex } from "./dates";
import { emptyPlan } from "./examples";
import { buildModel } from "./model";
import { schedule, solveInput } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();

/** Mon 7 Dec 2026 to Sun 28 Feb 2027 (12 weeks), 4 h a day */
function plan(work: PlanInput["work"]): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2027-02-28";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  p.work = work;
  return PlanInputSchema.parse(p);
}
const task = (id: string, hours: number, more: Partial<PlanInput["work"][number]> = {}): PlanInput["work"][number] => ({ id, name: id, color: "#60a5fa", demand: { kind: "fixed", hours }, ...more });
const compiled = (p: PlanInput) => compile(solveInput(p, []));

describe("two-level horizon: the far cells (coarse.ts)", () => {
  it("ends the near window on a Sunday and groups the rest by calendar week, then by four", () => {
    const c = compiled(plan([task("a", 10)]));
    const l = coarseLayout(c, { near: 10, monthAfterWeeks: 6 }, "2026-12-07")!;
    // 10 days from Mon 7 Dec reach Wed 16 Dec: the near window runs to Sun 20 Dec
    expect(c.days[l.nearEnd].date).toBe("2026-12-20");
    const span = (k: number) => [c.days[l.cells[k].days[0]].date, c.days[l.cells[k].days.at(-1)!].date];
    // weeks until 6 weeks from today (Mon 18 Jan) and on to the four-week grid's next line (Mon 1 Feb),
    // then four-week cells (the last one shorter, at the end)
    expect(l.cells.map((_, k) => span(k))).toEqual([
      ["2026-12-21", "2026-12-27"],
      ["2026-12-28", "2027-01-03"],
      ["2027-01-04", "2027-01-10"],
      ["2027-01-11", "2027-01-17"],
      ["2027-01-18", "2027-01-24"],
      ["2027-01-25", "2027-01-31"],
      ["2027-02-01", "2027-02-28"],
    ]);
    for (const cell of l.cells) for (const d of cell.days) expect(l.cellOf[d]).toBe(cell.index);
    expect(l.cellOf.slice(0, l.nearEnd + 1).every((k) => k === -1)).toBe(true);
  });

  it("reaches the latest deadline of the plan's own work, not of generated work, and never less than two weeks", () => {
    const own = compiled(plan([task("a", 4, { deadline: "2027-01-13" }), task("rep@2027-02-20", 1, { deadline: "2027-02-20" })]));
    expect(nearEndDate(own, { near: "deadline" }, "2026-12-07")).toBe("2027-01-17");
    const early = compiled(plan([task("a", 4, { deadline: "2026-12-09" })]));
    expect(nearEndDate(early, { near: "deadline" }, "2026-12-07")).toBe("2026-12-20");
    // a deadline at the end, with no cap: nothing left to coarsen
    const late = compiled(plan([task("a", 4, { deadline: "2027-02-27" })]));
    expect(nearEndDate(late, { near: "deadline", maxNearDays: Infinity }, "2026-12-07")).toBeNull();
  });

  it("caps the near window at maxNearDays (8 weeks by default), to that week's Sunday", () => {
    // due Feb 27, 12 weeks out: the near window stops at 8 weeks (Mon 7 Dec + 55 days = Sun 31 Jan)
    const late = compiled(plan([task("a", 4, { deadline: "2027-02-27" })]));
    expect(nearEndDate(late, { near: "deadline" }, "2026-12-07")).toBe("2027-01-31");
    // from a Thursday, 20 days reach Mon 28 Dec: that week's Sunday
    expect(nearEndDate(late, { near: "deadline", maxNearDays: 20 }, "2026-12-10")).toBe("2027-01-03");
    // never below the floor, and a deadline inside the cap is kept
    expect(nearEndDate(late, { near: "deadline", maxNearDays: 7 }, "2026-12-07")).toBe("2026-12-20");
    const mid = compiled(plan([task("a", 4, { deadline: "2027-01-13" })]));
    expect(nearEndDate(mid, { near: "deadline" }, "2026-12-07")).toBe("2027-01-17");
  });

  it("keeps the accepted plan's boundary unless the deadlines need it later or it's two weeks or more too long (hold)", () => {
    const c = compiled(plan([task("a", 4, { deadline: "2027-01-13" })]));
    const at = (anchor?: string, o = {}) => nearEndFor(c.buckets, undefined, { near: "deadline", ...o }, "2026-12-07", "2027-02-28", anchor);
    // what the deadline needs: Sun 17 Jan
    expect(at()).toBe("2027-01-17");
    // a week more: kept; two weeks more: back to what's needed
    expect(at("2027-01-24")).toBe("2027-01-24");
    expect(at("2027-01-31")).toBe("2027-01-17");
    // earlier than needed: it grows
    expect(at("2027-01-10")).toBe("2027-01-17");
    // past the cap (8 weeks to Sun 31 Jan): not kept
    expect(at("2027-01-24", { maxNearDays: 42 })).toBe("2027-01-17");
    // off
    expect(at("2027-01-24", { hold: 0 })).toBe("2027-01-17");
    // an anchor on another weekday counts as its week's Sunday
    expect(at("2027-01-20")).toBe("2027-01-24");
  });

  it("puts the four-week cells on a fixed grid, so a far day keeps its cell as today moves", () => {
    const o = { near: 14, monthAfterWeeks: 6 } as const;
    const cellsOn = (today: string) => {
      const starts = farCellStarts(addDays(today, 21 - weekdayIndex(today)), "2027-06-30", o, today);
      // the cell of each day from April on
      const of = (d: string) => starts.filter((x) => x <= d).pop();
      return ["2027-04-01", "2027-04-20", "2027-05-05", "2027-05-30", "2027-06-15"].map(of);
    };
    expect(cellsOn("2026-12-08")).toEqual(cellsOn("2026-12-15"));
    expect(cellsOn("2026-12-08")).toEqual(cellsOn("2027-01-05"));
    // and the cells after the grid's line are four weeks each
    const starts = farCellStarts("2027-01-04", "2027-06-30", o, "2026-12-07");
    const month = starts.filter((x) => x >= "2027-02-01");
    for (let i = 1; i < month.length; i++) expect(month[i]).toBe(addDays(month[i - 1], 28));
  });

  it("stores the boundary and the far cells with an accepted plan, and the next re-plan keeps that boundary", async () => {
    const p = plan([task("a", 6, { deadline: "2027-01-06" }), task("b", 10, { deadline: "2026-12-18" }), task("long", 30)]);
    const now = { date: "2026-12-07", minute: 0 };
    const co = { near: "deadline" as const };
    const s = await schedule(p, solver, [], { now, coarse: co });
    expect(s.stats.coarse?.nearEnd).toBe("2027-01-10");
    const acc = acceptEntry(s, "2026-12-07") as Extract<LogEntry, { kind: "accept" }>;
    expect(acc.near).toBe("2027-01-10");
    expect(acc.cells?.[0]).toEqual({ from: "2027-01-11", to: "2027-01-17" });
    expect(acc.cells?.length).toBe(s.stats.coarse?.farCells.length);
    // a's deadline a week earlier: the deadlines need Sun 3 Jan, the accepted plan's Sun 10 Jan is kept
    const earlier = structuredClone(p);
    earlier.work[0].deadline = "2026-12-30";
    expect((await schedule(earlier, solver, [acc], { now, coarse: co })).stats.coarse?.nearEnd).toBe("2027-01-10");
    // without the accepted plan, or with hold off, it moves
    expect((await schedule(earlier, solver, [], { now, coarse: co })).stats.coarse?.nearEnd).toBe("2027-01-03");
    expect((await schedule(earlier, solver, [acc], { now, coarse: { ...co, hold: 0 } })).stats.coarse?.nearEnd).toBe("2027-01-03");
  }, 60_000);

  it("plans the rest of a task due past the cap in the far cells", async () => {
    const p = plan([task("a", 30, { deadline: "2027-02-27" }), task("b", 20, { deadline: "2026-12-20" })]);
    const s = await schedule(p, solver, [], { now: { date: "2026-12-07", minute: 0 }, coarse: { near: "deadline" } });
    expect(s.stats.coarse?.nearEnd).toBe("2027-01-31");
    const a = s.alloc[s.buckets.findIndex((b) => b.id === "a")];
    const near = s.days.findIndex((d) => d.date > "2027-01-31");
    expect(a.reduce((x, h) => x + h, 0)).toBeCloseTo(30);
    expect(a.slice(near).reduce((x, h) => x + h, 0)).toBeGreaterThan(0);
    expect(s.buckets.every((b) => b.shortfall === 0)).toBe(true);
  }, 30_000);

  it("rounds a task's hours per cell to quarter hours and keeps its total", () => {
    const q = roundCells([1.1, 0.3, 2.37, 0.08, 0.15]);
    for (const h of q) expect(Math.abs(h * 4 - Math.round(h * 4))).toBeLessThan(1e-9);
    expect(q.reduce((a, h) => a + h, 0)).toBeCloseTo(4);
  });

  it("spreads a cell's hours onto its days within capacity and each task's days, in sittings", () => {
    const c = compiled(plan([task("a", 10, { minSession: 1 }), task("b", 6, { start: "2027-01-01", deadline: "2027-01-02" })]));
    const l = coarseLayout(c, { near: 14 }, "2026-12-07")!;
    const cell = l.cells.find((x) => x.days.some((d) => c.days[d].date === "2027-01-01"))!;
    const upper = c.buckets.map((b) => c.days.map((d) => (b.days.includes(d.index) ? Math.min(d.capacity, b.maxPerDay) : 0)));
    const s = spreadCell(c, cell, new Map([[0, 9], [1, 6]]), upper);
    expect(s.overflow).toBe(0);
    const a = s.alloc.get(0)!;
    const b = s.alloc.get(1)!;
    expect(a.reduce((x, h) => x + h, 0)).toBeCloseTo(9);
    expect(b.reduce((x, h) => x + h, 0)).toBeCloseTo(6);
    cell.days.forEach((d, k) => {
      expect(a[k] + b[k]).toBeLessThanOrEqual(c.days[d].capacity + 1e-9);
      if (b[k] > 0) expect(["2027-01-01", "2027-01-02"]).toContain(c.days[d].date);
      if (a[k] > 0) expect(a[k]).toBeGreaterThanOrEqual(1);
    });
  });

  it("leaves the model as it was without the option", () => {
    const c = compiled(plan([task("a", 10), task("b", 6, { after: ["a"] })]));
    expect(buildModel(c, { coarse: null }).lp).toBe(buildModel(c).lp);
  });

  it("plans far work per cell: its hours, inside its dates and each day's capacity", async () => {
    const p = plan([
      task("near", 20, { deadline: "2026-12-18" }),
      task("far", 30, { start: "2027-01-04", deadline: "2027-01-24", minSession: 1 }),
      task("long", 40),
    ]);
    const full = await schedule(p, solver);
    const s = await schedule(p, solver, [], { coarse: { near: 14, monthAfterWeeks: 6 } });
    expect(s.stats.coarse?.nearEnd).toBe("2026-12-20");
    expect(s.stats.binaries).toBeLessThan(full.stats.binaries);
    for (const b of s.buckets) {
      expect(b.shortfall).toBe(0);
      expect(b.allocated).toBeCloseTo(full.buckets.find((x) => x.id === b.id)!.allocated);
    }
    const far = s.buckets.findIndex((b) => b.id === "far");
    s.days.forEach((d, i) => {
      expect(d.allocated).toBeLessThanOrEqual(d.capacity + 1e-9);
      if (s.alloc[far][i] > 0) expect(d.date >= "2027-01-04" && d.date <= "2027-01-24").toBe(true);
    });
  });

  it("keeps 'after' order between far cells", async () => {
    // b waits for a; a can't be done before the week of 11 Jan (28 h at 4 h a day from 4 Jan)
    const p = plan([task("x", 8, { deadline: "2026-12-12" }), task("a", 28, { start: "2027-01-04" }), task("b", 12, { after: ["a"] })]);
    const s = await schedule(p, solver, [], { coarse: { near: 14 } });
    const [a, b] = ["a", "b"].map((id) => s.buckets.findIndex((x) => x.id === id));
    const firstB = s.alloc[b].findIndex((h) => h > 0);
    expect(s.buckets[b].allocated).toBeCloseTo(12);
    // b starts no earlier than the week (cell) a finishes in
    const doneA = s.buckets[a].doneDay!;
    expect(firstB).toBeGreaterThanOrEqual(doneA - s.days[doneA].weekday);
  });
});

describe("two-level horizon: day-by-day warnings for the near window only (coarse.ts nearWarnings)", () => {
  // Thursdays: tutoring 13:00–15:00 and an hour home; lunch at 14:00 may move only 60m later, so it's stuck every Thursday
  function stuck(): PlanInput {
    const p = plan([task("a", 10)]);
    p.events = [
      { id: "tut", title: "Tutoring", category: "class", weekdays: [3], start: "13:00", end: "15:00", place: "uni", after: 60 },
      { id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4, 5, 6], start: "14:00", end: "14:45", flex: { earlier: 0, later: 60 } },
    ];
    return PlanInputSchema.parse(p);
  }
  const lunch = (c: ReturnType<typeof compile>) => c.warnings.filter((w) => w.startsWith("Lunch"));
  const today = "2026-12-07";

  it("lists only near days with coarse, every day without it or with nearWarnings off", () => {
    const input = solveInput(stuck(), []);
    // near 14 days: to Sun 20 Dec, so Thu 10 and 17 Dec
    expect(lunch(compile(input, { lazy: { coarse: { near: 14 }, today } }))).toEqual([
      "Lunch can't move clear of Tutoring on Thu Dec 10, Thu Dec 17 (it may move 60m later), so it overlaps. Let it move further, or fix its time on those days.",
    ]);
    const all = lunch(compile(input));
    expect(all[0]).toContain("Thu Dec 10, Thu Dec 17, Thu Dec 24, Thu Dec 31 and 8 more");
    expect(lunch(compile(input, { lazy: { coarse: { near: 14, nearWarnings: false }, today } }))).toEqual(all);
    // lazy off: the same near window, from the compiled work
    expect(lunch(compile(input, { lazy: { coarse: { near: 14, lazy: false }, today } }))).toEqual(lunch(compile(input, { lazy: { coarse: { near: 14 }, today } })));
  });
});
