import { performance } from "node:perf_hooks";
import longRun from "../../src/core/fixtures/long-run.json";
import { PlanInputSchema } from "../../src/core/schema";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
const solver = createNodeSolver();
const p = PlanInputSchema.parse(longRun);
for (let i = 0; i < 4; i++) {
  const t = performance.now();
  const s = await schedule(p, solver, [], { now: { date: "2026-12-11", minute: 900 } });
  console.log((performance.now() - t).toFixed(0), "ms", s.status, s.issues.filter((x) => x.severity === "error").length, "errors", s.days.length, "days");
}
