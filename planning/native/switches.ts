/**
 * How the 8-week model's on/off switches are used: their cost, the rows they're in, and their
 * values in the fractional solve and in the plan. npx jiti planning/native/switches.ts [lp]
 */
import { readFileSync } from "node:fs";
import { runHighs } from "../../src/core/solver";

type Highs = Parameters<typeof runHighs>[0];
const file = process.argv[2] ?? new URL("./lps/long-0.lp", import.meta.url).pathname.slice(1);
const lp = readFileSync(file, "utf8");

// objective coefficients
const objText = lp.slice(lp.indexOf("Minimize"), lp.indexOf("Subject To"));
const cost = new Map<string, number>();
for (const m of objText.matchAll(/([+-])\s*([\d.e+-]+)?\s*([a-z]+_[\w]+)/g)) cost.set(m[3], (m[1] === "-" ? -1 : 1) * (m[2] ? Number(m[2]) : 1));
// rows each y is in, by row kind
const rowsText = lp.slice(lp.indexOf("Subject To"), lp.indexOf("Bounds"));
const inRows = new Map<string, string[]>();
const msCoef = new Map<string, number>();
for (const line of rowsText.split("\n")) {
  const m = line.match(/^\s*(\w+?)_[\w]*:\s*(.*)$/);
  if (!m) continue;
  for (const v of m[2].matchAll(/(?:([\d.]+)\s+)?(y_\d+_\d+)/g)) {
    (inRows.get(v[2]) ?? inRows.set(v[2], []).get(v[2])!).push(m[1]);
    if (m[1] === "ms") msCoef.set(v[2], Number(v[1] ?? 1));
  }
}
const ys = [...inRows.keys()];
const kinds = new Map<string, number>();
for (const y of ys) {
  const k = [...new Set(inRows.get(y))].sort().join("+") + ((cost.get(y) ?? 0) !== 0 ? " +cost" : "") + ((msCoef.get(y) ?? 0) > 1 ? " +min>15m" : "");
  kinds.set(k, (kinds.get(k) ?? 0) + 1);
}
console.log(`${ys.length} session switches (y). Rows they're in, cost, minimum:`);
for (const [k, n] of [...kinds].sort((a, b) => b[1] - a[1])) console.log("  ", String(n).padStart(5), k);
const costs = new Map<number, number>();
for (const y of ys) costs.set(cost.get(y) ?? 0, (costs.get(cost.get(y) ?? 0) ?? 0) + 1);
console.log("cost per switch:", [...costs].sort((a, b) => a[0] - b[0]).map(([c, n]) => `${c}: ${n}`).join(", "));

async function main() {
  const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();
  const relaxed = lp.slice(0, lp.indexOf("\nGeneral")) + "\nEnd\n";
  const r = runHighs(highs, relaxed, {});
  const full = runHighs(highs, lp, {});
  const frac = (v: number) => Math.abs(v - Math.round(v)) > 1e-6;
  const ints = ys.filter((y) => !frac(r.values[y] ?? 0));
  const at1 = ys.filter((y) => Math.round(full.values[y] ?? 0) === 1);
  const agree = ints.filter((y) => Math.round(r.values[y] ?? 0) === Math.round(full.values[y] ?? 0));
  console.log(`fractional solve: ${ints.length} of ${ys.length} switches already 0 or 1 (${ints.filter((y) => Math.round(r.values[y]) === 1).length} at 1); ${agree.length} of those agree with the plan`);
  console.log(`plan: ${at1.length} switches on (sittings), ${ys.length - at1.length} off`);
  const xs = Object.keys(full.values).filter((k) => k.startsWith("x_"));
  const xFrac = xs.filter((k) => frac(r.values[k] ?? 0));
  console.log(`time amounts: ${xFrac.length} of ${xs.length} fractional in the fractional solve`);
  const dn = Object.keys(full.values).filter((k) => k.startsWith("dn_") || k.startsWith("done"));
  console.log(`"done" switches: ${dn.length}; fractional in the relaxed solve: ${dn.filter((k) => frac(r.values[k] ?? 0)).length}`);
  console.log("objective: plan", full.objective, " fractional", r.objective);
}
void main();
