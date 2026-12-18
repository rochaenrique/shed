// What the MIP encodes, counted per case: tasks by mode, cells, switches and how loose their big-M is
// against the task's own remaining demand, minimum sessions, spread, after-links, weekly totals, reviews.
//   CASES=long,jan24,mar31c npx jiti planning/speed/shape.ts
import { CASES, makeCase } from "./cases";
import { fixedKey } from "../../src/core/compile";
import { Q } from "../../src/core/model";

for (const name of CASES) {
  const { plan, model, layout } = makeCase(name);
  const near = (d: number) => !layout || d <= layout.nearEnd;
  const modes: Record<string, number> = {};
  let cells = 0, loose = 0, sumU = 0, sumUt = 0, minQ = 0, min1 = 0, spread = 0, weekly = 0, review = 0, waits = 0;
  const demandQ: number[] = [];
  for (const b of plan.buckets) {
    modes[b.mode] = (modes[b.mode] ?? 0) + 1;
    if (b.spread > 1) spread++;
    if (b.weeks) weekly++;
    if (b.reviewHours > 0) review++;
    if (b.preds.length) waits++;
    let fx = 0;
    for (const d of b.days) fx += plan.fixed.get(fixedKey(b.index, d)) ?? 0;
    const rem = Math.max(0, b.maxDemand - (b.past?.hours ?? 0) - fx);
    if (b.mode === "fixed") demandQ.push(rem * Q);
    for (const d of b.days) {
      if (!near(d) || plan.fixed.has(fixedKey(b.index, d))) continue;
      const U = model.upper[b.index][d];
      if (U <= 0) continue;
      cells++;
      sumU += U * Q;
      const m = Math.max(b.minSession, 0.25);
      if (m <= 0.25) min1++;
      else minQ++;
      if (b.mode === "fixed" && !b.weeks) {
        const ut = Math.max(Math.min(U, rem), Math.min(m, U));
        sumUt += ut * Q;
        if (ut < U - 1e-9) loose++;
      } else sumUt += U * Q;
    }
  }
  demandQ.sort((a, b) => a - b);
  const pct = (p: number) => demandQ[Math.floor(p * (demandQ.length - 1))];
  console.log(
    `${name}: ${plan.buckets.length} tasks ${JSON.stringify(modes)}, ${plan.days.length} days (${layout ? layout.nearEnd + 1 : plan.days.length} near), ` +
      `${cells} free near cells, ${model.binaries} binaries (${model.orderBinaries} order), ${model.rows} rows\n` +
      `  switches with min session 1 quantum: ${min1}, longer: ${minQ}; spread tasks ${spread}, weekly-total tasks ${weekly}, review tasks ${review}, waiting tasks ${waits}, deps ${plan.deps.length}\n` +
      `  big-M: mean U ${(sumU / cells).toFixed(1)} quanta; capped by the task's remaining demand ${(sumUt / cells).toFixed(1)}; ${loose} of ${cells} cells tighter\n` +
      `  remaining demand of fixed tasks (quanta): p10 ${pct(0.1)}, p50 ${pct(0.5)}, p90 ${pct(0.9)}, max ${pct(1)}; capacity per day (h): ${plan.days
        .filter((d) => near(d.index))
        .map((d) => d.capacity)
        .reduce((a, c) => a + c, 0)
        .toFixed(0)} over the near days`,
  );
}
