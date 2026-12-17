// Re-plan cost of the January draft at several plan ends (the same plan, end moved; nothing else added).
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule, solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { createNodeSolver } from "../../src/core/solver-node";
import { profEnable, profTake } from "../../src/core/prof";
import { planToText } from "../../src/core/plan-text";

const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const f = importPlanJSON(readFileSync(`${dir}/${process.argv[2] ?? "january-draft.shed.json"}`, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 15 * 60 };
const solver = createNodeSolver();
const ends = (process.argv[3] ?? "2026-12-19,2027-01-24,2027-02-28,2027-03-31").split(",");
for (const end of ends) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  let t = performance.now();
  const c = compile(solveInput(p, log, { now }));
  const compileMs = performance.now() - t;
  t = performance.now();
  const m = buildModel(c);
  const modelMs = performance.now() - t;
  const runs: number[] = [];
  let st = "";
  let issues = 0;
  profEnable(true);
  profTake();
  for (let i = 0; i < 3; i++) {
    t = performance.now();
    const s = await schedule(p, solver, log, { now });
    runs.push(performance.now() - t);
    st = s.status;
    issues = s.issues.filter((x) => x.severity === "error").length;
  }
  const prof = profTake();
  const top = [...prof.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 5).map(([k, v]) => `${k} ${(v.ms / 3).toFixed(0)}`).join(", ");
  runs.sort((a, b) => a - b);
  const gen = c.buckets?.length ?? 0;
  console.log(`${end}: days ${c.days.length} buckets ${gen} binaries ${m.binaries} lp ${(m.lp?.length ?? 0) / 1024 | 0}KB | compile ${compileMs.toFixed(0)}ms model ${modelMs.toFixed(0)}ms | schedule median ${runs[1].toFixed(0)}ms (${runs.map((x) => x.toFixed(0)).join("/")}) ${st}, ${issues} errors | ${top} | text ${planToText(p).length / 1024 | 0}KB`);
}
