// Where the integrality gap is: the objective of the LP relaxation and of the MIP's plan, split by
// term family (shortfall, shrink, review, daily pace, weekly pace, switches, stability, …).
//   CASES=long,jan24 npx jiti planning/speed/decompose.ts
import { CASES, makeCase, highsWithLog } from "./cases";
import { split } from "./lp";
import { highsOptions } from "../../src/core/solver";

export function objCoefs(lp: string): Map<string, number> {
  const s = split(lp);
  const text = s.obj.join(" ").replace(/^\s*obj:/, "");
  const coefs = new Map<string, number>();
  const re = /([+-])?\s*([\d.]+)\s+([A-Za-z_][\w]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) coefs.set(m[3], (coefs.get(m[3]) ?? 0) + (m[1] === "-" ? -1 : 1) * Number(m[2]));
  return coefs;
}

const family = (v: string) => {
  const p = v.split("_")[0];
  return (
    {
      s: "shortfall",
      k: "shrink",
      r: "review short",
      o: "overshoot",
      u: "daily pace",
      v: "daily pace",
      pu: "weekly pace",
      pv: "weekly pace",
      y: "switches (day used, mixing)",
      su: "stability",
      sv: "stability",
      x: "x (stability 0-plan, spare)",
    } as Record<string, string>
  )[p] ?? p;
};

export function byFamily(coefs: Map<string, number>, values: Record<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [v, c] of coefs) {
    const f = family(v);
    out.set(f, (out.get(f) ?? 0) + c * (values[v] ?? 0));
  }
  return out;
}

if (import.meta.url.endsWith(process.argv[1]?.replace(/\\/g, "/").split("/").pop() ?? "")) {
  const { highs } = await highsWithLog();
  for (const name of CASES) {
    const c = makeCase(name);
    const coefs = objCoefs(c.model.lp);
    const vals = (r: { Columns: Record<string, { Primal?: number }> }) => Object.fromEntries(Object.entries(r.Columns).map(([k, x]) => [k, x.Primal ?? 0]));
    const lp = highs.solve(c.model.relaxed(), highsOptions({}));
    const mip = highs.solve(c.model.lp, highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: 60 }));
    const a = byFamily(coefs, vals(lp));
    const b = byFamily(coefs, vals(mip));
    console.log(`\n## ${name}: LP ${lp.ObjectiveValue.toFixed(1)}, MIP ${mip.ObjectiveValue.toFixed(1)} (${mip.Status})`);
    console.log("family".padEnd(30), "LP".padStart(12), "MIP".padStart(12), "MIP - LP".padStart(10));
    for (const f of [...new Set([...a.keys(), ...b.keys()])]) console.log(f.padEnd(30), (a.get(f) ?? 0).toFixed(1).padStart(12), (b.get(f) ?? 0).toFixed(1).padStart(12), ((b.get(f) ?? 0) - (a.get(f) ?? 0)).toFixed(1).padStart(10));
    // how fractional the LP is: switches strictly between 0 and 1, x not whole
    const lv = vals(lp);
    const ys = Object.keys(lv).filter((k) => k.startsWith("y_"));
    const xs = Object.keys(lv).filter((k) => /^x_\d+_\d+$/.test(k));
    const fr = (v: number) => Math.abs(v - Math.round(v)) > 1e-6;
    console.log(`LP: ${ys.filter((k) => fr(lv[k])).length} of ${ys.length} switches fractional, ${ys.filter((k) => lv[k] > 1 - 1e-6).length} at 1; ${xs.filter((k) => fr(lv[k])).length} of ${xs.length} x fractional`);
    const mv = vals(mip);
    console.log(`MIP: ${ys.filter((k) => mv[k] > 0.5).length} switches on; LP's switches > 0: ${ys.filter((k) => lv[k] > 1e-6).length}`);
  }
}
