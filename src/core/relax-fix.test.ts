import { describe, expect, it } from "vitest";
import longRun from "./fixtures/long-run.json";
import realRun from "./fixtures/real-run.json";
import { planNow } from "./replan";
import { RELAX_FIX_DAYS, schedule } from "./schedule";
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
    const rec = recording();
    const s = await schedule(long(), rec, [], { now });
    expect(s.days.length).toBeGreaterThanOrEqual(RELAX_FIX_DAYS);
    expect(rec.calls).toEqual(["fractional", "locked"]);
    expect(s.status).toBe("ok");
    // the whole model (the fractional solve refused) leaves the same work short
    const whole = recording((k, r) => (k === "fractional" ? { ...r, status: "Infeasible" } : r));
    const w = await schedule(long(), whole, [], { now });
    expect(whole.calls).toEqual(["fractional", "whole"]);
    expect(short(s)).toBeCloseTo(short(w), 5);
  }, 60_000);

  it("falls back to the whole model when the locked one leaves more work unpaid", async () => {
    const rec = recording((k, r) => (k === "locked" ? { ...r, values: { ...r.values, s_0: (r.values.s_0 ?? 0) + 4 } } : r));
    const s = await schedule(long(), rec, [], { now });
    expect(rec.calls).toEqual(["fractional", "locked", "whole"]);
    expect(s.status).toBe("ok");
  }, 60_000);

  it("solves a short plan whole, in one go", async () => {
    const p = PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;
    const rec = recording();
    const s = await schedule(p, rec, [], { now: planNow(p.horizon.start, 9 * 60) });
    expect(s.days.length).toBeLessThan(RELAX_FIX_DAYS);
    expect(rec.calls).toEqual(["whole"]);
  }, 30_000);
});
