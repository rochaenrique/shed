// What the far part adds: binaries by kind and where, and the whole solve's time with far order switches relaxed.
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { coarseLayout } from "../../src/core/coarse";
import { createNodeSolver } from "../../src/core/solver-node";
const f = importPlanJSON(readFileSync("C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json", "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 900 };
const solver = createNodeSolver();
for (const end of (process.argv[2] ?? "2027-06-30,2027-12-31").split(",")) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const c = compile(solveInput(p, log, now));
  const lay = coarseLayout(c, { near: "deadline" }, now.date)!;
  const m = buildModel(c, { coarse: lay });
  const bins = m.lp.split("\nBinary\n")[1].split("\nEnd")[0].trim().split(/\s+/);
  const farStep = (k: string) => Number(k.split("_")[2]) > lay.nearEnd;
  const kinds = { y: bins.filter((b) => b.startsWith("y_")).length, dnNear: bins.filter((b) => b.startsWith("dn_") && !farStep(b)).length, dnFar: bins.filter((b) => b.startsWith("dn_") && farStep(b)).length };
  const ints = m.lp.split("\nGeneral\n")[1].split("\nBinary")[0].trim().split(/\s+/).length;
  const deps = c.deps.length;
  console.log(end, JSON.stringify(kinds), "general ints", ints, "deps", deps, "buckets", c.buckets.length, "rows", m.rows);
  for (const [name, lp] of [["as built", m.lp], ["far order relaxed", m.lp.replace(/\nBinary\n[\s\S]*\nEnd/, (blk) => blk.split(/\s+/).filter((t) => !(t.startsWith("dn_") && farStep(t))).join(" ").replace("Binary", "\nBinary\n").replace("End", "\nEnd"))]] as const) {
    const t = performance.now();
    const r = await solver.solve(lp, { mipAbsGap: m.absGap, timeLimitSec: 30 });
    console.log("  ", name, r.status, (performance.now() - t).toFixed(0), "ms", "obj", r.objective?.toFixed?.(0));
  }
}
