// Coarse variants against the full model's plan (ref.ts) on the January draft with its end moved
// (planning/two-level.md "Deadlines inside a cell", "The stop rule"): time, status, gap, placed and short
// hours, and how many tasks' hours after today differ from the reference. Variants are interleaved; the
// best of `runs` is kept. Prints counts only (task ids can hold real names), unless DEBUG=1.
// Usage: NOW=2026-12-11 REF_DIR=dir npx jiti planning/two-level/cells.ts [ends] [variants] [runs]
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, type Schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import type { CoarseOptions } from "../../src/core/coarse";
import type { LPSolver, LPSolveOptions } from "../../src/core/solver";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: process.env.NOW ?? "2026-12-11", minute: 900 };
const inner = createNodeSolver();
let gap = 0;
let rows = 0;
const solver: LPSolver = {
  name: "gap",
  async solve(lp, o?: LPSolveOptions) {
    gap = o?.mipAbsGap ?? 0;
    rows = lp.split("\n").filter((l) => /^ \w+: /.test(l)).length;
    return inner.solve(lp, o);
  },
};
const ends = (process.argv[2] ?? "2027-03-31,2027-06-30,2027-12-31").split(",");
const variants = (process.argv[3] ?? "proto,cells").split(",");
const runs = Number(process.argv[4] ?? 1);
const limit = Number(process.env.LIMIT ?? 8);
const B: CoarseOptions = { near: "deadline", relaxFix: false };
const opts: Record<string, CoarseOptions> = {
  // the prototype's far cells: one capacity row per cell, the stop gap as before
  proto: { ...B, inCell: false, farGap: false },
  // capacity rows inside a cell
  cells: { ...B, farGap: false },
  // without lazy repeats (every occurrence its own task), before and after
  protoAll: { ...B, inCell: false, farGap: false, lazy: false },
  cellsAll: { ...B, farGap: false, lazy: false },
  // and the stop gap from the near window plus a per-cell allowance
  gap: { ...B, farGap: true },
};
const ref = (end: string) => JSON.parse(readFileSync(`${process.env.REF_DIR}/ref-${now.date}-${end}.json`, "utf8")) as { placed: number; short: number; tasks: Record<string, { after: number; short: number; fixed: boolean }> };
for (const end of ends) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const r = ref(end);
  const best: Record<string, { s: Schedule; ms: number; gap: number; rows: number; all: number[] }> = {};
  for (let i = 0; i < runs; i++)
    for (const v of variants) {
      const t = performance.now();
      const s = await schedule(p, solver, log, { now, coarse: opts[v], solve: { timeLimitSec: limit } });
      const ms = performance.now() - t;
      const b = best[v];
      if (!b || ms < b.ms) best[v] = { s, ms, gap, rows, all: [...(b?.all ?? []), ms] };
      else b.all.push(ms);
    }
  for (const v of variants) {
    const { s, ms, gap: g, rows: n, all } = best[v];
    const t0 = s.days.findIndex((d) => d.date >= now.date);
    const placed = s.buckets.reduce((a, b, i) => (b.mode === "fixed" ? a + s.alloc[i].slice(t0).reduce((x, h) => x + h, 0) : a), 0);
    const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
    // per task, against the full model (summed far tasks: by series and the reference's occurrences can't be matched; skipped)
    let diff = 0;
    let differ = 0;
    const out: string[] = [];
    s.buckets.forEach((b, i) => {
      const x = r.tasks[b.id];
      if (!x || b.mode !== "fixed") return;
      const d = s.alloc[i].slice(t0).reduce((a, h) => a + h, 0) - x.after;
      if (Math.abs(d) < 0.125) return;
      diff += Math.abs(d);
      differ++;
      if (process.env.DEBUG) out.push(`  ${b.id} ${d > 0 ? "+" : ""}${d.toFixed(2)} (short ${x.short} → ${b.shortfall})`);
    });
    // by series (the id before "@"), so summed far tasks compare with the reference's occurrences
    if (process.env.DEBUG) {
      const by = new Map<string, [number, number, number, number]>();
      const key = (id: string) => id.split("@")[0] + (id.includes("#") ? "#" + id.split("#")[1].split(":")[0] : "");
      s.buckets.forEach((b, i) => {
        if (b.mode !== "fixed") return;
        const e = by.get(key(b.id)) ?? [0, 0, 0, 0];
        e[0] += s.alloc[i].slice(t0).reduce((a, h) => a + h, 0);
        e[1] += b.shortfall;
        by.set(key(b.id), e);
      });
      for (const [id, x] of Object.entries(r.tasks)) {
        if (!x.fixed) continue;
        const e = by.get(key(id)) ?? [0, 0, 0, 0];
        e[2] += x.after;
        e[3] += x.short;
        by.set(key(id), e);
      }
      for (const [k, e] of by) if (Math.abs(e[0] - e[2]) >= 0.125 || Math.abs(e[1] - e[3]) >= 0.125) out.push(`  series ${k}: ${e[0].toFixed(2)} vs ${e[2].toFixed(2)}, short ${e[1].toFixed(2)} vs ${e[3].toFixed(2)}`);
    }
    const med = [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)];
    console.log([now.date, end, v, s.solverStatus, `ms ${ms.toFixed(0)}`, `median ${med.toFixed(0)}`, `gap ${g.toFixed(1)}`, `rows ${n}`, `placed ${placed.toFixed(2)} (full ${r.placed.toFixed(2)})`, `short ${short.toFixed(2)} (full ${r.short.toFixed(2)})`, `tasks differ ${differ} (${diff.toFixed(2)} h)`, `overflow ${s.stats.coarse?.overflow ?? 0}`].join("\t"));
    for (const l of out) console.log(l);
  }
}
