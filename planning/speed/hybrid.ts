// The MIP started from the heuristic's plan: does a good incumbent shorten the solve, and what does the
// tightened model add? Interleaved runs, median.
//   CASES=long,jan24,mar31c RUNS=3 npx jiti planning/speed/hybrid.ts
import { performance } from "node:perf_hooks";
import { CASES, makeCase, med } from "./cases";
import { split, join, integers, reform } from "./lp";
import { heuristic } from "./heur";
import { highsOptions } from "../../src/core/solver";

const runs = Number(process.env.RUNS ?? 3);
type Model = {
  options: { set(o: Record<string, unknown>): unknown };
  getDimensions(): { numCols: number };
  getColName(i: number): string;
  setSolution(s: { colValue: ArrayLike<number> }): unknown;
  run(): unknown;
  getModelStatus(): number;
  getObjectiveValue(): number;
  dispose(): void;
};
type Highs = { solve(lp: string, o: object): { Status: string; ObjectiveValue: number; Columns: Record<string, { Primal?: number }> }; createModel(s: { format: "lp"; data: string }): Model };
const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();

function fixLP(lp: string, values: Record<string, number>, cols: string[]): string {
  const s = split(lp);
  s.bounds.push(...cols.map((v) => ` ${v} = ${values[v] ?? 0}`));
  s.general = [];
  s.binary = [];
  return join(s);
}
function solveFrom(lp: string, opts: Record<string, unknown>, start: Record<string, number> | null) {
  const t = performance.now();
  const m = highs.createModel({ format: "lp", data: lp });
  try {
    m.options.set(opts);
    if (start) {
      const n = m.getDimensions().numCols;
      const colValue = new Float64Array(n);
      for (let i = 0; i < n; i++) colValue[i] = start[m.getColName(i)] ?? 0;
      m.setSolution({ colValue });
    }
    m.run();
    return { ms: performance.now() - t, status: m.getModelStatus(), obj: m.getObjectiveValue() };
  } finally {
    m.dispose();
  }
}

for (const name of CASES) {
  const c = makeCase(name);
  const lp = c.model.lp;
  const tight = reform(c.plan, c.model, { tightM: true });
  const ints = integers(split(lp));
  const h = heuristic(lp);
  const xs = Object.keys(h.values).filter((k) => k.startsWith("x_"));
  const full = highs.solve(fixLP(lp, h.values, [...new Set([...ints, ...xs])]), highsOptions({}));
  const start = Object.fromEntries(Object.entries(full.Columns).map(([k, v]) => [k, v.Primal ?? 0]));
  const opts = { ...highsOptions({ mipAbsGap: c.model.absGap, timeLimitSec: 60 }) };
  const variants: [string, string, Record<string, number> | null][] = [
    ["cold", lp, null],
    ["from heuristic", lp, start],
    ["tight, cold", tight, null],
    ["tight, from heuristic", tight, start],
  ];
  const res = new Map<string, { ms: number[]; obj: number; status: number }>();
  for (let i = 0; i < runs; i++)
    for (const [label, text, st] of variants) {
      const r = solveFrom(text, opts, st);
      const prev = res.get(label);
      res.set(label, { ms: [...(prev?.ms ?? []), r.ms], obj: r.obj, status: r.status });
    }
  console.log(`\n## ${name}: heuristic ${h.ms.toFixed(0)} ms, objective ${full.ObjectiveValue.toFixed(1)}`);
  for (const [label] of variants) {
    const r = res.get(label)!;
    console.log(`${label.padEnd(24)} ${med(r.ms).toFixed(0).padStart(6)} ms [${r.ms.map((x) => x.toFixed(0)).join(" ")}]  status ${r.status}  obj ${r.obj.toFixed(1)}`);
  }
}
