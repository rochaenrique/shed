// Compile from today, the near window's cap and warnings for near days only (planning/two-level.md, "Compile
// from today"): model size, time and the near plan against main's coarse, on the January draft with its end
// moved and "today" set by NOW. Usage:
//   NOW=2027-01-10 npx jiti planning/two-level/today.ts [ends] [variants] [runs]
//   variants: main (coarse with lazy, as main has it: the past in the model), today (compiled from today),
//   capped (today, with a far deadline FAR=2027-06-01 added to one task: near window uncapped / capped)
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, type Schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import type { CoarseOptions } from "../../src/core/coarse";
import { profEnable, profTake } from "../../src/core/prof";
import type { LPSolver } from "../../src/core/solver";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const inner = createNodeSolver();
// the LP's size: its text, and its columns as the solver sees them (bounds lines)
let lpBytes = 0;
const solver: LPSolver = {
  name: "sized",
  async solve(lp, o) {
    lpBytes = Math.max(lpBytes, lp.length);
    return inner.solve(lp, o);
  },
};
const ends = (process.argv[2] ?? "2027-03-31,2027-06-30,2027-12-31").split(",");
const variants = (process.argv[3] ?? "main,today").split(",");
const runs = Number(process.argv[4] ?? 3);
const limit = Number(process.env.LIMIT ?? 8);
const opts: Record<string, CoarseOptions | undefined> = {
  full: undefined,
  main: { near: "deadline", relaxFix: false, fromToday: false, maxNearDays: Infinity, nearWarnings: false },
  today: { near: "deadline", relaxFix: false, maxNearDays: Infinity, nearWarnings: false },
  capped: { near: "deadline", relaxFix: false },
  uncapped: { near: "deadline", relaxFix: false, maxNearDays: Infinity },
  final: { near: "deadline", relaxFix: false },
};
// an artificial far deadline (the cap's case): the first task due by the near window gets FAR as its deadline
const far = process.env.FAR;
const SPANS = ["compile", "compile.capacity", "compile.travelWarnings", "compile.cutPast", "buildModel", "edfCheck", "solve", "post.layout"];

const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
for (const end of ends) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  if (far) {
    const w = p.work.find((x) => x.deadline && x.deadline >= now.date && !x.id.includes("@") && x.demand.kind === "fixed")!;
    w.deadline = far;
    console.log(`# ${w.id.slice(0, 0)}one task's deadline moved to ${far}`);
  }
  const res: Record<string, { s: Schedule; ms: number; prof: Map<string, number>; outside: number[]; all: number[]; lp: number }> = {};
  for (let i = 0; i < runs; i++)
    for (const v of variants) {
      profEnable(true);
      lpBytes = 0;
      const t = performance.now();
      const s = await schedule(p, solver, log, { now, coarse: opts[v], solve: { timeLimitSec: limit } });
      const ms = performance.now() - t;
      const prof = new Map([...profTake()].map(([k, e]) => [k, e.ms]));
      profEnable(false);
      const outside = ms - (prof.get("solve") ?? 0) - (prof.get("solve.relaxed") ?? 0);
      const r = res[v];
      if (!r || ms < r.ms) res[v] = { s, ms, prof, outside: [...(r?.outside ?? []), outside], all: [...(r?.all ?? []), ms], lp: lpBytes };
      else Object.assign(r, { outside: [...r.outside, outside], all: [...r.all, ms] });
    }
  const ref = res.main?.s ?? res[variants[0]].s;
  for (const v of variants) {
    const { s, ms, prof, outside, all, lp } = res[v];
    const t0 = s.days.findIndex((d) => d.date >= now.date);
    const nearEnd = s.stats.coarse?.nearEnd ?? end;
    const to = s.days.findIndex((d) => d.date > nearEnd);
    // against the reference (main): hours moved per task-day from today to the near window's end, and per-task totals there
    const idx = new Map(ref.buckets.map((b, j) => [b.id, j]));
    let moved = 0;
    let totals = 0;
    s.buckets.forEach((b, i) => {
      const j = idx.get(b.id);
      let [ta, tb] = [0, 0];
      for (let d = t0; d < (to < 0 ? s.days.length : to); d++) {
        const h = j === undefined ? 0 : ref.alloc[j][d];
        moved += Math.abs(s.alloc[i][d] - h);
        ta += s.alloc[i][d];
        tb += h;
      }
      totals += Math.abs(ta - tb);
    });
    const placed = s.buckets.reduce((a, b, i) => (b.mode === "fixed" ? a + s.alloc[i].slice(t0).reduce((x, h) => x + h, 0) : a), 0);
    const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
    console.log(
      [now.date, end, v, `tasks ${s.buckets.length}`, `bin ${s.stats.binaries}`, `rows ${s.stats.rows}`, `lp ${(lp / 1024).toFixed(0)}k`, `ms ${ms.toFixed(0)}`, `median ${med(all).toFixed(0)}`, `outside ${Math.min(...outside).toFixed(0)}/${med(outside).toFixed(0)}`, `status ${s.solverStatus}`, `placed ${placed.toFixed(2)}`, `short ${short.toFixed(2)}`, `nearMoved ${moved.toFixed(2)}`, `nearTotals ${totals.toFixed(2)}`, `nearEnd ${nearEnd}`, `issues ${s.issues.length}`, ...[...prof].filter(([k, x]) => SPANS.includes(k) || x >= 40).map(([k, x]) => `${k} ${x.toFixed(0)}`)].join("\t"),
    );
  }
}
