/** Where one 8-week re-plan spends its time, by phase (prof.ts spans). npx jiti planning/native/prof-long.ts */
import longRun from "../../src/core/fixtures/long-run.json";
import { profEnable, profTake } from "../../src/core/prof";
import { schedule } from "../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { createNodeSolver } from "../../src/core/solver-node";

async function main() {
  const solver = createNodeSolver();
  const p = PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
  const now = { date: "2026-12-11", minute: 900 };
  await schedule(p, solver, [], { now });
  profEnable(true);
  const t = performance.now();
  await schedule(p, solver, [], { now });
  const total = performance.now() - t;
  for (const [k, v] of [...profTake()].sort((a, b) => b[1].ms - a[1].ms)) console.log(k.padEnd(30), v.ms.toFixed(1), "ms");
  console.log("total".padEnd(30), total.toFixed(1), "ms");
}
void main();
