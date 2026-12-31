import { describe, expect, it } from "vitest";
import longRun from "./fixtures/long-run.json";
import realRun from "./fixtures/real-run.json";
import { APP_COARSE } from "./coarse";
import { EXAMPLES, emptyPlan } from "./examples";
import { buildModel } from "./model";
import { prepareModel, schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { highsOptions } from "./solver";
import { createNodeSolver } from "./solver-node";

/**
 * "after" links cost one "done by day d" switch per day (DESIGN §3.6). The model leaves out the ones that only repeat
 * another: days after the first task's last day (the same running total) and links the first task's pinned or logged
 * hours already satisfy (its follower's start date does the job). The plan must be the same.
 */
type Highs = { solve(lp: string, opts?: Record<string, unknown>): { Status: string; ObjectiveValue: number; Columns: Record<string, { Primal?: number }> } };
let highs: Highs | null = null;
const getHighs = async () => (highs ??= (await ((await import("highs")).default as unknown as () => Promise<Highs>)()));
const solver = createNodeSolver();
const NOW = { date: "2026-12-07", minute: 9 * 60 };
const START = "2026-12-07";

const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours }, ...extra }) as Work;
const plan = (...work: Work[]): PlanInput => {
  const p = emptyPlan(START);
  return { ...p, horizon: { ...p.horizon, end: "2027-02-28" }, work };
};

interface Case { name: string; input: PlanInput; now: { date: string; minute: number }; coarse?: typeof APP_COARSE }
const later = (p: PlanInput, end: string): PlanInput => ({ ...p, horizon: { ...p.horizon, end }, coarse: "always" });

function cases(): Case[] {
  const out: Case[] = [];
  for (const e of EXAMPLES) {
    out.push({ name: e.id, input: e.make(NOW.date), now: NOW });
    out.push({ name: `${e.id}, far days by week`, input: later(e.make(NOW.date), "2027-04-30"), now: NOW, coarse: APP_COARSE });
  }
  out.push({ name: "real-run", input: structuredClone(realRun) as unknown as PlanInput, now: { date: (realRun as { horizon: { start: string } }).horizon.start, minute: 9 * 60 } });
  out.push({ name: "long-run", input: structuredClone(longRun) as unknown as PlanInput, now: { date: "2026-12-11", minute: 15 * 60 } });
  out.push({ name: "long-run, far days by week", input: structuredClone(longRun) as unknown as PlanInput, now: { date: "2026-12-11", minute: 15 * 60 }, coarse: APP_COARSE });
  // links the cheap way can't skip: a chain with one deadline; an early first task with a late follower; a pinned first task
  const chain = Array.from({ length: 8 }, (_, i) => task(`c${i}`, 3, { ...(i ? { after: [`c${i - 1}`] } : {}), deadline: "2027-01-15" }));
  out.push({ name: "chain, one deadline", input: plan(...chain), now: NOW });
  const early = Array.from({ length: 6 }, (_, i) => [task(`e${i}`, 2, { ...(i ? { after: [`l${i - 1}`] } : {}), deadline: "2026-12-14" }), task(`l${i}`, 2, { after: [`e${i}`], deadline: "2027-01-20" })]).flat();
  out.push({ name: "early first, late follower", input: plan(...early), now: NOW });
  const pinned = plan(task("a", 2), task("b", 3, { after: ["a"] }), task("c", 2, { after: ["b"] }));
  pinned.locks = [{ workId: "a", date: "2026-12-09", hours: 2 }, { workId: "b", date: "2026-12-14", hours: 3 }];
  out.push({ name: "pinned first tasks", input: pinned, now: NOW });
  const parts = plan(task("a", 12, { maxPerDay: 2 }), task("b", 5, { after: ["a"], afterPart: { a: { hours: 5 } }, deadline: "2026-12-18" }), task("c", 2, { after: ["a"] }), task("d", 2, { after: ["b", "a"], afterPart: { a: { hours: 8 } } }));
  parts.locks = [{ workId: "a", date: "2026-12-09", hours: 2 }];
  out.push({ name: "waits for part of a task", input: parts, now: NOW });
  return out;
}

const totals = (values: Record<string, number>, n: number) => {
  const t = Array.from({ length: n }, () => 0);
  for (const [k, v] of Object.entries(values)) {
    const m = /^x_(\d+)_/.exec(k);
    if (m) t[+m[1]] += v;
  }
  return t;
};

