// Where lazy (compile's lazy pass) and coarse without it differ in the near window: buckets, days,
// demand, pace targets and the model's rows on near variables. Usage: npx jiti planning/two-level/lazy-diff.ts [end]
import { readFileSync } from "node:fs";
import { importPlanJSON } from "../../src/core/plan-file";
import { headNode } from "../../src/core/history";
import { branchLog } from "../../src/core/branches";
import { solveInput } from "../../src/core/schedule";
import { compile } from "../../src/core/compile";
import { buildModel, buildTargets } from "../../src/core/model";
import { coarseLayout, type CoarseOptions } from "../../src/core/coarse";
import { PlanInputSchema } from "../../src/core/schema";

const file = process.env.PLAN ?? "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan/january-draft.shed.json";
const f = importPlanJSON(readFileSync(file, "utf8"), { trusted: true });
const log = branchLog(f.tree, f.log);
const base = headNode(f.tree).inputs;
const now = { date: "2026-12-11", minute: 900 };
const end = process.argv[2] ?? "2027-12-31";
const p = PlanInputSchema.parse({ ...structuredClone(base), horizon: { ...base.horizon, end } });
const input = solveInput(p, log, now);
const o: CoarseOptions = { near: "deadline", relaxFix: false };
const today = now.date;
const A = compile(input);
const B = compile(input, { lazy: { coarse: o, today } });
const la = coarseLayout(A, o, today)!;
const lb = coarseLayout(B, o, today, B.lazy?.nearEnd)!;
console.log("nearEnd", A.days[la.nearEnd].date, B.days[lb.nearEnd].date, "lazy from", B.lazy && [...B.lazy.aggregates.values()][0]?.windows[0]);
const ne = la.nearEnd;
const ia = new Map(A.buckets.map((b) => [b.bucket.id, b]));
let n = 0;
const ta = buildTargets(A);
const tb = buildTargets(B);
for (const b of B.buckets) {
  const a = ia.get(b.bucket.id);
  if (!a) {
    if (b.days.some((d) => d <= ne)) console.log("new in near", b.bucket.id);
    continue;
  }
  const near = (x: number[]) => x.filter((d) => d <= ne).join(",");
  const diffs: string[] = [];
  if (near(a.days) !== near(b.days)) diffs.push("days");
  for (const k of ["demand", "minDemand", "maxDemand", "minSession", "maxPerDay", "earliestStart", "earliestFinish", "priority"] as const) if (a[k] !== b[k]) diffs.push(`${k} ${a[k]}→${b[k]}`);
  if (a.preds.map((p) => A.buckets[p].bucket.id).join() !== b.preds.map((p) => B.buckets[p].bucket.id).join()) diffs.push("preds");
  let td = 0;
  for (let d = 0; d <= ne; d++) td += Math.abs(ta[a.index][d] - tb[b.index][d]);
  if (td > 1e-6) diffs.push(`target ${td.toFixed(2)}`);
  if (diffs.length && n++ < 40) console.log(b.bucket.id, diffs.join("; "));
}
console.log("buckets differing:", n, "deps", A.deps.length, B.deps.length);
// the models: rows over near variables only
const ma = buildModel(A, { coarse: la });
const mb = buildModel(B, { coarse: lb });
const nearRows = (lp: string, plan: typeof A) => {
  const id = (b: string) => plan.buckets[Number(b)].bucket.id;
  return new Set(lp.split("\n").filter((l) => /^ *(ms|mx|dv|sb)_\d+_\d+:/.test(l)).map((l) => l.replace(/_(\d+)_(\d+)/g, (_, b, d) => `_${id(b)}_${d}`).trim()));
};
const ra = nearRows(ma.lp, A);
const rb = nearRows(mb.lp, B);
const onlyA = [...ra].filter((r) => !rb.has(r));
const onlyB = [...rb].filter((r) => !ra.has(r));
console.log("near rows only in coarse", onlyA.length, "only in lazy", onlyB.length);
console.log(onlyA.slice(0, 8).join("\n"));
console.log(onlyB.slice(0, 8).join("\n"));
