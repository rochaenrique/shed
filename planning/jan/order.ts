import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
for (const name of ["real-copy", "january-draft"]) {
  const f = importPlanJSON(readFileSync(`${dir}/${name}.shed.json`, "utf8"), { trusted: true });
  const p = headNode(f.tree).inputs;
  const m = buildModel(compile(solveInput(p, branchLog(f.tree, f.log), { date: "2026-12-11", minute: 900 })));
  console.log(name, "binaries", m.binaries, "order", m.orderBinaries);
}
