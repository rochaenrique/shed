// Detail window: solve time and the plan's hours per task, by end date and nearDays.
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/january-draft.shed.json`, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const solver = createNodeSolver();
const now = { date: "2026-12-11", minute: 900 };
for (const end of ["2027-01-24", "2027-02-28", "2027-03-31"]) {
  const res: Record<string, { ms: number; per: Map<string, number>; short: number; near: number[] }> = {};
  for (const nd of [1000, 28, 21]) {
    const p = { ...structuredClone(base), horizon: { ...base.horizon, end }, nearDays: nd };
    const runs = [];
    let s;
    for (let i = 0; i < 2; i++) { s = await schedule(p, solver, log, { now }); runs.push(s.solveMs); }
    const per = new Map<string, number>();
    s!.buckets.forEach((b, bi) => per.set(b.id, s!.alloc[bi].reduce((a, h) => a + h, 0)));
    const short = s!.buckets.reduce((a, b) => a + (b.shortfall ?? 0), 0);
    // hours per day in the next 14 days
    const near = s!.days.filter((d) => d.date >= now.date).slice(0, 14).map((d) => d.allocated);
    res[nd] = { ms: Math.min(...runs), per, short, near };
  }
  const diff = (a: Map<string, number>, b: Map<string, number>) => [...a].reduce((t, [k, v]) => t + Math.abs(v - (b.get(k) ?? 0)), 0);
  const nearDiff = (a: number[], b: number[]) => a.reduce((t, v, i) => t + Math.abs(v - b[i]), 0);
  for (const nd of ["1000", "28", "21"]) console.log(end, `near ${nd.padStart(4)}`, `${res[nd].ms.toFixed(0).padStart(5)} ms`, `short ${res[nd].short.toFixed(2)}h`, `task hours moved vs full ${diff(res["1000"].per, res[nd].per).toFixed(2)}h`, `next 14 days moved ${nearDiff(res["1000"].near, res[nd].near).toFixed(2)}h`);
}
