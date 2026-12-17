import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/january-draft.shed.json`, "utf8"), { trusted: true });
const p = headNode(f.tree).inputs;
const m = buildModel(compile(solveInput(p, branchLog(f.tree, f.log), { date: "2026-12-11", minute: 900 })));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const highs: any = await (await import("highs")).default();
for (const n of [1, 10, 100, 1000, 100000]) {
  const t = performance.now();
  const r = highs.solve(m.lp, { time_limit: 20, mip_rel_gap: 0.01, mip_abs_gap: 8, output_flag: false, mip_max_nodes: n });
  console.log("max nodes", n, (performance.now() - t).toFixed(0), "ms", r.Status, Math.round(r.ObjectiveValue));
}
