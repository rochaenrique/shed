import { readFileSync, writeFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { planToText } from "../../src/core/plan-text";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/real-copy.shed.json`, "utf8"), { trusted: true });
const p = headNode(f.tree).inputs;
writeFileSync(`${dir}/current.txt`, planToText(p));
console.log(f.tree.head, Object.keys(f.tree.nodes).length, "nodes", f.log.length, "log", p.horizon, p.work.length, "work", p.events.length, "events");
