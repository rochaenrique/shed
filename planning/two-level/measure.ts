// Two-level horizon (src/core/coarse.ts): solve time, model size and plan quality against the full model,
// on the January draft with its end moved. Usage:
//   npx jiti planning/two-level/measure.ts [ends] [variants] [runs]
//   ends: 2027-01-24,2027-02-28,...   variants: full,deadline,w6,w10,deadline-wk (weeks only, no month cells)
import { readFileSync, writeFileSync } from "node:fs";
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
const inner = createNodeSolver();
// each solver call, timed: relax-and-fix makes two or three per plan
let calls: string[] = [];
const solver = {
  name: "timed",
  async solve(lp: string, o?: object) {
    const t = performance.now();
    const r = await inner.solve(lp, o);
    const kind = !lp.includes("\nBinary") ? "frac" : lp.includes(" = 0\nGeneral") || /y_\d+_\d+ = 0\n/.test(lp) ? "locked" : "whole";
    calls.push(`${kind} ${(performance.now() - t).toFixed(0)}`);
    return r;
  },
};
const ends = (process.argv[2] ?? "2027-01-24,2027-02-28,2027-03-31").split(",");
const variants = (process.argv[3] ?? "full,deadline,w6,w10").split(",");
const runs = Number(process.argv[4] ?? 2);
const limit = Number(process.env.LIMIT ?? 8);

const opts: Record<string, CoarseOptions | undefined> = {
  full: undefined,
  deadline: { near: "deadline" },
  "deadline-wk": { near: "deadline", monthAfterWeeks: Infinity },
  w6: { near: 42 },
  w10: { near: 70 },
  w4: { near: 28 },
  "deadline-whole": { near: "deadline", relaxFix: false },
  "w4-whole": { near: 28, relaxFix: false },
  "deadline-wk-whole": { near: "deadline", monthAfterWeeks: Infinity, relaxFix: false },
  "w6-whole": { near: 42, relaxFix: false },
  "w10-whole": { near: 70, relaxFix: false },
};

const rows: Record<string, unknown>[] = [];
for (const end of ends) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const res: Record<string, { s: Schedule; ms: number[]; prof: string }> = {};
  // the quality reference: the full model with a long time limit, solved once
  const refLimit = Number(process.env.REF_LIMIT ?? 0);
  if (refLimit) {
    const t = performance.now();
    const s = await schedule(p, solver, log, { now, solve: { timeLimitSec: refLimit } });
    res.ref = { s, ms: [performance.now() - t], prof: "" };
  }
  // interleaved, so a busy machine slows every variant alike; the fastest run counts
  for (let i = 0; i < runs; i++)
    for (const v of variants) {
      profEnable(true);
      calls = [];
      const t = performance.now();
      const s = await schedule(p, solver, log, { now, coarse: opts[v], solve: { timeLimitSec: limit } });
      const ms = performance.now() - t;
      const prof = [...[...profTake()].filter(([k]) => ["compile", "buildModel"].includes(k)).map(([k, e]) => `${k} ${e.ms.toFixed(0)}`), ...calls].join(", ");
      profEnable(false);
      const r = (res[v] ??= { s, ms: [], prof });
      r.ms.push(ms);
      if (ms <= Math.min(...r.ms)) Object.assign(r, { s, prof });
    }
  const vs = res.ref ? ["ref", ...variants] : variants;
  const ref = res.ref?.s;
  for (const v of vs) {
    const { s, ms, prof } = res[v];
    const di = (date: string) => s.days.findIndex((d) => d.date >= date);
    const t0 = di(now.date);
    const fixedB = s.buckets.map((b, i) => [b, i] as const).filter(([b]) => b.mode === "fixed");
    const placed = fixedB.reduce((a, [, i]) => a + s.alloc[i].slice(t0).reduce((x, h) => x + h, 0), 0);
    const short = s.buckets.reduce((a, b) => a + b.shortfall, 0);
    const nearEnd = s.stats.coarse?.nearEnd ?? end;
    const ne = s.days.findIndex((d) => d.date > nearEnd);
    const nearTo = ne < 0 ? s.days.length : ne;
    // against the full model: hours moved per task-day in the near window and the next 14 days, task totals
    let nearMoved = 0;
    let next14 = 0;
    let totals = 0;
    if (ref && v !== "ref" && res.ref !== undefined)
      s.buckets.forEach((b, i) => {
        const j = ref.buckets.findIndex((x) => x.id === b.id);
        for (let d = t0; d < nearTo; d++) nearMoved += Math.abs(s.alloc[i][d] - ref.alloc[j][d]);
        for (let d = t0; d < t0 + 14; d++) next14 += Math.abs(s.alloc[i][d] - ref.alloc[j][d]);
        totals += Math.abs(b.allocated - ref.buckets[j].allocated);
      });
    // far days: over capacity after the spread, and days below a task's minimum session
    let over = 0;
    for (let d = nearTo; d < s.days.length; d++) {
      over += Math.max(0, s.days[d].allocated - s.days[d].capacity);
    }
    const row = {
      end,
      variant: v,
      nearEnd: s.stats.coarse ? nearEnd : "-",
      days: s.days.length,
      cells: s.stats.coarse?.cells ?? 0,
      buckets: s.buckets.length,
      binaries: s.stats.binaries,
      rows: s.stats.rows,
      freeCells: s.stats.freeCells,
      ms: Math.min(...ms).toFixed(0),
      solveMs: s.solveMs.toFixed(0),
      status: s.solverStatus,
      placed: placed.toFixed(2),
      short: short.toFixed(2),
      nearMoved: ref && v !== "ref" && res.ref !== undefined ? nearMoved.toFixed(2) : "-",
      next14: ref && v !== "ref" && res.ref !== undefined ? next14.toFixed(2) : "-",
      totalsMoved: ref && v !== "ref" && res.ref !== undefined ? totals.toFixed(2) : "-",
      farOver: over.toFixed(2),
      overflow: (s.stats.coarse?.overflow ?? 0).toFixed(2),
      runs: ms.map((x) => x.toFixed(0)).join("/"),
      prof,
    };
    rows.push(row);
    console.log(Object.values(row).join("\t"));
  }
}
writeFileSync(`planning/two-level/results-${Date.now()}.json`, JSON.stringify(rows, null, 1));
