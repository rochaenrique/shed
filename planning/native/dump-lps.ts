/**
 * Writes every LP one re-plan sends to HiGHS (planning/native/lps/<name>-<i>.lp + .json with
 * the options and the WASM solve time), for the native solver bench to solve the same models.
 *   npx jiti planning/native/dump-lps.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import longRun from "../../src/core/fixtures/long-run.json";
import realRun from "../../src/core/fixtures/real-run.json";
import { planNow } from "../../src/core/replan";
import { schedule } from "../../src/core/schedule";
import { PlanInputSchema, type PlanInput } from "../../src/core/schema";
import { runHighs, type LPSolver } from "../../src/core/solver";

type Highs = Parameters<typeof runHighs>[0];
const dir = new URL("./lps/", import.meta.url);
mkdirSync(dir, { recursive: true });

async function main() {
  const highs = await ((await import("highs")).default as unknown as () => Promise<Highs>)();
  const cases: [string, PlanInput, Parameters<typeof schedule>[3]][] = [
    ["long", PlanInputSchema.parse(structuredClone(longRun)) as PlanInput, { now: { date: "2026-12-11", minute: 15 * 60 } }],
  ];
  // edits a person makes, each solved after the plain plan: a warm start would begin from its plan
  const base = longRun as unknown as PlanInput;
  const leaf = base.work.find((w) => w.demand?.kind === "fixed" && w.demand.hours >= 2 && !base.work.some((c) => c.parent === w.id))!;
  const edits: [string, (p: PlanInput) => PlanInput][] = [
    ["more", (p) => ({ ...p, work: p.work.map((w) => (w.id === leaf.id ? { ...w, demand: { kind: "fixed", hours: (w.demand as { hours: number }).hours + 2 } } : w)) })],
    ["dayoff", (p) => ({ ...p, capacity: { ...p.capacity, exceptions: [...(p.capacity.exceptions ?? []), { id: "xoff", from: "2026-12-16", to: "2026-12-16", op: "set", value: 0, label: "" }] } }) as PlanInput],
    ["newtask", (p) => ({ ...p, work: [...p.work, { id: "wnew", name: "New", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: "2026-12-20" }] }) as PlanInput],
  ];
  for (const [n, f] of edits) cases.push([`long~${n}`, PlanInputSchema.parse(f(structuredClone(base))) as PlanInput, cases[0][2]]);
  const real = PlanInputSchema.parse(structuredClone(realRun)) as PlanInput;
  cases.push(["real", real, { now: planNow(real.horizon.start, 9 * 60) }]);
  for (const [name, input, opts] of cases) {
    let i = 0;
    const rec: LPSolver = {
      name: "rec",
      async solve(lp, options) {
        runHighs(highs, lp, options); // warm-up, so the time below is a warm solver's
        const xs: number[] = [];
        let r = runHighs(highs, lp, options);
        for (let k = 0; k < 5; k++) {
          const t = performance.now();
          r = runHighs(highs, lp, options);
          xs.push(performance.now() - t);
        }
        const ms = xs.sort((a, b) => a - b)[2]; // median of 5
        const file = `${name}-${i++}`;
        writeFileSync(new URL(`${file}.lp`, dir), lp);
        writeFileSync(new URL(`${file}.json`, dir), JSON.stringify({ ...(name.includes("~") && { startFrom: "long-0" }), options: options ?? {}, wasmMs: ms, status: r.status, objective: r.objective, columns: Object.keys(r.values).length }, null, 1));
        console.log(file, `${(lp.length / 1024).toFixed(0)} KB`, r.status, r.objective, `${ms.toFixed(0)} ms (wasm)`);
        return r;
      },
    };
    await schedule(input, rec, [], opts);
  }
}
void main();
