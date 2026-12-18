// Re-plans after an edit: the MIP from scratch (as the app does) against the heuristic from scratch and
// the heuristic started from the plan before the edit. Objectives priced in the edited model.
//   CASES=long,jan24,mar31c EDITS=more,dayoff,newtask,earlier npx jiti planning/speed/edits.ts
import { performance } from "node:perf_hooks";
import { CASES, makeCase, build, highsWithLog, NOW, type Case } from "./cases";
import { split, join, integers } from "./lp";
import { objCoefs, byFamily } from "./decompose";
import { heuristic } from "./heur";
import { highsOptions } from "../../src/core/solver";
import type { PlanInput } from "../../src/core/schema";

const { highs } = await highsWithLog();
const edits = (process.env.EDITS ?? "more,dayoff,newtask,earlier").split(",");
const vals = (r: { Columns: Record<string, { Primal?: number }> }) => Object.fromEntries(Object.entries(r.Columns).map(([k, x]) => [k, x.Primal ?? 0]));

function fixLP(lp: string, values: Record<string, number>, cols: string[]): string {
  const s = split(lp);
  s.bounds.push(...cols.map((v) => ` ${v} = ${values[v] ?? 0}`));
  s.general = [];
  s.binary = [];
  return join(s);
}
/** a heuristic plan's exact objective in a model, and its unpaid part */
function price(c: Case, values: Record<string, number>) {
  const ints = integers(split(c.model.lp));
  const xs = Object.keys(values).filter((k) => k.startsWith("x_"));
  const r = highs.solve(fixLP(c.model.lp, values, [...new Set([...ints, ...xs])]), highsOptions({}));
  return r.Status === "Optimal" ? r.ObjectiveValue : NaN;
}
/** x columns by task id and day, so a plan carries over to a model whose task indices moved */
const keyed = (c: Case, values: Record<string, number>) => {
  const out = new Map<string, number>();
  for (const [k, v] of Object.entries(values)) {
    const m = /^x_(\d+)_(c?\d+)$/.exec(k);
    if (m) out.set(`${c.plan.buckets[Number(m[1])].bucket.id}|${m[2]}`, v);
  }
  return out;
};
const unkey = (c: Case, m: Map<string, number>) => {
  const out: Record<string, number> = {};
  c.plan.buckets.forEach((b) => {
    for (const d of [...b.days.map(String), ...(c.layout?.cells.map((x) => `c${x.index}`) ?? [])]) {
      const v = m.get(`${b.bucket.id}|${d}`);
      if (v !== undefined) out[`x_${b.index}_${d}`] = v;
    }
  });
  return out;
};

function edit(kind: string, p: PlanInput): PlanInput {
  const q = structuredClone(p);
  const leaves = q.work.filter((w) => w.demand?.kind === "fixed" && (w.demand as { hours: number }).hours >= 2 && !q.work.some((c) => c.parent === w.id) && (!w.deadline || w.deadline > NOW.date) && !w.id.includes("@"));
  if (kind === "more") {
    const w = leaves[0];
    w.demand = { kind: "fixed", hours: (w.demand as { hours: number }).hours + 2 } as typeof w.demand;
  } else if (kind === "dayoff") q.capacity.exceptions = [...(q.capacity.exceptions ?? []), { id: "xoff", from: "2026-12-16", to: "2026-12-16", op: "set", value: 0, label: "" } as never];
  else if (kind === "newtask") q.work.push({ id: "wnew", name: "New", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: "2026-12-20" } as never);
  else if (kind === "earlier") {
    const w = leaves.filter((x) => x.deadline && x.deadline >= "2026-12-20").sort((a, b) => (b.demand as { hours: number }).hours - (a.demand as { hours: number }).hours)[0];
    const d = new Date(w.deadline + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 4);
    w.deadline = d.toISOString().slice(0, 10);
  }
  return q;
}

console.log("case\tedit\tMIP ms\tMIP obj\theur cold ms\tcold obj\theur from last ms\tfrom last obj\tstart kept\tfrom MIP plan ms\tfrom MIP obj\th moved: MIP re-solve\th moved: heur from MIP plan");
for (const name of CASES) {
  const base = makeCase(name);
  const baseMip = highs.solve(base.model.lp, highsOptions({ mipAbsGap: base.model.absGap, timeLimitSec: 60 }));
  const baseHeur = heuristic(base.model.lp);
  const lastHeur = keyed(base, baseHeur.values);
  const lastMip = keyed(base, vals(baseMip));
  for (const e of edits) {
    const c = build(`${name}~${e}`, edit(e, base.input), base.log, base.coarse);
    const coefs = objCoefs(c.model.lp);
    void coefs;
    void byFamily;
    let t = performance.now();
    const mip = highs.solve(c.model.lp, highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: 60 }));
    const mipMs = performance.now() - t;
    const cold = heuristic(c.model.lp);
    const warm = heuristic(c.model.lp, { start: unkey(c, lastHeur) });
    const warmM = heuristic(c.model.lp, { start: unkey(c, lastMip) });
    const ref = mip.ObjectiveValue;
    // hours on other task-days than the plan before the edit (near days and far cells, by task id), half the sum of |change|
    const moved = (after: Record<string, number>) => {
      const a = keyed(c, after);
      let q = 0;
      for (const k of new Set([...a.keys(), ...lastMip.keys()])) q += Math.abs((a.get(k) ?? 0) - (lastMip.get(k) ?? 0));
      return (q / 2 / 4).toFixed(1);
    };
    const d = (v: number) => `${v - ref >= 0 ? "+" : ""}${(v - ref).toFixed(1)}`;
    t = performance.now();
    console.log(
      [name, e, mipMs.toFixed(0), ref.toFixed(1), cold.ms.toFixed(0), d(price(c, cold.values)), warm.ms.toFixed(0), d(price(c, warm.values)), `${warm.phases.startKept}/${c.plan.buckets.length}`, warmM.ms.toFixed(0), d(price(c, warmM.values)), moved(vals(mip)), moved(warmM.values)].join("\t"),
    );
  }
}
