// The full model's plan as a reference for coarse variants (planning/two-level.md "Deadlines inside a cell"):
// per task, the hours after today and the shortfall, written to REF_DIR (outside the repo: task ids can hold
// real names). Usage: NOW=2026-12-11 LIMIT=120 REF_DIR=dir npx jiti planning/two-level/ref.ts [ends]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const dir = process.env.REF_DIR!;
mkdirSync(dir, { recursive: true });
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const limit = Number(process.env.LIMIT ?? 120);
const solver = createNodeSolver();
for (const end of (process.argv[2] ?? "2027-03-31,2027-06-30,2027-12-31").split(",")) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const t = performance.now();
  const s = await schedule(p, solver, log, { now, solve: { timeLimitSec: limit } });
  const t0 = s.days.findIndex((d) => d.date >= now.date);
  const tasks = Object.fromEntries(s.buckets.map((b, i) => [b.id, { after: s.alloc[i].slice(t0).reduce((a, h) => a + h, 0), short: b.shortfall, fixed: b.mode === "fixed" }]));
  const placed = s.buckets.reduce((a, b, i) => (b.mode === "fixed" ? a + s.alloc[i].slice(t0).reduce((x, h) => x + h, 0) : a), 0);
  const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
  writeFileSync(`${dir}/ref-${now.date}-${end}.json`, JSON.stringify({ status: s.solverStatus, ms: performance.now() - t, placed, short, tasks }));
  console.log(now.date, end, s.solverStatus, `${((performance.now() - t) / 1000).toFixed(1)} s`, `placed ${placed.toFixed(2)}`, `short ${short.toFixed(2)}`);
}
