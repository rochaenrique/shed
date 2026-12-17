/**
 * The models for the PDLP/GPU bench: the 8-week fixture and the January draft ended at Feb 28 and
 * Mar 31, as the app builds them. Per size: <name>.lp (the whole MIP), <name>.relaxed.lp (its LP
 * relaxation) and <name>.json (gap, sizes, the WASM solve times).
 *   npx jiti planning/native/gpu/export.ts [january-draft.shed.json] [models dir]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import longRun from "../../../src/core/fixtures/long-run.json";
import { branchLog } from "../../../src/core/branches";
import { compile } from "../../../src/core/compile";
import { headNode } from "../../../src/core/history";
import { buildModel } from "../../../src/core/model";
import { importPlanJSON } from "../../../src/core/plan-file";
import { solveInput } from "../../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../../src/core/schema";
import { createNodeSolver } from "../../../src/core/solver-node";

const jan = process.argv[2] ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const out = process.argv[3] ?? new URL("./models", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const now = { date: "2026-12-11", minute: 15 * 60 };

async function main() {
  mkdirSync(out, { recursive: true });
  const solver = createNodeSolver();
  const cases: [string, PlanInput, Parameters<typeof solveInput>[1]][] = [
    ["week8", PlanInputSchema.parse(structuredClone(longRun)) as PlanInput, []],
  ];
  if (existsSync(jan)) {
    const f = importPlanJSON(readFileSync(jan, "utf8"), { trusted: true });
    const base = headNode(f.tree).inputs;
    for (const [name, end] of [["jan-feb28", "2027-02-28"], ["jan-mar31", "2027-03-31"]]) {
      cases.push([name, { ...structuredClone(base), horizon: { ...base.horizon, end } }, branchLog(f.tree, f.log)]);
    }
  } else console.log("no January draft at", jan);

  for (const [name, input, log] of cases) {
    const c = compile(solveInput(input, log, now));
    const m = buildModel(c);
    writeFileSync(`${out}/${name}.lp`, m.lp);
    writeFileSync(`${out}/${name}.relaxed.lp`, m.relaxed());
    const time = async (lp: string, timeLimitSec: number) => {
      const t = performance.now();
      const r = await solver.solve(lp, { mipAbsGap: m.absGap, timeLimitSec });
      return { ms: Math.round(performance.now() - t), status: r.status, objective: r.objective };
    };
    await time(m.relaxed(), 60); // warm-up
    const info = { days: c.days.length, binaries: m.binaries, orderBinaries: m.orderBinaries, absGap: m.absGap, lpKB: Math.round(m.lp.length / 1024), wasmRelaxed: await time(m.relaxed(), 120), wasmWhole: await time(m.lp, 120) };
    writeFileSync(`${out}/${name}.json`, JSON.stringify(info, null, 1));
    console.log(name, JSON.stringify(info));
  }
}
void main();
