/**
 * Relax-and-fix with guards, in the app's solver (WASM HiGHS), against today's solve and a
 * best-known plan (gap 1, 60 s). npx jiti planning/native/rnf.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { runHighs, type LPResult } from "../../src/core/solver";

type Highs = Parameters<typeof runHighs>[0];
const dir = "planning/native/lps";
// today's day index per plan (cells are x_<item>_<day index from the plan's start>)
const today: Record<string, number> = { long: 11, real: 0 };

const unpaid = (v: Record<string, number>, p: string) => Object.entries(v).filter(([k]) => k.startsWith(p)).reduce((a, [, x]) => a + x, 0) / 4;
const sittings = (v: Record<string, number>) => new Set(Object.keys(v).filter((k) => k.startsWith("y_") && v[k] > 0.5));
const relaxed = (lp: string) => lp.slice(0, lp.indexOf("\nGeneral")) + "\nEnd\n";
const lock = (lp: string, ys: string[]) => lp.replace("\nGeneral", `\n${ys.map((y) => ` ${y} = 0`).join("\n")}\nGeneral`);

async function main() {
  const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();
  const solve = (lp: string, o: object) => {
    const t = performance.now();
    const r = runHighs(highs, lp, o);
    return { ...r, ms: performance.now() - t };
  };
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".lp"))) {
    const lp = readFileSync(`${dir}/${f}`, "utf8");
    const opts = JSON.parse(readFileSync(`${dir}/${f.replace(".lp", ".json")}`, "utf8")).options;
    const t0 = today[f.startsWith("long") ? "long" : "real"];
    const ref = solve(lp, { ...opts, mipAbsGap: 1, timeLimitSec: 60 });
    const runs: [string, LPResult & { ms: number }][] = [];
    // today's solve, median of 3
    const base = [0, 1, 2].map(() => solve(lp, opts)).sort((a, b) => a.ms - b.ms)[1];
    runs.push(["today", base]);
    const rel = solve(relaxed(lp), opts);
    const zeros = Object.keys(rel.values).filter((k) => k.startsWith("y_") && Math.abs(rel.values[k]) < 1e-9);
    const day = (y: string) => Number(y.split("_")[2]);
    const item = (y: string) => y.split("_")[1];
    // items short in the fractional plan keep all their switches
    const shortItems = new Set(Object.keys(rel.values).filter((k) => /^(s|k|r)_/.test(k) && rel.values[k] > 1e-6).map((k) => k.split("_")[1]));
    const variants: [string, string[]][] = [
      ["lock all zeros", zeros],
      ["lock zeros 7+ days out", zeros.filter((y) => day(y) >= t0 + 7)],
      ["lock zeros 14+ days out", zeros.filter((y) => day(y) >= t0 + 14)],
      ["lock zeros of items not short", zeros.filter((y) => !shortItems.has(item(y)))],
    ];
    for (const [name, ys] of variants) {
      const r = solve(lock(lp, ys), opts);
      runs.push([`${name} (${ys.length})`, { ...r, ms: r.ms + rel.ms }]);
      // fallback: if it leaves more work unpaid than the fractional plan, solve in full too
      if (name === "lock all zeros") {
        const worse = unpaid(r.values, "s_") + unpaid(r.values, "k_") + unpaid(r.values, "r_") > unpaid(rel.values, "s_") + unpaid(rel.values, "k_") + unpaid(rel.values, "r_") + 0.2;
        const full = worse ? solve(lp, opts) : null;
        runs.push([`lock all zeros, full solve if more unpaid${worse ? " (fell back)" : ""}`, full ? { ...full, ms: full.ms + r.ms + rel.ms } : { ...r, ms: r.ms + rel.ms }]);
      }
    }
    const refS = sittings(ref.values);
    console.log(`\n== ${f}: best known ${ref.objective.toFixed(1)} (${ref.status}, ${(ref.ms / 1000).toFixed(1)} s); fractional ${rel.ms.toFixed(0)} ms`);
    console.log("   " + "variant".padEnd(52) + "time".padStart(8) + "  vs best".padStart(10) + "  short h".padStart(9) + "  shrunk h".padStart(10) + "  sittings ≠ best");
    for (const [name, r] of runs) {
      const s = sittings(r.values);
      const diff = [...s].filter((y) => !refS.has(y)).length + [...refS].filter((y) => !s.has(y)).length;
      console.log("   " + name.padEnd(52) + `${r.ms.toFixed(0)} ms`.padStart(8) + (r.objective - ref.objective).toFixed(1).padStart(10) + unpaid(r.values, "s_").toFixed(2).padStart(9) + unpaid(r.values, "k_").toFixed(2).padStart(10) + `  ${diff} of ${refS.size}`);
    }
    console.log("   " + "best known".padEnd(52) + "".padStart(8) + "0.0".padStart(10) + unpaid(ref.values, "s_").toFixed(2).padStart(9) + unpaid(ref.values, "k_").toFixed(2).padStart(10));
  }
}
void main();
