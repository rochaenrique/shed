/** Relax-and-fix: solve with fractions, lock the switches that came out 0, write the smaller MIP. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { runHighs } from "../../src/core/solver";
type Highs = Parameters<typeof runHighs>[0];
const dir = "planning/native/lps", out = "planning/native/fixed";
mkdirSync(out, { recursive: true });
async function main() {
  const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".lp") && (f.startsWith("long") || f.startsWith("real")))) {
    const lp = readFileSync(`${dir}/${f}`, "utf8");
    const t = performance.now();
    const r = runHighs(highs, lp.slice(0, lp.indexOf("\nGeneral")) + "\nEnd\n", {});
    const ms = performance.now() - t;
    const zero = Object.keys(r.values).filter((k) => /^y_/.test(k) && Math.abs(r.values[k]) < 1e-9);
    // drop each locked y from Bounds (it has 0 <= y <= 1 there) by adding a fixing bound at the end
    const fixed = lp.replace("\nGeneral", `\n${zero.map((y) => ` ${y} = 0`).join("\n")}\nGeneral`);
    const name = f.replace(".lp", "");
    writeFileSync(`${out}/${name}.lp`, fixed);
    const meta = JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8"));
    delete meta.startFrom;
    meta.relaxMs = ms;
    writeFileSync(`${out}/${name}.json`, JSON.stringify(meta));
    console.log(name, `fractional solve ${ms.toFixed(0)} ms (wasm), ${zero.length} switches locked at 0`);
  }
}
void main();
