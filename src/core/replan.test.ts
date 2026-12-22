import { describe, expect, it } from "vitest";
import realRun from "./fixtures/real-run.json";
import { buildModel } from "./model";
import { compile } from "./compile";
import { cachedSolver, hashText, LRU, planNow, requestKey, shareEqual, shareSchedule } from "./replan";
import { schedule, solveInput } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import type { LPSolver } from "./solver";

const plan = () => PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;
const lpOf = (p: PlanInput) => buildModel(compile(solveInput(PlanInputSchema.parse(p), []))).lp;
const leaf = (p: PlanInput) => p.work.find((w) => !p.work.some((x) => x.parent === w.id))!;

describe("re-plan caches", () => {
  it("LRU keeps the most recent entries", () => {
    const c = new LRU<string, number>(2);
    c.set("a", 1);
    c.set("b", 2);
    c.get("a");
    c.set("c", 3);
    expect([c.has("a"), c.has("b"), c.has("c")]).toEqual([true, false, true]);
  });

  it("hashText tells texts apart", () => {
    expect(hashText("x_1_2 >= 3")).toBe(hashText("x_1_2 >= 3"));
    expect(hashText("x_1_2 >= 3")).not.toBe(hashText("x_1_2 >= 4"));
    expect(hashText("")).not.toBe(hashText(" "));
  });

  it("names, colours and notes never reach the model, so they reuse the solve", () => {
    const a = plan();
    const b = plan();
    const w = leaf(b);
    w.name += " (renamed)";
    w.color = "#123456";
    w.notes = "some notes";
    expect(requestKey({ inputs: a, log: [] })).not.toBe(requestKey({ inputs: b, log: [] }));
    expect(lpOf(b)).toBe(lpOf(a));
  });

  it("a model change changes the LP", () => {
    const a = plan();
    const b = plan();
    const w = leaf(b);
    if (w.demand.kind === "fixed") w.demand = { ...w.demand, hours: w.demand.hours + 1 };
    else w.deadline = undefined;
    expect(lpOf(b)).not.toBe(lpOf(a));
  });

  it("the engine reads the time only to the quarter hour, so planNow loses nothing", () => {
    const day = "2026-12-01";
    const p = { ...plan(), replanFrom: day } as PlanInput;
    const lp = (minute: number) => buildModel(compile(solveInput(PlanInputSchema.parse(p), [], { date: day, minute }))).lp;
    for (const m of [0, 599, 600, 601, 614, 615, 1199, 1201, 1439]) expect(lp(planNow(day, m).minute)).toBe(lp(m));
    expect(lp(1200)).not.toBe(lp(600)); // the time does reach the model
    expect(planNow("2026-12-09", 601)).toEqual({ date: "2026-12-09", minute: 600 }); // the quarter just begun still counts for 5 minutes
  });

  it("cachedSolver answers a model it solved before without solving again", async () => {
    let calls = 0;
    const inner: LPSolver = { name: "count", solve: async () => (calls++, { status: "Optimal", objective: 0, values: {} }) };
    const s = cachedSolver(inner);
    await s.solve("max: x;");
    await s.solve("max: x;");
    await s.solve("max: x;", { timeLimitSec: 2 });
    expect(calls).toBe(2);
    expect([s.hits, s.misses]).toEqual([1, 2]);
  });

  it("a renamed plan through the cache is the fresh plan with the new name", async () => {
    const solver = cachedSolver(createNodeSolver());
    const a = plan();
    const first = await schedule(a, solver);
    const b = plan();
    const w = leaf(b);
    w.name = "Renamed task";
    const viaCache = await schedule(b, solver);
    expect(solver.hits).toBe(1);
    const fresh = await schedule(b, createNodeSolver());
    expect({ ...viaCache, solveMs: 0 }).toEqual({ ...fresh, solveMs: 0 });
    // shared with the first plan everywhere but where the name shows
    const shared = shareSchedule(first, viaCache);
    expect(shared).not.toBe(first);
    expect(shared.days).toBe(first.days);
    expect(shared.alloc).toBe(first.alloc);
    const i = shared.buckets.findIndex((x) => x.id === w.id);
    expect(shared.buckets[i].name).toBe("Renamed task");
    expect(shared.buckets.filter((x, j) => j !== i && x !== first.buckets[j])).toEqual([]);
  }, 30_000);

  it("shareEqual keeps old objects where equal", () => {
    const prev = { a: [1, 2], b: { c: "x" }, d: [{ e: 1 }] };
    const next = { a: [1, 2], b: { c: "y" }, d: [{ e: 1 }] };
    const s = shareEqual(prev, next);
    expect(s).toEqual(next);
    expect(s.a).toBe(prev.a);
    expect(s.d).toBe(prev.d);
    expect(s.b).not.toBe(prev.b);
    expect(shareEqual(prev, structuredClone(prev))).toBe(prev);
  });

  it("shareSchedule returns the last schedule when only the solve time differs", async () => {
    const s = await schedule(plan(), createNodeSolver());
    expect(shareSchedule(s, { ...structuredClone(s), solveMs: s.solveMs + 5 })).toBe(s);
  }, 30_000);
});
