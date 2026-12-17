/** SHB1 in the page's JS engine against JSON.parse. npx jiti planning/native/shb-bench.ts <file.shed.json> <file.shb> */
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { PlanInputSchema } from "../../src/core/schema";
import { Shb } from "./shb";

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function time<T>(label: string, fn: () => T, reps = 15): T {
  let out = fn();
  const xs: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    out = fn();
    xs.push(performance.now() - t);
  }
  console.log(label.padEnd(56), median(xs).toFixed(2).padStart(8), "ms");
  return out;
}
const [json, shb] = process.argv.slice(2);
const text = readFileSync(json, "utf8");
const bytes = new Uint8Array(readFileSync(shb));
time("JSON: JSON.parse, all of it (V8, native code)", () => JSON.parse(text));
time("SHB1 in JS: open + current version", () => new Shb(bytes).headInputs());
time("SHB1 in JS: open + current version + tree + log", () => { const f = new Shb(bytes); return [f.headInputs(), f.treeMeta(), f.log()]; });
time("SHB1 in JS: decode everything", () => { const f = new Shb(bytes); const a = []; for (let i = 0; i < f.nodes; i++) a.push(f.node(i)); return [a, f.treeMeta(), f.log()]; });
const head = new Shb(bytes).headInputs();
const headText = JSON.stringify(head);
time("JSON of the current version alone: JSON.parse", () => JSON.parse(headText));
time("current version: schema check", () => PlanInputSchema.parse(head));
