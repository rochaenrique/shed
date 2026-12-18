// The app's re-plan today, per case: schedule() end to end (Node, the app's solve path: relax-and-fix
// for 42+ detailed days, the fallback), split into the solver and everything else. Best and median of RUNS.
//   CASES=long,jan24,mar31c RUNS=3 npx jiti planning/speed/app.ts
import { performance } from "node:perf_hooks";
import { CASES, makeCase, NOW, med } from "./cases";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import { profEnable, profTake } from "../../src/core/prof";

const runs = Number(process.env.RUNS ?? 3);
const solver = createNodeSolver();
for (const name of CASES) {
  const c = makeCase(name);
  const tot: number[] = [];
  const sol: number[] = [];
  let status = "";
  for (let i = 0; i < runs + 1; i++) {
    profEnable(true);
    const t = performance.now();
    const s = await schedule(c.input, solver, c.log, { now: NOW, coarse: c.coarse });
    const ms = performance.now() - t;
    const prof = new Map([...profTake()].map(([k, e]) => [k, e.ms]));
    profEnable(false);
    status = s.solverStatus ?? String(s.status);
    if (i === 0) continue; // warm-up
    tot.push(ms);
    sol.push((prof.get("solve") ?? 0) + (prof.get("solve.relaxed") ?? 0));
  }
  const outside = tot.map((t, i) => t - sol[i]);
  console.log(`${name}\ttotal ${med(tot).toFixed(0)} ms (best ${Math.min(...tot).toFixed(0)})\tsolver ${med(sol).toFixed(0)} ms\toutside the solver ${med(outside).toFixed(0)} ms\t${status}`);
}
