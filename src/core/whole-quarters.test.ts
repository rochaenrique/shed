import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { heuristic } from "./heuristic";
import { entry, type LogEntry } from "./log";
import { overText, settled, sureShort } from "./overcommit";
import { prepareModel, schedule, scheduleStaged } from "./schedule";
import type { PlanInput, Work } from "./schema";
import type { LPSolver } from "./solver";
import { createNodeSolver } from "./solver-node";
import { wholeQuarters } from "./whole-quarters";

const solver = createNodeSolver();
const BEFORE = "2026-12-07";
const D = "2026-12-08";
const now = { date: D, minute: 15 * 60 };
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#fff", demand: { kind: "fixed", hours }, ...extra });
const tick = (workId: string, minutes: number, date = D): LogEntry => entry({ kind: "checkin", workId, date, hours: minutes / 60, block: `s:${workId}${date}`, free: true, outcome: "partial" });
const done = (workId: string): LogEntry => entry({ kind: "done", workId, date: D });
function plan(work: Work[], kind: "list" | "timeline" = "list"): PlanInput {
  const p = emptyPlan(BEFORE);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  p.modifiers.minSession = 0.25;
  p.work = work;
  p.replanFrom = D;
  if (kind === "list") p.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 6 }];
  return p;
}
// one finished at 26 of 45 minutes, which others wait for; one over two days at 2h45 and 49 minutes; one open, 3h43 before today
const work = [w("rank", 0.75), w("letter", 1.5, { after: ["rank"] }), w("write", 3.5), w("cards", 4.5), w("read", 6)];
const log = [tick("write", 165, BEFORE), tick("cards", 223, BEFORE), tick("rank", 26), tick("write", 49), done("rank"), done("write")];

describe("logged time in whole quarter hours, for the model alone", () => {
  for (const kind of ["list", "timeline"] as const)
    for (const fromToday of [true, false])
      it(`tasks finished at odd minutes: the quick planner plans the rest and leaves nothing out (${kind} day, ${fromToday ? "from today" : "every day"})`, () => {
        const { model } = prepareModel(plan(work, kind), log, { now, coarse: { near: "deadline", fromToday } });
        const h = heuristic(model.ir, { budgetMs: 400 });
        expect(h).toMatchObject({ ok: true });
        if (h.ok) expect(model.unpaidCost(h.values)).toBe(0);
      });

  it("the plan shows the minutes as logged, and the day keeps all that was left of it", async () => {
    const st = await scheduleStaged(plan(work), solver, log, { now });
    expect(st.instant).toBe(true);
    for (const s of [st.first, await schedule(plan(work), solver, log, { now })]) {
      const of = (id: string) => s.buckets.findIndex((b) => b.id === id);
      const on = (id: string, date: string) => s.alloc[of(id)][s.days.findIndex((d) => d.date === date)] * 60;
      expect(on("rank", D)).toBeCloseTo(26);
      expect(on("write", D)).toBeCloseTo(49);
      expect(on("cards", BEFORE)).toBeCloseTo(223);
      expect(s.buckets[of("rank")]).toMatchObject({ shortfall: 0 });
      expect(s.buckets[of("rank")].demand * 60).toBeCloseTo(26);
      expect(s.overcommit).toBeNull();
      // 6h less 1h15 worked
      const day = s.days.find((d) => d.date === D)!;
      expect(day.listHours!.left).toBe(4.75);
      expect(day.list!.reduce((h, x) => h + x.hours - x.done, 0)).toBeCloseTo(4.75);
    }
  });

  it("a task's days round up together, not each of them", () => {
    const { plan: c } = prepareModel(plan([w("a", 4), w("b", 1)]), [tick("a", 16, BEFORE), tick("a", 16), done("a")], { now });
    const q = wholeQuarters(c);
    expect([...q.fixed].filter(([k]) => k.startsWith("0:")).reduce((s, [, h]) => s + h, 0)).toBe(0.75);
    expect(q.buckets[0].demand).toBe(0.75);
  });

  it("one still open with odd minutes before today and today isn't rounded up twice", async () => {
    const s = await schedule(plan([w("a", 2)]), solver, [tick("a", 16, BEFORE), tick("a", 16)], { now });
    expect(s.buckets[0].shortfall).toBeLessThan(0.25);
  });

  it("with no odd minutes the plan is the same one", () => {
    const { plan: c } = prepareModel(plan(work), [tick("rank", 30), done("rank")], { now });
    expect(wholeQuarters(c)).toBe(c);
  });
});

