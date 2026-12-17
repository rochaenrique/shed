import { readFileSync, writeFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
for (const n of ["real-copy", "january-draft"]) {
  const f = importPlanJSON(readFileSync(`${dir}/${n}.shed.json`, "utf8"), { trusted: true });
  writeFileSync(`${dir}/${n}.raw.json`, JSON.stringify({ tree: f.tree, log: f.log }));
}
