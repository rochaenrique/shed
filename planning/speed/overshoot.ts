// Which tasks the MIP gives more than their estimate, or leaves short, and why (ids and numbers only).
//   CASES=jan24 npx jiti planning/speed/overshoot.ts
import { CASES, makeCase, highsWithLog } from "./cases";
import { remaining } from "./lp";
import { fixedKey } from "../../src/core/compile";
import { Q } from "../../src/core/model";
import { highsOptions } from "../../src/core/solver";

const { highs } = await highsWithLog();
for (const name of CASES) {
  const c = makeCase(name);
  const r = highs.solve(c.model.lp, highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: 60 }));
  const v = (k: string) => r.Columns[k]?.Primal ?? 0;
  const rem = remaining(c.plan);
  console.log(`## ${name}`);
  for (const b of c.plan.buckets) {
    const o = v(`o_${b.index}`), s = v(`s_${b.index}`);
    if (o < 0.5 && s < 0.5) continue;
    const xs = b.days.filter((d) => v(`x_${b.index}_${d}`) > 0.5 || c.plan.fixed.has(fixedKey(b.index, d))).map((d) => `${d}:${v(`x_${b.index}_${d}`)}${c.plan.fixed.has(fixedKey(b.index, d)) ? "f" : ""}${c.plan.floor.has(fixedKey(b.index, d)) ? "fl" + c.plan.floor.get(fixedKey(b.index, d))! * Q : ""}`);
    console.log(`b${b.index} o ${o} s ${s}: demand ${b.demand * Q} min ${b.minDemand * Q} max ${b.maxDemand * Q} past ${(b.past?.hours ?? 0) * Q} rem(max) ${rem[b.index]} minSession ${b.minSession * Q} days ${b.days[0]}..${b.days.at(-1)} (${b.days.length}) preds ${b.preds.length} x ${xs.join(" ")}`);
  }
}
