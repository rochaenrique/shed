// The heuristic (src/core/heuristic.ts) on every model planning/speed/models.ts lists: does it plan, is its plan
// one the MIP accepts (its own row check, and HiGHS with the plan's whole numbers fixed), and its objective
// against the MIP's (whole model, the app's options).
//   npx jiti planning/speed/heur-check.ts [filter]
import { performance } from "node:perf_hooks";
import { modelCases, buildCase } from "./models";
import { heuristic } from "../../src/core/heuristic";
import { highsOptions } from "../../src/core/solver";
import { highsWithLog } from "./cases";
import { split, join } from "./lp";

const filter = process.argv[2] ?? "";
const { highs } = await highsWithLog();
const rows: string[] = [];
for (const mc of modelCases()) {
  if (filter && !mc.name.includes(filter)) continue;
  const c = buildCase(mc);
  const m = c.model;
  const h = heuristic(m.ir, { budgetMs: 2000 });
  if (!h.ok) {
    rows.push(`${mc.name.padEnd(22)} DECLINED ${h.reason}`);
    continue;
  }
  // HiGHS with the heuristic's integers (and far cells) fixed: Optimal means the plan is one the model accepts
  const s = split(m.lp);
  const fixed = [...m.ir.ints, ...m.ir.bins, ...m.ir.bounds.filter((b) => /^x_\d+_c\d+$/.test(b.v)).map((b) => b.v)];
  s.bounds.push(...fixed.map((v) => ` ${v} = ${h.values[v] ?? 0}`));
  s.general = [];
  s.binary = [];
  const lp = highs.solve(join(s), highsOptions({}));
  const t = performance.now();
  const mip = highs.solve(m.lp, highsOptions({ mipAbsGap: m.absGap, timeLimitSec: 30 }));
  const mipMs = performance.now() - t;
  const vals = (r: typeof mip) => Object.fromEntries(Object.entries(r.Columns).map(([k, x]) => [k, x.Primal ?? 0]));
  const unpaidH = m.unpaidCost(h.values);
  const unpaidM = m.unpaidCost(vals(mip));
  rows.push(
    `${mc.name.padEnd(22)} heur ${h.ms.toFixed(0).padStart(5)} ms obj ${h.objective.toFixed(1).padStart(12)} (LP-fixed ${lp.Status === "Optimal" ? lp.ObjectiveValue.toFixed(1) : lp.Status})` +
      ` | MIP ${mipMs.toFixed(0).padStart(5)} ms obj ${mip.ObjectiveValue.toFixed(1).padStart(12)} ${mip.Status}` +
      ` | Δ ${(h.objective - mip.ObjectiveValue).toFixed(1).padStart(8)} unpaid ${unpaidH.toFixed(0)}/${unpaidM.toFixed(0)} gap ${m.absGap.toFixed(0)}`,
  );
  console.log(rows.at(-1));
}
console.log("\n" + rows.join("\n"));
