// Solver settings on the January draft (and its end moved to Feb 28): time and objective.
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getHighs = async (): Promise<any> => (await import("highs")).default();
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/january-draft.shed.json`, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const highs = await getHighs();
const settings: Record<string, Record<string, unknown>> = {
  now: { mip_rel_gap: 0.01 },
  gap2: { mip_rel_gap: 0.02 },
  gap5: { mip_rel_gap: 0.05 },
  heur03: { mip_rel_gap: 0.01, mip_heuristic_effort: 0.3 },
  heur01: { mip_rel_gap: 0.01, mip_heuristic_effort: 0.01 },
  nosym: { mip_rel_gap: 0.01, mip_detect_symmetry: false },
};
for (const end of ["2027-01-24", "2027-02-28"]) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const m = buildModel(compile(solveInput(p, log, { date: "2026-12-11", minute: 900 })));
  for (const [name, lp, o] of [["relaxed", m.relaxed(), {}], ["presolveOff", m.lp, { presolve: "off" }], ["simplex", m.relaxed(), { solver: "simplex" }], ["ipm", m.relaxed(), { solver: "ipm" }], ["pdlp", m.relaxed(), { solver: "pdlp" }]] as const) {
    const t = performance.now();
    const r = highs.solve(lp, { time_limit: 20, output_flag: false, ...o });
    console.log(end, String(name).padEnd(11), `${(performance.now() - t).toFixed(0).padStart(6)} ms`, r.Status, Math.round(r.ObjectiveValue), `lp ${(lp.length / 1024) | 0} KB`);
  }
  console.log("rows", m.lp.split("\n").length);
  for (const [name, o] of Object.entries({ now: settings.now })) {
    const t = performance.now();
    const r = highs.solve(m.lp, { time_limit: 20, mip_abs_gap: 8, output_flag: false, ...o });
    console.log(end, name.padEnd(7), `${(performance.now() - t).toFixed(0).padStart(6)} ms`, r.Status, Math.round(r.ObjectiveValue));
  }
}
