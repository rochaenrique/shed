/** What it costs to hand the model to HiGHS (WASM) and get the answer back, apart from solving. */
import { readFileSync } from "node:fs";
import longRun from "../../src/core/fixtures/long-run.json";
import { compile } from "../../src/core/compile";
import { buildModel } from "../../src/core/model";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function time(label: string, fn: () => unknown, reps = 9) {
  fn();
  const xs: number[] = [];
  for (let i = 0; i < reps; i++) { const t = performance.now(); fn(); xs.push(performance.now() - t); }
  console.log(label.padEnd(60), median(xs).toFixed(1).padStart(7), "ms");
}
async function main() {
  const highs = await ((await import("highs")).default as unknown as () => Promise<{ solve(lp: string, o: object): { Columns: Record<string, { Primal: number }> } }>)();
  const lp = readFileSync("planning/native/lps/long-0.lp", "utf8");
  const relaxed = lp.slice(0, lp.indexOf("\nGeneral")) + "\nEnd\n";
  const tiny = "Minimize\n obj: x\nSubject To\n c: x >= 1\nEnd\n";
  time("WASM: a 1-variable LP (fixed cost of a call)", () => highs.solve(tiny, { output_flag: false }));
  time("WASM: read the 8-week LP only (time limit 0)", () => highs.solve(lp, { output_flag: false, time_limit: 0, presolve: "off" }));
  time("WASM: 8-week, all fractional (read + LP solve + answer)", () => highs.solve(relaxed, { output_flag: false }));
  const res = highs.solve(relaxed, { output_flag: false });
  time("answer: Columns object → values map (8070 columns)", () => { const v: Record<string, number> = {}; for (const [k, c] of Object.entries(res.Columns)) v[k] = c.Primal ?? 0; return v; });
  const p = PlanInputSchema.parse(structuredClone(longRun)) as PlanInput;
  const now = { date: "2026-12-11", minute: 900 };
  // the model as LP text: compile + build (what JS does before every solve)
  try {
    const c = (compile as unknown as (p: PlanInput, o?: object) => unknown)(p, { now });
    time("JS: build the LP text from the compiled plan", () => (buildModel as unknown as (c: unknown) => unknown)(c));
  } catch (e) { console.log("(build timing skipped:", (e as Error).message, ")"); }
}
void main();
