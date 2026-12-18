import { describe, expect, it } from "vitest";
import { compile, cutPast } from "./compile";
import { emptyPlan } from "./examples";
import type { LogEntry } from "./log";
import { buildModel } from "./model";
import { coarseLayout } from "./coarse";
import { schedule, solveInput, type Schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

/**
 * Compile from today (compile.ts `fromToday`, cutPast; planning/two-level.md item 2): with `coarse`,
 * the settled days before today are left out of the model, and what the log has there is a constant.
 */
const solver = createNodeSolver();

/** Mon 7 Dec 2026 to Sun 28 Feb 2027, 4 h a day; today Thu 17 Dec, so Dec 7–16 are settled */
const today = "2026-12-17";
const now = { date: today, minute: 8 * 60 };
const task = (id: string, demand: PlanInput["work"][number]["demand"], more: Partial<PlanInput["work"][number]> = {}): PlanInput["work"][number] => ({ id, name: id, color: "#60a5fa", demand, ...more });
const fixedH = (hours: number) => ({ kind: "fixed" as const, hours });

function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2027-02-28";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  p.modifiers.review = { enabled: true, days: 3, extra: 0.25 };
  p.work = [
    // a weekly total across a week that started before today
    task("week", { kind: "rate", hours: 6, per: "week", each: true }),
    task("essay", fixedH(12), { deadline: "2027-01-10" }),
    // overdue: due before today, part done
    task("late", fixedH(4), { deadline: "2026-12-11" }),
    // one day in three at most: logged yesterday, so not today or tomorrow
    task("spaced", fixedH(3), { deadline: "2026-12-31", spread: 3, minSession: 1 }),
    // done in the past: what waits for it may start today
    task("pred", fixedH(2), { deadline: "2026-12-12" }),
    task("succ", fixedH(2), { deadline: "2027-01-05", after: ["pred"] }),
    // its review days (Dec 16–18) start yesterday, with an hour logged
    task("rev", fixedH(4), { deadline: "2026-12-18" }),
    // marked done: its logged hours, wherever they are
    task("fin", fixedH(5), { deadline: "2027-01-20" }),
  ];
  return PlanInputSchema.parse(p);
}

let n = 0;
const checkin = (workId: string, date: string, hours: number): LogEntry => ({ id: `c${n++}`, at: n, kind: "checkin", workId, date, hours, block: "day" });
const log: LogEntry[] = [
  checkin("week", "2026-12-08", 1),
  checkin("week", "2026-12-14", 2),
  checkin("essay", "2026-12-09", 3),
  checkin("late", "2026-12-10", 1),
  checkin("spaced", "2026-12-16", 1),
  checkin("pred", "2026-12-11", 2.5),
  checkin("rev", "2026-12-16", 1),
  checkin("fin", "2026-12-08", 2),
  { id: "d0", at: 100, kind: "done", workId: "fin", date: "2026-12-09" },
  // an accepted plan: its hours from today on pull the plan, its past is the log's
  { id: "a0", at: 101, kind: "accept", from: "2026-12-07", alloc: [{ workId: "essay", date: "2026-12-07", hours: 2 }, { workId: "essay", date: today, hours: 2 }, { workId: "essay", date: "2026-12-21", hours: 2 }] },
];

const coarse = { near: 21 };
const hoursOf = (s: Schedule, id: string) => s.alloc[s.buckets.findIndex((b) => b.id === id)];
const on = (s: Schedule, id: string, date: string) => hoursOf(s, id)[s.days.findIndex((d) => d.date === date)];

