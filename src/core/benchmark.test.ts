import { describe, expect, it } from "vitest";
import realRun from "./fixtures/real-run.json";
import { schedule } from "./schedule";
import { PlanInputSchema } from "./schema";
import { createNodeSolver } from "./solver-node";

/**
 * The first real run (TODO round 3), anonymised: ~90 items over 20 days with
 * a week grid, dated changes and 100+ pins. Every phase must keep it solving
 * in about a second on a laptop (TODO R4.6); the limit here leaves room for
 * slow CI machines, and the time is printed so a regression is visible.
 */
describe("benchmark: real run", () => {
  it("parses and solves in time", async () => {
    const plan = PlanInputSchema.parse(realRun);
    const s = await schedule(plan, createNodeSolver());
    console.log(`real run: ${s.buckets.length} items, ${s.stats.binaries} binaries, ${Math.round(s.solveMs)} ms (${s.solverStatus})`);
    expect(s.status).not.toBe("failed");
    expect(s.solveMs).toBeLessThan(8000);
  }, 20_000);
});
