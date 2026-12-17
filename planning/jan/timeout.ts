// The January draft with "after" links on every exam part (what timed out with nothing placed).
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/january-draft.shed.json`, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const p = structuredClone(headNode(f.tree).inputs);
for (const g of p.work.filter((w) => w.name.endsWith("exam (Jan)"))) {
  const parts = p.work.filter((w) => w.parent === g.id);
  const writing = parts.filter((w) => w.name.startsWith("Flashcards writing"));
  for (const w of parts) {
    delete w.start;
    delete w.deadline;
    const sec = w.name.split("section ")[1];
    if (w.name.startsWith("Flashcards review")) w.after = parts.filter((x) => x !== w && !x.name.startsWith("Flashcards review") && !x.name.startsWith("Past") && (x.name.endsWith(`section ${sec}`) || x.name.endsWith("section all"))).map((x) => x.id);
    if (w.name.startsWith("Past exam")) w.after = writing.map((x) => x.id);
  }
}
const s = await schedule(p, createNodeSolver(), log, { now: { date: "2026-12-11", minute: 900 }, solve: { timeLimitSec: Number(process.argv[2] ?? 8) } });
const after = s.days.filter((d) => d.date > "2026-12-19").reduce((a, d) => a + d.allocated, 0);
console.log(s.status, Math.round(s.solveMs), "ms; hours after Dec 19:", after.toFixed(1));
for (const i of s.issues.filter((i) => i.severity !== "error")) console.log(`[${i.severity}] ${i.message.slice(0, 200)}`);
console.log(s.issues.filter((i) => i.severity === "error").length, "errors");
import { solveInput as si } from "../../src/core/schedule";
import { compile as cp } from "../../src/core/compile";
import { buildModel as bm } from "../../src/core/model";
const m = bm(cp(si(p, log, { date: "2026-12-11", minute: 900 })));
console.log("binaries", m.binaries, "order", m.orderBinaries);
