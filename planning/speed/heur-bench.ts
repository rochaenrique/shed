// The heuristic against the MIP: time, and objective priced in the model the app solves.
//   CASES=long,jan24,mar31c RUNS=3 npx jiti planning/speed/heur-bench.ts
// For each case: the heuristic (its own cost, and the exact objective with every x fixed; for far cells
// also with them left to an LP), the whole MIP with the app's options, and relax-and-fix as schedule()
// runs it. Objectives split into unpaid (shortfall, shrink, overshoot) and the rest.
import { performance } from "node:perf_hooks";
import { CASES, makeCase, highsWithLog, med } from "./cases";
import { split, join, integers } from "./lp";
import { objCoefs, byFamily } from "./decompose";
import { heuristic } from "./heur";
import { highsOptions } from "../../src/core/solver";

const runs = Number(process.env.RUNS ?? 3);
const { highs } = await highsWithLog();
const vals = (r: { Columns: Record<string, { Primal?: number }> }) => Object.fromEntries(Object.entries(r.Columns).map(([k, x]) => [k, x.Primal ?? 0]));

/** the model with these columns fixed, as an LP */
function fixLP(lp: string, values: Record<string, number>, cols: string[]): string {
  const s = split(lp);
  s.bounds.push(...cols.map((v) => ` ${v} = ${values[v] ?? 0}`));
  s.general = [];
  s.binary = [];
  return join(s);
}

for (const name of CASES) {
  const c = makeCase(name);
  const lp = c.model.lp;
  const coefs = objCoefs(lp);
  const ints = integers(split(lp));
  const unpaid = (v: Record<string, number>) => {
    const f = byFamily(coefs, v);
    return (f.get("shortfall") ?? 0) + (f.get("shrink") ?? 0) + (f.get("overshoot") ?? 0) + (f.get("review short") ?? 0);
  };
  const rows: string[] = [];
  const line = (label: string, ms: number[] | number, obj: number, v: Record<string, number> | null, ref: number) =>
    rows.push(
      `${label.padEnd(34)} ${(Array.isArray(ms) ? med(ms) : ms).toFixed(0).padStart(6)} ms  obj ${obj.toFixed(1).padStart(12)} (${obj - ref >= 0 ? "+" : ""}${(obj - ref).toFixed(1)})  unpaid ${v ? unpaid(v).toFixed(0) : "?"}  rest ${v ? (obj - unpaid(v)).toFixed(1) : "?"}`,
    );

  // the MIP, whole, app options
  const mipMs: number[] = [];
  let mip = null as null | ReturnType<typeof highs.solve>;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    mip = highs.solve(lp, highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: 60 }));
    mipMs.push(performance.now() - t);
  }
  const ref = mip!.ObjectiveValue;
  line(`MIP whole (${mip!.Status})`, mipMs, ref, vals(mip!), ref);

  // the heuristic
  const hMs: number[] = [];
  let h = heuristic(lp);
  for (let i = 0; i < runs; i++) {
    h = heuristic(lp);
    hMs.push(h.ms);
  }
  const xs = Object.keys(h.values).filter((k) => k.startsWith("x_"));
  const exact = highs.solve(fixLP(lp, h.values, [...new Set([...ints, ...xs])]), highsOptions({}));
  line(`heuristic (own cost ${h.cost.toFixed(1)})`, hMs, exact.Status === "Optimal" ? exact.ObjectiveValue : NaN, exact.Status === "Optimal" ? vals(exact) : null, ref);
  if (exact.Status !== "Optimal") rows.push(`  heuristic plan rejected by the model: ${exact.Status}`);
  const t1 = performance.now();
  const polish = highs.solve(fixLP(lp, h.values, ints), highsOptions({}));
  const pMs = performance.now() - t1;
  line(`heuristic + LP over x (y fixed)`, h.ms + pMs, polish.ObjectiveValue, vals(polish), ref);
  rows.push(`  phases ${JSON.stringify(Object.fromEntries(Object.entries(h.phases).map(([k, v]) => [k, Math.round(v)])))} rounds ${h.rounds}`);
  console.log(`\n## ${name}: ${c.model.binaries} binaries, absGap ${c.model.absGap}`);
  console.log(rows.join("\n"));
}
