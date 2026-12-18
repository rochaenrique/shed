// Where a solve's time goes: HiGHS's log for the whole model with the app's options, reduced to the
// presolve line, the root LP, and each new incumbent (time, objective, dual bound).
//   CASES=long,jan24,mar31c npx jiti planning/speed/timeline.ts [absGap override]
import { performance } from "node:perf_hooks";
import { CASES, makeCase, highsWithLog } from "./cases";
import { highsOptions } from "../../src/core/solver";

const { highs, take } = await highsWithLog();
for (const name of CASES) {
  const c = makeCase(name);
  const m = c.model;
  const gap = process.argv[2] ? Number(process.argv[2]) : m.absGap;
  console.log(`\n## ${name}: ${c.plan.buckets.length} tasks, ${c.plan.days.length} days, ${m.binaries} binaries (${m.orderBinaries} order), ${m.rows} rows, ${m.freeCells} free cells, absGap ${m.absGap}`);
  take();
  let t = performance.now();
  const rl = highs.solve(m.relaxed(), { ...highsOptions({ mipAbsGap: gap }), output_flag: true });
  const lpMs = performance.now() - t;
  take();
  t = performance.now();
  const r = highs.solve(m.lp, { ...highsOptions({ mipAbsGap: gap, timeLimitSec: 30 }), output_flag: true, mip_min_logging_interval: 0 });
  const ms = performance.now() - t;
  const lines = take();
  console.log(`LP relaxation ${lpMs.toFixed(0)} ms, obj ${rl.ObjectiveValue.toFixed(1)}; MIP ${r.Status} ${ms.toFixed(0)} ms, obj ${r.ObjectiveValue.toFixed(1)} (MIP - LP = ${(r.ObjectiveValue - rl.ObjectiveValue).toFixed(1)})`);
  for (const l of lines) {
    if (/^Presolve|reductions|^\s+(Rows|Columns|Matrix)|Presolving model|^Objective function|^Solving MIP model with:|^\s+\d+ rows/.test(l)) console.log("  " + l.trim());
    // node log lines: the source letter, nodes..., best bound, best sol, gap, ..., time
    else if (/^\s*[A-Za-z ]\s+\d+\s+\d+\s+\d+\s+[\d.]+%/.test(l)) console.log("  " + l.replace(/\s+/g, " ").trim());
    else if (/Timing|Solving report|Status|Primal bound|Dual bound|Gap|Solution status|Timing|Nodes|LP iterations|^\s+(Total|Presolve|Solve|Postsolve)/.test(l)) console.log("  " + l.trim());
  }
}
