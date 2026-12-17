// Lazy repeats and generated work in far cells (compile's `lazy`, coarse.ts): task count, compile and
// re-plan time per end, and how much the near window moves against coarse without lazy. Usage:
//   npx jiti planning/two-level/lazy.ts [ends] [variants] [runs]
//   variants: coarse (near = deadline, solved whole), lazy (the same with lazy far occurrences), full
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, type Schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import type { CoarseOptions } from "../../src/core/coarse";
import { profEnable, profTake } from "../../src/core/prof";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 900 };
const solver = createNodeSolver();
const ends = (process.argv[2] ?? "2027-03-31,2027-06-30,2027-12-31").split(",");
const variants = (process.argv[3] ?? "coarse,lazy").split(",");
const runs = Number(process.argv[4] ?? 3);
const limit = Number(process.env.LIMIT ?? 8);
const opts: Record<string, CoarseOptions | undefined> = {
  full: undefined,
  coarse: { near: "deadline", relaxFix: false, lazy: false },
  lazy: { near: "deadline", relaxFix: false },
};
const SPANS = ["compile", "compile.expand", "compile.capacity", "compile.buckets", "buildModel", "solve", "post.layout", "post.overcommit", "post.explain"];

// the noise floor: the same variant's near window between two ends (each end's best run)
const byEnd: Record<string, Record<string, Schedule>> = {};
for (const end of ends) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const res: Record<string, { s: Schedule; ms: number; prof: Map<string, number>; outside: number[]; all: number[] }> = {};
  for (let i = 0; i < runs; i++)
    for (const v of variants) {
      profEnable(true);
      const t = performance.now();
      const s = await schedule(p, solver, log, { now, coarse: opts[v], solve: { timeLimitSec: limit } });
      const ms = performance.now() - t;
      const prof = new Map([...profTake()].map(([k, e]) => [k, e.ms]));
      profEnable(false);
      // outside the solver: everything but the solves (the solve's time swings with any change to the model)
      const outside = ms - (prof.get("solve") ?? 0) - (prof.get("solve.relaxed") ?? 0);
      const r = res[v];
      if (!r || ms < r.ms) res[v] = { s, ms, prof, outside: [...(r?.outside ?? []), outside], all: [...(r?.all ?? []), ms] };
      else Object.assign(r, { outside: [...r.outside, outside], all: [...r.all, ms] });
    }
  for (const v of variants) (byEnd[v] ??= {})[end] = res[v].s;
  const ref = res.coarse?.s;
  for (const v of variants) {
    const { s, ms, prof, outside, all } = res[v];
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const t0 = s.days.findIndex((d) => d.date >= now.date);
    const nearEnd = s.stats.coarse?.nearEnd ?? end;
    const ne = s.days.findIndex((d) => d.date > nearEnd);
    const nearTo = ne < 0 ? s.days.length : ne;
    // against coarse without lazy: hours moved per task-day in the near window
    let moved = 0;
    let missing = 0;
    // per task: its near total against coarse's (moved between near and far, not just between days)
    let totals = 0;
    const tops: [string, number][] = [];
    if (ref && v !== "coarse") {
      const idx = new Map(ref.buckets.map((b, j) => [b.id, j]));
      s.buckets.forEach((b, i) => {
        const j = idx.get(b.id);
        let ta = 0;
        let tb = 0;
        for (let d = t0; d < nearTo; d++) {
          const r = j === undefined ? 0 : ref.alloc[j][d];
          moved += Math.abs(s.alloc[i][d] - r);
          ta += s.alloc[i][d];
          tb += r;
        }
        totals += Math.abs(ta - tb);
        if (Math.abs(ta - tb) > 0.01) tops.push([`${b.mode}:${b.id}`, ta - tb]);
      });
      // near hours of tasks the lazy plan doesn't have
      const mine = new Set(s.buckets.map((b) => b.id));
      ref.buckets.forEach((b, j) => {
        if (mine.has(b.id)) return;
        for (let d = t0; d < nearTo; d++) missing += ref.alloc[j][d];
      });
    }
    const placed = s.buckets.reduce((a, b, i) => (b.mode === "fixed" ? a + s.alloc[i].slice(t0).reduce((x, h) => x + h, 0) : a), 0);
    const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
    console.log(
      [end, v, `buckets ${s.buckets.length}`, `bin ${s.stats.binaries}`, `rows ${s.stats.rows}`, `ms ${ms.toFixed(0)}`, `median ${med(all).toFixed(0)}`, `outside ${Math.min(...outside).toFixed(0)}/${med(outside).toFixed(0)}`, `compile ${(prof.get("compile") ?? 0).toFixed(0)}`, `status ${s.solverStatus}`, `placed ${placed.toFixed(2)}`, `short ${short.toFixed(2)}`, `nearMoved ${moved.toFixed(2)}`, `nearMissing ${missing.toFixed(2)}`, `nearTotals ${totals.toFixed(2)}`, `aggregates ${s.stats.coarse?.aggregates ?? 0}`, `nearEnd ${s.stats.coarse?.nearEnd ?? "-"}`, ...[...prof].filter(([k, x]) => SPANS.includes(k) || x >= 40).map(([k, x]) => `${k} ${x.toFixed(0)}`)].join("\t"),
    );
    if (process.env.TOPS) console.log(tops.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 15).map(([k, x]) => `${k} ${x.toFixed(2)}`).join("\n"));
  }
}
/** Hours moved per task-day between two plans, today to `nearEnd`; and the per-task near totals moved. */
function moved(a: Schedule, b: Schedule, nearEnd: string): [number, number] {
  const t0 = a.days.findIndex((d) => d.date >= now.date);
  const to = a.days.findIndex((d) => d.date > nearEnd);
  const ib = new Map(b.buckets.map((x, j) => [x.id, j]));
  let days = 0;
  let totals = 0;
  a.buckets.forEach((x, i) => {
    const j = ib.get(x.id);
    let [ta, tb] = [0, 0];
    for (let d = t0; d < to; d++) {
      const h = j === undefined ? 0 : b.alloc[j][d];
      days += Math.abs(a.alloc[i][d] - h);
      ta += a.alloc[i][d];
      tb += h;
    }
    totals += Math.abs(ta - tb);
  });
  return [days, totals];
}
for (const v of variants)
  for (let k = 1; k < ends.length; k++) {
    const [a, b] = [byEnd[v][ends[k - 1]], byEnd[v][ends[k]]];
    const [days, totals] = moved(a, b, a.stats.coarse?.nearEnd ?? ends[k - 1]);
    console.log(`${v}: ${ends[k - 1]} vs ${ends[k]}\tnearMoved ${days.toFixed(2)}\tnearTotals ${totals.toFixed(2)}`);
  }
