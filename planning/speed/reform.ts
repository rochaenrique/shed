// Reformulations of the same model, solved with the app's options and priced in the original model.
//   CASES=long,jan24,mar31c VARIANTS=base,tight,int,tight+int RUNS=1 LIMIT=60 npx jiti planning/speed/reform.ts
// Prints per case and variant: the LP bound, MIP time, status, HiGHS's own objective and the solution's
// objective in the original model (its integers fixed, the rest re-solved as an LP).
import { performance } from "node:perf_hooks";
import { CASES, makeCase, highsWithLog, med } from "./cases";
import { fixedLP, reform, type Reform } from "./lp";
import { highsOptions } from "../../src/core/solver";

const VARIANTS: Record<string, Reform> = {
  base: {},
  tight: { tightM: true },
  int: { intTargets: true },
  "tight+int": { tightM: true, intTargets: true },
  contx: { contX: true },
  "tight+int+contx": { tightM: true, intTargets: true, contX: true },
};
const variants = (process.env.VARIANTS ?? "base,tight,int,tight+int").split(",");
const runs = Number(process.env.RUNS ?? 1);
const limit = Number(process.env.LIMIT ?? 60);
const extra = process.env.OPTS ? (JSON.parse(process.env.OPTS) as Record<string, unknown>) : {};
const { highs, take } = await highsWithLog();

for (const name of CASES) {
  const c = makeCase(name);
  const lps = Object.fromEntries(variants.map((v) => [v, reform(c.plan, c.model, VARIANTS[v])]));
  const opts = { ...highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: limit }), ...extra };
  const res: Record<string, { ms: number[]; status: string; own: number; orig: number; lp: number; nodes: string; iters: string }> = {};
  for (let i = 0; i < runs; i++)
    for (const v of variants) {
      const lp = lps[v];
      const relaxed = lp.replace(/\nGeneral\n[\s\S]*?(?=\nBinary|\nEnd)/, "").replace(/\nBinary\n[\s\S]*?(?=\nEnd)/, "");
      const rl = highs.solve(relaxed, highsOptions({}));
      take();
      const t = performance.now();
      const r = highs.solve(lp, { ...opts, output_flag: true });
      const ms = performance.now() - t;
      const log = take();
      const vals: Record<string, number> = {};
      for (const [k, col] of Object.entries(r.Columns ?? {})) vals[k] = col.Primal ?? 0;
      const ev = r.Status === "Optimal" || r.Status === "Time limit reached" ? highs.solve(fixedLP(c.model.lp, vals), highsOptions({})) : null;
      const nodes = log.find((l) => /^\s*Nodes\s/.test(l))?.trim().split(/\s+/)[1] ?? "?";
      const iters = log.find((l) => /^\s*LP iterations\s/.test(l))?.trim().split(/\s+/)[2] ?? "?";
      const prev = res[v];
      res[v] = { ms: [...(prev?.ms ?? []), ms], status: r.Status, own: r.ObjectiveValue, orig: ev?.Status === "Optimal" ? ev.ObjectiveValue : NaN, lp: rl.ObjectiveValue, nodes, iters };
    }
  console.log(`\n## ${name}: ${c.model.binaries} binaries, absGap ${c.model.absGap}`);
  const ref = res[variants[0]].orig;
  for (const v of variants) {
    const r = res[v];
    console.log(
      `${v.padEnd(18)} ${med(r.ms).toFixed(0).padStart(6)} ms [${r.ms.map((x) => x.toFixed(0)).join(" ")}] ${r.status.padEnd(18)} LP ${r.lp.toFixed(1)}  own ${r.own.toFixed(1)}  original ${r.orig.toFixed(1)} (${(r.orig - ref >= 0 ? "+" : "") + (r.orig - ref).toFixed(1)})  nodes ${r.nodes} iters ${r.iters}`,
    );
  }
}
