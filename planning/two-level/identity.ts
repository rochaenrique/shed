// Without `coarse`, a schedule must not change at all (byte for byte, solve times aside). Writes each case's
// schedule as JSON to OUT (a folder); run it on main and on a branch, then compare the folders. Cases: every
// example (today a few days in, so days are settled), both fixtures, the January draft at its own end
// (full model). With MAIN_COARSE=1 it adds coarse cases with this branch's new options turned off, to
// compare against main's coarse. Usage: OUT=dir npx jiti planning/two-level/identity.ts
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { EXAMPLES } from "../../src/core/examples";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { schedule } from "../../src/core/schedule";
import { createNodeSolver } from "../../src/core/solver-node";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { addDays } from "../../src/core/dates";
import longRun from "../../src/core/fixtures/long-run.json";
import realRun from "../../src/core/fixtures/real-run.json";

const out = process.env.OUT!;
mkdirSync(out, { recursive: true });
const solver = createNodeSolver();
const solve = { timeLimitSec: 60 };
const strip = (s: object) => JSON.stringify(s, (k, v) => (k === "solveMs" ? 0 : v instanceof Map ? [...v] : v));
const cases: [string, PlanInput, Parameters<typeof schedule>[2], Parameters<typeof schedule>[3]][] = [];
for (const e of EXAMPLES) {
  const p = e.make("2026-12-07");
  cases.push([e.id, p, [], { now: { date: addDays("2026-12-07", 3), minute: 600 }, solve }]);
  cases.push([`${e.id}-start`, p, [], { solve }]);
}
cases.push(["long-run", PlanInputSchema.parse(structuredClone(longRun)) as PlanInput, [], { now: { date: "2026-12-11", minute: 900 }, solve }]);
cases.push(["real-run", PlanInputSchema.parse(structuredClone(realRun)) as PlanInput, [], { now: { date: "2026-12-11", minute: 900 }, solve }]);
const file = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
if (existsSync(file)) {
  const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
  const log = branchLog(f.tree, f.log);
  const base = headNode(f.tree).inputs;
  cases.push(["draft-jan24", base, log, { now: { date: "2026-12-11", minute: 900 }, solve }]);
  if (process.env.MAIN_COARSE) {
    const off = { near: "deadline" as const, relaxFix: false, fromToday: false, maxNearDays: Infinity, nearWarnings: false };
    cases.push(["draft-mar31-coarse", { ...base, horizon: { ...base.horizon, end: "2027-03-31" } }, log, { now: { date: "2026-12-11", minute: 900 }, solve, coarse: off }]);
    cases.push(["long-run-coarse", PlanInputSchema.parse(structuredClone(longRun)) as PlanInput, [], { now: { date: "2026-12-11", minute: 900 }, solve, coarse: { ...off, near: 14 } }]);
  }
}
for (const [id, p, log, o] of cases) {
  const s = await schedule(p, solver, log, o);
  writeFileSync(`${out}/${id}.json`, strip(s));
  console.log(id, s.status, s.days.length, s.buckets.length);
}
