// What the far part's rows are, by kind (planning/two-level.md "Deadlines inside a cell"): the LP's rows
// counted by their name's prefix, per variant. Usage: NOW=2026-12-11 npx jiti planning/two-level/rows.ts [end] [variants]
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { coarseLayout, type CoarseOptions } from "../../src/core/coarse";
import { PlanInputSchema } from "../../src/core/schema";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const end = process.argv[2] ?? "2027-06-30";
const B: CoarseOptions = { near: "deadline", relaxFix: false };
const vs: Record<string, CoarseOptions> = { proto: { ...B, inCell: false }, cells: B };
for (const v of (process.argv[3] ?? "proto,cells").split(",")) {
  const co = vs[v];
  const p = PlanInputSchema.parse({ ...structuredClone(base), horizon: { ...base.horizon, end } });
  const c = compile(solveInput(p, log, now), { lazy: { coarse: co, today: now.date }, fromToday: true });
  const m = buildModel(c, { coarse: coarseLayout(c, co, now.date, c.lazy?.nearEnd) });
  const by = new Map<string, number>();
  for (const l of m.lp.split("\n")) {
    const r = /^ ([a-z]+)\d*_/.exec(l);
    if (r && l.includes(":")) by.set(r[1], (by.get(r[1]) ?? 0) + 1);
  }
  const vars = new Set(m.lp.match(/\bx[or]?_\d+_(?:\d+_)?c\d+\b/g) ?? []);
  console.log(now.date, end, v, `rows ${m.rows}`, [...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" "), `far vars ${vars.size}`);
}
