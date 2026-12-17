/** The 8-week model as the app sends it: whole, fractional, and locked (relax-and-fix). Writes to argv[2]. */
import { writeFileSync } from "node:fs";
import longRun from "../../src/core/fixtures/long-run.json";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { solveInput } from "../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { createNodeSolver } from "../../src/core/solver-node";

async function main() {
  const out = process.argv[2];
  const p = PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
  const model = buildModel(compile(solveInput(p, [], { date: "2026-12-11", minute: 900 })));
  const rel = await createNodeSolver().solve(model.relaxed(), { mipAbsGap: model.absGap });
  const off = new Set(Object.keys(rel.values).filter((k) => k.startsWith("y_") && Math.abs(rel.values[k]) < 1e-9));
  writeFileSync(`${out}/week8-fractional.lp`, model.relaxed());
  writeFileSync(`${out}/week8-locked.lp`, model.withOff(off));
  console.log("absGap", model.absGap, "locked", off.size, "same whole LP as the fixture:", model.lp.length);
}
void main();
