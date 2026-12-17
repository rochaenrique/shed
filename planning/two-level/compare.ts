// How much the near window (today → Jan 24) moves between plans: the full model at different ends (the noise
// floor: what moving the end does anyway) against the two-level model. Usage: npx jiti planning/two-level/compare.ts
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, type Schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import type { CoarseOptions } from "../../src/core/coarse";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 900 };
const solver = createNodeSolver();
const nearTo = process.env.NEAR_TO ?? "2027-01-24";
const runs: [string, string, CoarseOptions | undefined, number][] = (process.env.RUNS ?? "full@2027-01-24,full@2027-02-28,full@2027-03-31,deadline@2027-02-28,deadline@2027-03-31")
  .split(",")
  .map((x) => {
    const [v, end] = x.split("@");
    const [kind, whole] = [v.replace("-whole", ""), v.endsWith("-whole")];
    const near = kind === "deadline" ? ("deadline" as const) : Number(kind.slice(1)) * 7;
    return [x, end, kind === "full" ? undefined : { near, ...(whole && { relaxFix: false }) }, kind === "full" ? 120 : 8];
  });
const out: Record<string, Schedule> = {};
for (const [name, end, coarse, limit] of runs) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  out[name] = await schedule(p, solver, log, { now, coarse, solve: { timeLimitSec: limit } });
  console.log(name, out[name].solverStatus, out[name].solveMs.toFixed(0), "ms");
}
const cmp = (a: Schedule, b: Schedule, to: string) => {
  let m = 0;
  for (const [i, bk] of a.buckets.entries()) {
    const j = b.buckets.findIndex((x) => x.id === bk.id);
    for (let d = 0; d < a.days.length; d++) {
      const day = a.days[d];
      if (day.date < now.date || day.date > to) continue;
      m += Math.abs(a.alloc[i][d] - (j < 0 ? 0 : b.alloc[j][d]));
    }
  }
  return m / 2; // hours moved: each hour moved counts once
};
const names = Object.keys(out);
const in14 = new Date(Date.parse(now.date) + 13 * 864e5).toISOString().slice(0, 10);
console.log(`hours moved in ${now.date}..${nearTo} (and in the next 14 days), pairwise:`);
for (let i = 0; i < names.length; i++)
  for (let j = i + 1; j < names.length; j++) console.log(`  ${names[i]} vs ${names[j]}: ${cmp(out[names[i]], out[names[j]], nearTo).toFixed(2)} h (${cmp(out[names[i]], out[names[j]], in14).toFixed(2)} h)`);
const near = (s: Schedule) => s.days.filter((d) => d.date >= now.date && d.date <= nearTo).reduce((a, d) => a + d.allocated, 0);
for (const n of names) console.log(`  ${n}: ${near(out[n]).toFixed(2)} h planned in the window; short ${out[n].buckets.reduce((a, b) => a + b.shortfall, 0).toFixed(2)} h: ${out[n].buckets.filter((b) => b.shortfall > 0).map((b) => `${b.label} ${b.shortfall} (${b.from}..${b.to})`).join("; ")}`);