// ten tasks of 45m, each left open a few minutes before its end, or stopped after it
describe("the minutes left of open tasks are added up, then rounded once", () => {
  const ten = Array.from({ length: 10 }, (_, i) => w(`t${i}`, 0.75));
  const week = (kind: "list" | "timeline", work: Work[], hours = 6) => {
    const p = plan(work, kind);
    p.capacity.weekday = p.capacity.weekday.map(() => hours);
    if (kind === "list") Object.assign(p, { dayKinds: undefined, dayKind: "list" });
    return p;
  };
  const minutes = (s: Awaited<ReturnType<typeof schedule>>, log: LogEntry[]) => {
    const at = s.days.findIndex((d) => d.date === D);
    const today = (id: string) => log.reduce((h, e) => h + (e.kind === "checkin" && e.workId === id && e.date === D ? e.hours : 0), 0);
    return new Map(s.buckets.map((b, i) => [b.id, b.doneOn ? 0 : Math.round((s.alloc[i].slice(at).reduce((h, x) => h + x, 0) - today(b.id)) * 60)]));
  };
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, x) => a + x, 0);

  for (const kind of ["list", "timeline"] as const)
    for (const [when, on] of [["today", D], ["yesterday", BEFORE]] as const)
      it(`what is planned is never short of them, and less than a quarter over (worked ${when}, ${kind} days)`, async () => {
        // 7, 4, 11, 8, 3, 6, 8, 13, 5 and 4 minutes left: 69 in all
        const log = [38, 41, 34, 37, 42, 39, 37, 32, 40, 41].map((x, i) => tick(`t${i}`, x, on));
        const p = week(kind, ten);
        const st = await scheduleStaged(p, solver, log, { now: { date: D, minute: 15 * 60 } });
        expect(st.instant).toBe(true);
        for (const s of [st.first, await schedule(p, solver, log, { now: { date: D, minute: 15 * 60 } })]) {
          const left = minutes(s, log);
          expect(sum(left)).toBe(75);
          // each has whole quarters or nothing
          expect([...left.values()].every((x) => x === 0 || x === 15)).toBe(true);
          expect(s.overcommit).toBeNull();
        }
      });

  it("8 minutes early on one and 8 over on another leave no gap", async () => {
    const log = [tick("t0", 37), done("t0"), tick("t1", 53), done("t1")];
    const s = await schedule(week("list", ten, 6), solver, log, { now });
    const day = s.days.find((d) => d.date === D)!;
    expect(day.listHours!.left).toBe(4.5);
    expect(sum(minutes(s, log))).toBe(8 * 45);
    expect(minutes(s, log).get("t2")).toBe(45);
  });

  it("finishing early never makes the plan short, and minutes over are said once for all of them", async () => {
    const p = week("list", ten, 1.25); // 6 days of 1h15: 7h30, just what ten tasks need
    const early = [tick("t0", 26), done("t0")];
    expect((await schedule(p, solver, early, { now: { date: D, minute: 0 } })).overcommit).toBeNull();
    // 7m and 13m left of two, and more work than the six days have: 50m too much
    const full = week("list", [...ten, w("more", 2)], 1.25);
    const log = [tick("t0", 38, BEFORE), tick("t1", 32, BEFORE)];
    const s = await schedule(full, solver, log, { now: { date: D, minute: 0 } });
    expect(Math.abs(s.overcommit!.total * 60 - 50)).toBeLessThan(15);
  });
});

describe("what doesn't fit, when the solver didn't finish", () => {
  // out of time, with a plan that leaves a quarter hour out
  const late: LPSolver = {
    name: "late",
    solve: async (lp, o) => {
      const r = await solver.solve(lp, o);
      const x = Object.keys(r.values).find((k) => k.startsWith("x_") && r.values[k] >= 2)!;
      return { ...r, status: "Time limit reached", values: { ...r.values, [x]: r.values[x] - 1 } };
    },
  };
  it("isn't said to be too much", async () => {
    const s = await schedule(plan([w("a", 2)], "timeline"), late, [], { now });
    expect(s.status).toBe("partial");
    expect(s.overcommit).toMatchObject({ unsure: "stopped", total: 0.25, byWhen: null });
    expect(sureShort(s.overcommit)).toBe(0);
    expect(overText(s.overcommit!)).toBe("ran out of time working out if everything fits");
  });
  it("but what the hours before a deadline can't hold is sure", async () => {
    const s = await schedule(plan([w("a", 12, { deadline: D })], "timeline"), late, [], { now: { date: D, minute: 0 } });
    expect(s.overcommit).toMatchObject({ unsure: "stopped", byWhen: D });
    expect(sureShort(s.overcommit)).toBe(6);
    expect(overText(s.overcommit!)).toBe("at least 6h more than you have, first by Dec 8");
  });
  it("the quick plan is still being worked out, until the solver is done with it", async () => {
    // more than fits for a reason no count of hours sees: at most an hour a day
    const input = plan([w("a", 9, { maxPerDay: 1 })], "timeline");
    const st = await scheduleStaged(input, solver, [], { now });
    expect(st.first.overcommit).toMatchObject({ unsure: "working", byWhen: null });
    expect(overText(st.first.overcommit!)).toBe("still working out if everything fits");
    const r = await st.refine();
    expect(r.stopped).toBeUndefined();
    const final = r.sched ?? settled(st.first, !!r.stopped);
    expect(final.overcommit!.unsure).toBeUndefined();
    expect(overText(final.overcommit!)).toMatch(/h more than you have$/);
    const cut = await scheduleStaged(input, late, [], { now });
    const c = await cut.refine();
    expect((c.sched ?? settled(cut.first, !!c.stopped)).overcommit!.unsure).toBe("stopped");
  });
});
