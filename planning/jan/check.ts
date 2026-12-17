import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
const f = importPlanJSON(readFileSync("C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json", "utf8"), { trusted: true });
const h = headNode(f.tree);
console.log(h.label, h.inputs.name, h.inputs.horizon, Object.keys(f.tree.branches ?? {}));
