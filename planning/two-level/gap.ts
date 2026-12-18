// The stop gap on coarse models (planning/two-level.md "The stop rule"): what absGap comes from, and HiGHS's
// log on one model: when its best plan was found and how the gap closed. Usage:
//   NOW=2026-12-11 npx jiti planning/two-level/gap.ts [end] [farGap: 1|0] [limit] [log: 1|0]
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { coarseLayout, type CoarseOptions } from "../../src/core/coarse";
import { highsOptions } from "../../src/core/solver";
import { PlanInputSchema } from "../../src/core/schema";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const end = process.argv[2] ?? "2027-06-30";
const co: CoarseOptions = { near: "deadline", relaxFix: false, farGap: process.argv[3] !== "0" };
const p = PlanInputSchema.parse({ ...structuredClone(base), horizon: { ...base.horizon, end } });
const c = compile(solveInput(p, log, now), { lazy: { coarse: co, today: now.date }, fromToday: true });
const m = buildModel(c, { coarse: coarseLayout(c, co, now.date, c.lazy?.nearEnd) });
console.log(end, "absGap", m.absGap.toFixed(1), JSON.stringify(m.gapParts));
const lines: string[] = [];
const highs = await ((await import("highs")).default as unknown as (o: object) => Promise<{ solve(lp: string, o: object): { Status: string; ObjectiveValue: number } }>)({ print: (s: string) => lines.push(s), printErr: (s: string) => lines.push(s) });
const t = performance.now();
const r = highs.solve(m.lp, { ...highsOptions({ mipAbsGap: m.absGap, timeLimitSec: Number(process.argv[4] ?? 8) }), output_flag: true, log_to_console: true });
const ms = performance.now() - t;
// the B&B table: rows with a time; an incumbent change is a new primal bound
const table = lines.filter((l) => /^\s*[A-Z ]?\s+\d+\s+\d+\s+\d+\s+[\d.]+%/.test(l));
let lastPrimal = "";
let found = "";
for (const l of table) {
  const cols = l.trim().split(/\s+/);
  const primal = cols.find((x, i) => i > 3 && /^[\d.]+$/.test(x) && Number(x) > 1e3) ?? "";
  if (primal && primal !== lastPrimal) {
    lastPrimal = primal;
    found = cols.at(-1)!;
  }
}
console.log(r.Status, `${ms.toFixed(0)} ms`, "obj", r.ObjectiveValue.toFixed(1), "last better plan at", found);
if (process.argv[5] === "1") for (const l of table) console.log(l);
