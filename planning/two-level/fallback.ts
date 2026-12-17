// Why relax-and-fix falls back to the whole model: unpaid quanta (s_, k_, r_) of the fractional and locked solves.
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
for (const [end, co] of [["2027-01-24", false], ["2027-03-31", true]] as const) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const c = compile(solveInput(p, log, now));
  const m = buildModel(c, { coarse: co ? coarseLayout(c, { near: "deadline" }, now.date) : null });
  const rel = await solver.solve(m.relaxed(), { mipAbsGap: m.absGap });
  const t0 = c.days.findIndex((d) => d.date === now.date);
  const from = Number(process.env.LOCK_FROM ?? 0);
  const off = new Set(Object.keys(rel.values).filter((k) => k.startsWith("y_") && Math.abs(rel.values[k]) < 1e-9 && Number(k.split("_")[2]) >= t0 + from));
  const t = performance.now();
  const locked = await solver.solve(m.withOff(off), { mipAbsGap: m.absGap });
  console.log("locked solve", (performance.now() - t).toFixed(0), "ms");
  const unpaid = (v: Record<string, number>) => Object.entries(v).filter(([k, x]) => /^[skr]_/.test(k) && x > 1e-6);
  console.log(end, co ? "coarse" : "full", "off", off.size, "of", m.binaries, "| frac", rel.status, unpaid(rel.values).map(([k, x]) => `${k}=${x.toFixed(2)}`).join(" "), "| locked", locked.status, unpaid(locked.values).map(([k, x]) => `${k}=${x.toFixed(2)}`).join(" "));
}
