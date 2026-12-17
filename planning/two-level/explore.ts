import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
const f = importPlanJSON(readFileSync("C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json", "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 900 };
for (const end of ["2027-01-24", "2027-03-31", "2027-06-30"]) {
  const p = { ...structuredClone(base), horizon: { ...base.horizon, end } };
  const c = compile(solveInput(p, log, now));
  const fixed = c.buckets.filter((b) => b.mode === "fixed" && b.demand > 0);
  const own = fixed.filter((b) => !b.bucket.id.includes("@") && b.bucket.deadline);
  const gen = fixed.filter((b) => b.bucket.id.includes("@"));
  const nodl = fixed.filter((b) => !b.bucket.deadline);
  const latest = (xs: typeof fixed) => xs.map((b) => b.to).sort().pop();
  console.log(end, "buckets", c.buckets.length, "fixed", fixed.length, "own w/ deadline", own.length, latest(own), "generated", gen.length, latest(gen), "no deadline", nodl.length, nodl.map((b) => `${b.label}:${b.demand}`).slice(0, 8).join("; "), "| elastic", c.buckets.filter((b) => b.mode !== "fixed").map((b) => b.label).join(", "));
  console.log("  own deadlines:", own.map((b) => b.to).sort().slice(-8).join(" "));
  console.log("  rates/weeks:", fixed.filter((b) => b.weeks || b.bucket.demand.kind === "rate").map((b) => `${b.label} ${b.from}..${b.to}`).join("; "));
}
