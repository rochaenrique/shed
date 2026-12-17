/**
 * Opening a plan file today, step by step (desktop: the file is read in Rust, sent to the page
 * as a string and imported in full, every version checked).
 *   npx jiti planning/native/load-bench.ts <file.shed.json>
 */
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { importPlanJSON } from "../../src/core/plan-file";
import { profEnable, profTake } from "../../src/core/prof";
import { PlanInputSchema } from "../../src/core/schema";

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function time(label: string, fn: () => unknown, reps = 7) {
  fn();
  const xs: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    fn();
    xs.push(performance.now() - t);
  }
  console.log(label.padEnd(52), median(xs).toFixed(1).padStart(7), "ms");
}

const path = process.argv[2];
const text = readFileSync(path, "utf8");
console.log(`${path}: ${(text.length / 1e6).toFixed(2)} MB`);
time("read the file (utf8)", () => readFileSync(path, "utf8"));
time("JSON.parse", () => JSON.parse(text));
time("import, every version checked (the desktop's open)", () => importPlanJSON(text));
time("import, trusted (only the current version checked)", () => importPlanJSON(text, { trusted: true }));
profEnable(true);
importPlanJSON(text);
for (const [k, v] of profTake()) console.log("   ", k.padEnd(48), v.ms.toFixed(1).padStart(7), "ms");
const f = importPlanJSON(text, { trusted: true });
const head = f.tree.nodes[f.tree.head].inputs;
const headJson = JSON.stringify(head);
time(`only the current version: JSON.parse (${(headJson.length / 1024).toFixed(0)} KB)`, () => JSON.parse(headJson));
time("only the current version: parse + schema check", () => PlanInputSchema.parse(JSON.parse(headJson)));