describe("done-by-day switches for after links: the same plan with fewer", () => {
  for (const c of cases())
    it(c.name, async () => {
      const p = prepareModel(c.input, [], { now: c.now, ...(c.coarse && { coarse: c.coarse }) });
      const full = buildModel(p.plan, { coarse: p.coarse, allOrderSwitches: true });
      expect(p.model.orderBinaries).toBeLessThanOrEqual(full.orderBinaries);
      const h = await getHighs();
      const solve = (m: typeof full) => {
        const res = h.solve(m.lp, highsOptions({ mipAbsGap: m.absGap, timeLimitSec: 30 }));
        const v: Record<string, number> = {};
        for (const [k, col] of Object.entries(res.Columns)) v[k] = col.Primal ?? 0;
        return { res, v };
      };
      const a = solve(full);
      const b = solve(p.model);
      expect(b.res.Status).toBe(a.res.Status);
      // the same optimum (within the stop gap), the same unpaid work, and each task's hours the same (ties aside)
      expect(Math.abs(b.res.ObjectiveValue - a.res.ObjectiveValue)).toBeLessThanOrEqual(2 * p.model.absGap + 1e-6);
      expect(p.model.unpaidCost(b.v)).toBeCloseTo(full.unpaidCost(a.v), 3);
      const [ta, tb] = [totals(a.v, p.plan.buckets.length), totals(b.v, p.plan.buckets.length)];
      ta.forEach((x, i) => expect(Math.abs(x - tb[i]), p.plan.buckets[i].label).toBeLessThanOrEqual(0.5));
    }, 120_000);
});

describe("which links need a day-by-day switch", () => {
  const count = (input: PlanInput, all = false) => {
    const p = prepareModel(input, [], { now: NOW });
    return all ? buildModel(p.plan, { coarse: p.coarse, allOrderSwitches: true }).orderBinaries : p.model.orderBinaries;
  };

  it("none for a first task that is all pinned: the follower's start date does it", () => {
    const p = plan(task("a", 2), task("b", 1, { after: ["a"], deadline: "2027-01-31" }));
    p.locks = [{ workId: "a", date: "2026-12-09", hours: 2 }];
    expect(count(p, true)).toBeGreaterThan(30);
    expect(count(p)).toBe(0);
  });

  it("only up to the first task's last day when its follower can go on after it", () => {
    const chain = Array.from({ length: 10 }, (_, i) => [task(`e${i}`, 1, { ...(i ? { after: [`l${i - 1}`] } : {}), deadline: "2026-12-14" }), task(`l${i}`, 1, { after: [`e${i}`], deadline: "2027-02-28" })]).flat();
    const before = count(plan(...chain), true);
    const now = count(plan(...chain));
    expect(before).toBeGreaterThan(400);
    expect(now).toBeLessThan(before / 5);
  });

  it("a chain on one deadline keeps its switches, and each part still waits for the one before", { timeout: 60_000 }, async () => {
    const parts = Array.from({ length: 6 }, (_, i) => task(`c${i}`, 4, { ...(i ? { after: [`c${i - 1}`] } : {}), deadline: "2027-01-15" }));
    const input = plan(...parts);
    expect(count(input)).toBe(count(input, true));
    expect(count(input)).toBeGreaterThan(0);
    const s = await schedule(input, solver, [], { now: NOW });
    const first = (i: number) => s.alloc[i].findIndex((h) => h > 0);
    const last = (i: number) => s.alloc[i].findLastIndex((h) => h > 0);
    for (let i = 1; i < parts.length; i++) {
      expect(s.buckets[i].shortfall).toBe(0);
      expect(first(i), `c${i} starts after c${i - 1} ends`).toBeGreaterThanOrEqual(last(i - 1));
    }
  });

  it("the slow-plan notice isn't shown for a chain with dates that rewrite", { timeout: 60_000 }, async () => {
    const chain = Array.from({ length: 20 }, (_, i) => [task(`e${i}`, 0.5, { ...(i ? { after: [`l${i - 1}`] } : {}), deadline: "2026-12-14" }), task(`l${i}`, 0.5, { after: [`e${i}`], deadline: "2027-05-30" })]).flat();
    const input = plan(...chain);
    input.horizon.end = "2027-05-30";
    expect(count(input, true)).toBeGreaterThan(800);
    const s = await schedule(input, solver, [], { now: NOW });
    expect(s.issues.some((i) => /Many tasks wait for others/.test(i.message))).toBe(false);
  });
});