describe("compile from today (compile.ts cutPast)", () => {
  it("starts the plan's days at today and keeps each task's past hours from the log", () => {
    const input = solveInput(plan(), log, now);
    const whole = compile(input);
    const c = compile(input, { fromToday: true });
    expect(c.days[0].date).toBe(today);
    expect(c.days.length).toBe(whole.days.length - 10);
    expect(c.days.every((d, i) => d.index === i && !d.frozen)).toBe(true);
    expect(c.past!.days.map((d) => d.date)).toEqual(whole.days.slice(0, 10).map((d) => d.date));
    const b = (id: string) => c.buckets.find((x) => x.bucket.id === id)!;
    expect(b("essay").past).toMatchObject({ days: 10, hours: 3 });
    expect(b("late").past).toMatchObject({ hours: 1 });
    expect(b("late").days).toEqual([]);
    // yesterday: one day before today
    expect(b("spaced").past!.last).toBe(-1);
    // the week of Dec 14: Mon–Wed are past, with 2 h logged; Thu–Sun are days 0–3
    const wk = b("week").weeks!.find((w) => w.days[0] === 0)!;
    expect(wk).toMatchObject({ demand: 6, past: 2, days: [0, 1, 2, 3] });
    // the fixed hours move with the days: no key before today
    for (const k of c.fixed.keys()) expect(Number(k.split(":")[1])).toBeGreaterThanOrEqual(0);
    // nothing settled: unchanged
    expect(cutPast(compile(solveInput(plan(), log, { date: "2026-12-07", minute: 0 }))).past).toBeUndefined();
  });

  it("leaves the settled days out of the model", () => {
    const input = solveInput(plan(), log, now);
    const lp = (c: ReturnType<typeof compile>) => buildModel(c, { coarse: coarseLayout(c, coarse, today) }).lp;
    const whole = lp(compile(input));
    const cut = lp(compile(input, { fromToday: true }));
    const capRows = (s: string) => s.split("\n").filter((l) => /^ cap_\d+:/.test(l)).length;
    expect(capRows(whole) - capRows(cut)).toBe(10);
    // no variable for "late" (index 2): all its days are past
    expect(cut).not.toMatch(/\bx_2_/);
    expect(cut.length).toBeLessThan(whole.length);
  });

  it("plans the same as keeping the settled days in the model", async () => {
    const [cut, kept] = await Promise.all([
      schedule(plan(), solver, log, { now, coarse }),
      schedule(plan(), solver, log, { now, coarse: { ...coarse, fromToday: false } }),
    ]);
    expect(cut.stats.rows!).toBeLessThan(kept.stats.rows!);
    // every day is in the output, the settled ones with what the log has
    expect(cut.days.map((d) => [d.date, d.frozen, d.allocated])).toEqual(kept.days.slice(0, 10).map((d) => [d.date, d.frozen, d.allocated]).concat(cut.days.slice(10).map((d) => [d.date, false, d.allocated])));
    expect(cut.days.length).toBe(kept.days.length);
    for (let d = 0; d < 10; d++) {
      expect(cut.days[d].sessions).toEqual(kept.days[d].sessions);
      cut.buckets.forEach((_, b) => expect(cut.alloc[b][d]).toBe(kept.alloc[b][d]));
    }
    expect(on(cut, "essay", "2026-12-09")).toBe(3);
    // the same totals and shortfalls per task, and the same problems
    expect(cut.buckets.map((b) => [b.id, b.allocated, b.shortfall])).toEqual(kept.buckets.map((b) => [b.id, b.allocated, b.shortfall]));
    expect(cut.issues.map((i) => i.message).sort()).toEqual(kept.issues.map((i) => i.message).sort());
    // overdue: 5h with its review time, 1h logged
    expect(cut.buckets.find((b) => b.id === "late")!.shortfall).toBe(4);
    // the week of Dec 14 gets its 6 h, 2 of them logged before today
    const week = hoursOf(cut, "week");
    const from = cut.days.findIndex((d) => d.date === "2026-12-14");
    expect(week.slice(from, from + 7).reduce((a, h) => a + h, 0)).toBeCloseTo(6);
    // logged yesterday, one day in three: nothing today or tomorrow
    expect(on(cut, "spaced", today) + on(cut, "spaced", "2026-12-18")).toBe(0);
    expect(cut.buckets.find((b) => b.id === "spaced")!.shortfall).toBe(0);
    // what waits for work done in the past gets its time
    expect(cut.buckets.find((b) => b.id === "succ")!.shortfall).toBe(0);
    // startDay and doneDay count from the plan's start, as before
    expect(cut.buckets.find((b) => b.id === "essay")!.startDay).toBe(2);
    expect(cut.buckets.find((b) => b.id === "pred")!.doneDay).toBe(4);
    // review: 1h of the 1h15 due in its last three days was logged yesterday
    const rev = hoursOf(cut, "rev");
    const r0 = cut.days.findIndex((d) => d.date === "2026-12-16");
    expect(rev.slice(r0, r0 + 3).reduce((a, h) => a + h, 0)).toBeGreaterThanOrEqual(1.25 - 1e-9);
    expect(cut.buckets.find((b) => b.id === "fin")!.allocated).toBe(2);
    // the accepted plan's hours today hold
    expect(on(cut, "essay", today)).toBe(on(kept, "essay", today));
  }, 30_000);
});
