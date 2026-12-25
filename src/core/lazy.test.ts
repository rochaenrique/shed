import { describe, expect, it } from "vitest";
import longRun from "./fixtures/long-run.json";
import { coarseLayout, nearEndDate, type CoarseOptions } from "./coarse";
import { compile, type CompiledPlan } from "./compile";
import { addDays } from "./dates";
import { emptyPlan } from "./examples";
import { isAggregate } from "./lazy";
import { buildModel } from "./model";
import { schedule, solveInput } from "./schedule";
import { PlanInputSchema, type PlanInput, type SolveInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();
const TODAY = "2026-12-07";
const CO: CoarseOptions = { near: "deadline", relaxFix: false };

/**
 * Mon 7 Dec 2026 to Sun 28 Feb 2027, 4 h a day. Own work due Wed 13 Jan: the near window ends Sun
 * 17 Jan, and occurrences from Mon 25 Jan on (a week's lookahead) are summed per week.
 */
function plan(): PlanInput {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2027-02-28";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  const c = "#60a5fa";
  p.work = [
    { id: "own", name: "Essay", color: c, demand: { kind: "fixed", hours: 6 }, deadline: "2027-01-13" },
    // every 3 days, 1h (window: until the next one)
    { id: "plants", name: "Plants", color: c, demand: { kind: "fixed", hours: 1 }, repeat: { every: 3 } },
    // a weekly group: prep, then the session
    { id: "m", name: "Mentoring", color: c, demand: { kind: "fixed", hours: 0 }, repeat: { every: 7 }, inOrder: true },
    { id: "prep", parent: "m", name: "Prep", color: c, demand: { kind: "fixed", hours: 0.75 } },
    { id: "session", parent: "m", name: "Session", color: c, demand: { kind: "fixed", hours: 1 }, after: ["prep"] },
  ];
  // a class on Tuesdays: 20m prep the day before (each rounds up to a quarter hour on its own), a review within 2 days
  p.events = [
    {
      id: "calc",
      title: "Calculus",
      category: "class",
      start: "09:00",
      end: "10:30",
      weekdays: [1],
      generates: [
        { name: "prep", hours: 1 / 3, from: -1, to: -1 },
        { name: "review", hours: 1, min: 0.5, from: 0, to: 2 },
      ],
    },
  ];
  return PlanInputSchema.parse(p);
}

const lazyCompile = (i: SolveInput, o: CoarseOptions = CO) => compile(i, { lazy: { coarse: o, today: TODAY } });
const fixedTotal = (c: CompiledPlan, keep: (id: string) => boolean) => c.buckets.filter((b) => keep(b.bucket.id)).reduce((s, b) => s + b.demand, 0);
/** the series an id belongs to: a group's parts count as the group (summed together) */
const series = (id: string) => ({ prep: "m", session: "m" })[id.split("@")[0]] ?? id.split("@")[0];
const SERIES = ["plants", "m", "calc"];

describe("lazy repeats and generated work (lazy.ts)", () => {
  it("makes occurrences one by one up to a week after the near window, then one task per series and week", () => {
    // with review time, so the summed demand has it too
    const p = plan();
    p.modifiers.review = { enabled: true, days: 2, extra: 0.2 };
    const i = solveInput(p, []);
    const all = compile(i);
    const c = lazyCompile(i);
    expect(c.lazy?.nearEnd).toBe("2027-01-17");
    expect(nearEndDate(all, CO, TODAY)).toBe("2027-01-17");
    const ids = c.buckets.map((b) => b.bucket.id);
    // one by one: everything starting before Mon 25 Jan
    expect(ids).toContain("plants@2027-01-24");
    expect(ids).not.toContain("plants@2027-01-27");
    expect(ids).toContain("calc@2027-01-19#1");
    expect(ids.filter(isAggregate).sort()).toEqual(
      expect.arrayContaining(["plants@~2027-01-25", "plants@~2027-02-22", "m@~2027-01-25", "calc@~2027-01-25#0", "calc@~2027-02-22#1"]),
    );
    // weeks are cells here (four-week cells start 13 weeks out, after the plan's end)
    for (const id of ids.filter(isAggregate)) expect(c.lazy!.aggregates.has(id)).toBe(true);
    expect(c.buckets.length).toBeLessThan(all.buckets.length);
    // a far plan the same as making them all: the same demand per series and cell, by deadline
    const lay = coarseLayout(c, CO, TODAY, c.lazy!.nearEnd)!;
    const cellOfDate = (date: string) => lay.cellOf[c.days.findIndex((d) => d.date === date)];
    for (const s of SERIES)
      for (let k = -1; k < lay.cells.length; k++) {
        const inCell = (p: CompiledPlan) => (id: string) => series(id) === s && cellOfDate(p.buckets.find((b) => b.bucket.id === id)!.to) === k;
        expect([s, k, fixedTotal(c, inCell(c))]).toEqual([s, k, fixedTotal(all, inCell(all))]);
      }
    // and the same minimum (the review's range) and review time
    const sum = (p: CompiledPlan, f: "minDemand" | "maxDemand" | "reviewHours") => p.buckets.reduce((a, b) => a + b[f], 0);
    for (const f of ["minDemand", "maxDemand", "reviewHours"] as const) expect(sum(c, f)).toBeCloseTo(sum(all, f));
  });

  it("gives a summed task only its occurrences' days, their rounding and their session length", () => {
    // four-week cells from Mon 1 Feb
    const o = { ...CO, monthAfterWeeks: 8 };
    const p = plan();
    p.work.push({ id: "daily", name: "Daily", color: "#fff", demand: { kind: "fixed", hours: 0.5 }, repeat: { every: 1, window: 2 }, maxPerDay: 0.5 });
    const i = solveInput(p, []);
    const all = compile(i);
    const c = lazyCompile(i, o);
    const get = (x: CompiledPlan, id: string) => x.buckets.find((b) => b.bucket.id === id)!;
    const dates = (id: string) => get(c, id).days.map((d) => c.days[d].date);
    // Tuesday's class: preps on its Mondays only, reviews Tue to Thu
    expect(dates("calc@~2027-02-01#0")).toEqual(["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"]);
    expect(dates("calc@~2027-02-01#1")).toHaveLength(12);
    // four preps of 20m: rounded one by one (4 × 30m), not 1h20 → 1h30
    const preps = ["2027-02-02", "2027-02-09", "2027-02-16", "2027-02-23"].map((d) => get(all, `calc@${d}#0`));
    expect(get(c, "calc@~2027-02-01#0").demand).toBe(preps.reduce((a, b) => a + b.demand, 0));
    expect(get(c, "calc@~2027-02-01#0").demand).toBe(2);
    // sessions as long as one occurrence's
    expect(get(c, "calc@~2027-02-01#0").minSession).toBe(preps[0].minSession);
    expect(get(c, "plants@~2027-02-01").minSession).toBe(get(all, "plants@2027-02-02").minSession);
    // plants every 3 days, each until the next: never two on a day, so its limit stays; a daily task
    // within 2 days has three open on most days: room for three
    expect(get(c, "plants@~2027-02-01").maxPerDay).toBe(24);
    expect(get(c, "daily@~2027-02-01").maxPerDay).toBe(1.5);
  });

  it("always makes an occurrence that has state: logged, pinned, done, skipped or waited on", () => {
    const p = plan();
    p.locks = [{ workId: "plants@2027-02-08", date: "2027-02-09", hours: 1 }];
    p.dismissed = ["plants@2027-02-11", "session@2027-02-15"];
    p.work.push({ id: "after", name: "After", color: "#fff", demand: { kind: "fixed", hours: 1 }, after: ["calc@2027-02-16#1"] });
    const i: SolveInput = { ...solveInput(p, []), actuals: [{ workId: "plants@2027-02-05", date: "2027-01-20", hours: 0.5 }], done: new Map([["calc@2027-02-09#0", "2027-01-20"]]) };
    const all = compile(i);
    const c = lazyCompile(i);
    const ids = new Set(c.buckets.map((b) => b.bucket.id));
    for (const id of ["plants@2027-02-05", "plants@2027-02-08", "calc@2027-02-09#0", "calc@2027-02-16#1", "prep@2027-02-15"]) expect(ids.has(id)).toBe(true);
    // a skipped one is made, then removed as without lazy: it counts nowhere
    expect(ids.has("plants@2027-02-11")).toBe(false);
    expect(ids.has("session@2027-02-15")).toBe(false);
    // the done one holds what was logged; the summed cells hold the others
    for (const s of SERIES) expect([s, fixedTotal(c, (id) => series(id) === s)]).toEqual([s, fixedTotal(all, (id) => series(id) === s)]);
    // the pin and the log land on the same bucket and day as without lazy
    const fx = (p: CompiledPlan, id: string, date: string) => p.fixed.get(`${p.buckets.find((b) => b.bucket.id === id)!.index}:${p.days.findIndex((d) => d.date === date)}`);
    expect(fx(c, "plants@2027-02-08", "2027-02-09")).toBe(1);
    expect(fx(c, "plants@2027-02-08", "2027-02-09")).toBe(fx(all, "plants@2027-02-08", "2027-02-09"));
    // the waiting task still waits on it
    const a = c.buckets.find((b) => b.bucket.id === "after")!;
    expect(a.preds.map((x) => c.buckets[x].bucket.id)).toEqual(["calc@2027-02-16#1"]);
  });

  it("changes nothing without the option, with lazy off, or when the near window covers the plan", () => {
    const i = solveInput(plan(), []);
    const lp = buildModel(compile(i)).lp;
    expect(compile(i, {}).lazy).toBeUndefined();
    expect(buildModel(compile(i, {})).lp).toBe(lp);
    expect(buildModel(lazyCompile(i, { ...CO, lazy: false })).lp).toBe(lp);
    expect(lazyCompile(i, { ...CO, lazy: false }).lazy).toBeUndefined();
    // own work due at the end, with no cap on the near window (coarse.ts maxNearDays): everything is near
    const late = plan();
    late.work[0].deadline = "2027-02-27";
    const li = solveInput(late, []);
    const uncapped = { ...CO, maxNearDays: Infinity };
    expect(lazyCompile(li, uncapped).lazy).toBeUndefined();
    expect(buildModel(lazyCompile(li, uncapped)).lp).toBe(buildModel(compile(li)).lp);
    // with the default 8 weeks it stops at Sun 31 Jan
    expect(lazyCompile(li).lazy?.nearEnd).toBe("2027-01-31");
  });

  it("plans the same near window, and every hour far, as making them all", async () => {
    const p = plan();
    const all = await schedule(p, solver, [], { now: { date: TODAY, minute: 0 }, coarse: { ...CO, lazy: false } });
    const s = await schedule(p, solver, [], { now: { date: TODAY, minute: 0 }, coarse: CO });
    expect(s.stats.coarse?.nearEnd).toBe(all.stats.coarse?.nearEnd);
    expect(s.stats.coarse?.aggregates).toBeGreaterThan(0);
    expect(s.buckets.length).toBeLessThan(all.buckets.length);
    const near = (x: typeof s, id: string) => {
      const b = x.buckets.findIndex((y) => y.id === id);
      return x.alloc[b].slice(0, x.days.findIndex((d) => d.date > x.stats.coarse!.nearEnd)).reduce((a, h) => a + h, 0);
    };
    for (const b of all.buckets) if (!b.id.includes("@") || b.to <= "2027-01-17") expect([b.id, near(s, b.id)]).toEqual([b.id, near(all, b.id)]);
    const total = (x: typeof s) => x.buckets.reduce((a, b) => a + b.allocated, 0);
    expect(total(s)).toBeCloseTo(total(all));
    expect(s.buckets.reduce((a, b) => a + b.shortfall, 0)).toBe(all.buckets.reduce((a, b) => a + b.shortfall, 0));
    s.days.forEach((d) => expect(d.allocated).toBeLessThanOrEqual(d.capacity + 1e-9));
  });

  it("finds the January draft's near window from its own work alone, and keeps each series' hours", () => {
    const p = PlanInputSchema.parse({ ...structuredClone(longRun), horizon: { ...longRun.horizon, end: "2027-06-30" } });
    const now = { date: "2026-12-11", minute: 900 };
    const i = solveInput(p, [], now);
    const all = compile(i);
    const c = compile(i, { lazy: { coarse: CO, today: now.date } });
    expect(c.lazy?.nearEnd).toBe(nearEndDate(all, CO, now.date));
    expect(c.buckets.length).toBeLessThan(all.buckets.length * 0.7);
    const from = addDays(c.lazy!.nearEnd, 8);
    // made one by one up to the lookahead's end, the same as without lazy
    const early = (p: CompiledPlan) => new Set(p.buckets.filter((b) => b.bucket.id.includes("@") && !isAggregate(b.bucket.id) && b.from < from).map((b) => b.bucket.id));
    expect(early(c)).toEqual(early(all));
    const total = (x: CompiledPlan) => x.buckets.reduce((a, b) => a + (b.mode === "fixed" ? b.demand : 0), 0);
    expect(total(c)).toBeCloseTo(total(all));
  });
});
