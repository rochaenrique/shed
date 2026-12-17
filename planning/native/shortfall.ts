/** Which items carry the 8-week plan's shortfall, and what blocks them. */
import longRun from "../../src/core/fixtures/long-run.json";
import { schedule } from "../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { createNodeSolver } from "../../src/core/solver-node";
async function main() {
  const p = PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
  const s = await schedule(p, createNodeSolver(), [], { now: { date: "2026-12-11", minute: 900 } });
  const short = s.buckets.filter((b) => (b as { shortfall?: number }).shortfall);
  console.log(Object.keys(s.buckets[0]).join(", "));
  for (const b of short.slice(0, 20)) console.log(JSON.stringify(b).slice(0, 300));
  for (const i of s.issues.slice(0, 25)) console.log(i.severity, "|", (i as { message?: string }).message ?? JSON.stringify(i).slice(0, 200));
}
void main();
