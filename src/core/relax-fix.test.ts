import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { studentExample } from "./examples";
import longRun from "./fixtures/long-run.json";
import realRun from "./fixtures/real-run.json";
import { buildModel } from "./model";
import { planNow } from "./replan";
import { RELAX_FIX_DAYS, RELAX_FIX_OPEN_DAYS, RELAX_FIX_SLACK, schedule, solveInput } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import type { LPResult, LPSolver } from "./solver";
import { createNodeSolver } from "./solver-node";

/** Long plans: relax-and-fix (schedule.ts solveModel), with the whole model as the fallback. */
const node = createNodeSolver();
const kind = (lp: string) => (!lp.includes("\nGeneral") ? "fractional" : /^ y_\d+_\d+ = 0$/m.test(lp) ? "locked" : "whole");

/** the solver, recording what it was asked; `edit` may change an answer */
function recording(edit?: (k: string, r: LPResult) => LPResult): LPSolver & { calls: string[] } {
  const calls: string[] = [];
  return {
    name: "rec",
    calls,
    async solve(lp, o) {
      const k = kind(lp);
      calls.push(k);
      const r = await node.solve(lp, o);
      return edit ? edit(k, r) : r;
    },
  };
}

const long = () => PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
const now = { date: "2026-12-11", minute: 15 * 60 };
const short = (s: Awaited<ReturnType<typeof schedule>>) => s.buckets.reduce((a, b) => a + b.shortfall, 0);

describe("relax-and-fix", () => {
  it("solves a long plan fractionally, then with the unused sessions locked off, planning the same hours", async () => {
    // the calls are what it chose, not where the clock stopped it: with all core tests in parallel the
    // locked solve can pass the 8 s desktop limit and fall back (seen on main, 18 Dec 2026)
    const solve = { timeLimitSec: 60 };
    const rec = recording();
    const s = await schedule(long(), rec, [], { now, solve });
    expect(s.days.length).toBeGreaterThanOrEqual(RELAX_FIX_DAYS);
    expect(rec.calls).toEqual(["fractional", "locked"]);
    expect(s.status).toBe("ok");
    // the whole model (the fractional solve refused) leaves the same work short
    const whole = recording((k, r) => (k === "fractional" ? { ...r, status: "Infeasible" } : r));
    const w = await schedule(long(), whole, [], { now, solve });
    expect(whole.calls).toEqual(["fractional", "whole"]);
    expect(short(s)).toBeCloseTo(short(w), 5);
  }, 180_000);

  it("solves a short plan whole, in one go", async () => {
    const p = PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;
    const rec = recording();
    const s = await schedule(p, rec, [], { now: planNow(p.horizon.start, 9 * 60) });
    expect(s.days.length).toBeLessThan(RELAX_FIX_DAYS);
    expect(rec.calls).toEqual(["whole"]);
  }, 30_000);
});

/**
 * Eight weeks where "Send" (30 min) waits for "Draft" (8h) and is due long before it, with more
 * reading than fits. In fractions a part-done Draft already lets Send through, so Send lands on
 * days where Draft can't really be done yet.
 */
function chain(): PlanInput {
  const base = studentExample("2026-12-07");
  const work = (id: string, hours: number, deadline: string, extra = {}) => ({ id, name: id, color: "#60a5fa", demand: { kind: "fixed", hours }, start: "2026-12-21", deadline, ...extra });
  return PlanInputSchema.parse({
    ...base,
    horizon: { start: "2026-12-07", end: "2027-01-31" },
    events: [],
    markers: [],
    capacity: { weekday: [2, 2, 2, 2, 2, 2, 2], exceptions: [], stats: [] },
    modifiers: { ...base.modifiers, buffer: 0, review: { enabled: false, days: 2, extra: 0.2 } },
    work: [
      work("draft", 8, "2027-01-05"),
      work("send", 0.5, "2026-12-26", { start: undefined, after: ["draft"], priority: 3 }),
      ...[1, 2, 3].map((i) => work(`read${i}`, 16, "2027-01-15")),
    ],
  }) as PlanInput;
}

describe("relax-and-fix: what it locks, and when it keeps the locked plan", () => {
  it("leaves work that waits, and the first days, unlocked", async () => {
    const model = buildModel(compile(solveInput(chain(), [])));
    const o = { mipAbsGap: model.absGap };
    const rel = await node.solve(model.relaxed(), o);
    const zeros = new Set(Object.keys(rel.values).filter((k) => k.startsWith("y_") && Math.abs(rel.values[k]) < 1e-9));
    const locks = model.locks(rel.values, RELAX_FIX_OPEN_DAYS);
    const first = Math.min(...Object.keys(rel.values).filter((k) => k.startsWith("y_")).map((y) => Number(y.split("_")[2])));
    expect(locks.size).toBeGreaterThan(0);
    for (const y of locks) {
      expect(zeros.has(y)).toBe(true);
      expect(y.startsWith("y_1_")).toBe(false); // send, the only work that waits
      expect(Number(y.split("_")[2])).toBeGreaterThanOrEqual(first + RELAX_FIX_OPEN_DAYS);
    }
    // the case that used to fail: locking every 0 loses work the whole model places
    const all = await node.solve(model.withOff(zeros), o);
    expect(model.unpaidCost(all.values)).toBeGreaterThan(model.unpaidCost(rel.values) + RELAX_FIX_SLACK + 1);

    const rec = recording();
    const s = await schedule(chain(), rec);
    expect(rec.calls).toEqual(["fractional", "locked"]);
    expect(s.buckets.find((b) => b.id === "send")!.shortfall).toBe(0);
  }, 60_000);

  // the locked plan, made worse by `quarters` of one task's work
  const worse = async (bucket: number, quarters: number) => {
    const rec = recording((k, r) => (k === "locked" ? { ...r, values: { ...r.values, [`s_${bucket}`]: r.values[`s_${bucket}`] + quarters } } : r));
    await schedule(chain(), rec);
    return rec.calls;
  };

  it("keeps a locked plan within rounding of the fractional one", async () => {
    expect(await worse(2, 2)).toEqual(["fractional", "locked"]); // two quarter hours of ordinary work
  }, 60_000);

  it("solves the whole model when the locked plan is clearly worse", async () => {
    expect(await worse(2, 3)).toEqual(["fractional", "locked", "whole"]); // three of them
    expect(await worse(1, 1)).toEqual(["fractional", "locked", "whole"]); // one of priority-3 work
  }, 60_000);
});
