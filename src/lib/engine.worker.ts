/**
 * The whole re-plan off the main thread (planning/replan-perf.md §6 B):
 * compile, model, HiGHS, layout and explanations. In: {id, req, prof} or
 * {warm}. Out: {id, sched, ms, prof} or {id, error}. One job at a time: the
 * client (engine-client.ts) never sends a second before the first answers.
 */
import { profEnable, profTake } from "@/core/prof";
import { cachedSolver, type ReplanRequest } from "@/core/replan";
import { schedule } from "@/core/schedule";
import { runHighs, type LPSolver } from "@/core/solver";

type Highs = Parameters<typeof runHighs>[0];
type Factory = (o: { locateFile: (f: string) => string }) => Promise<Highs>;

let factory: Promise<Factory> | null = null;
let instance: Promise<Highs> | null = null;

// highs.js is a plain script defining a global `Module` factory; run it here as a function
// (a bundled worker can't importScripts it), and load the WASM from public/highs
function getHighs(): Promise<Highs> {
  factory ??= fetch("/highs/highs.js")
    .then((r) => {
      if (!r.ok) throw new Error(`can't load the solver (${r.status})`);
      return r.text();
    })
    .then((src) => new Function(`${src}\n;return Module;`)() as Factory);
  instance ??= factory.then((f) => f({ locateFile: (f) => "/highs/" + f }));
  return instance;
}

const highs: LPSolver = {
  name: "highs-wasm",
  async solve(lp, options) {
    try {
      return runHighs(await getHighs(), lp, options);
    } catch (e) {
      // a failed HiGHS instance can be left in a bad state; start a fresh one next time
      instance = null;
      throw e;
    }
  },
};
const solver = cachedSolver(highs);

type In = { warm: true } | { id: number; req: ReplanRequest; prof?: boolean };
// the worker's global scope (the project's types are the DOM's)
const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<In>) => void) | null };

ctx.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  if ("warm" in m) {
    void getHighs().catch(() => (instance = factory = null));
    return;
  }
  profEnable(!!m.prof);
  try {
    const t0 = performance.now();
    const sched = await schedule(m.req.inputs, solver, m.req.log, { now: m.req.now, solve: m.req.solve });
    const prof = m.prof ? Object.fromEntries([...profTake()].map(([k, v]) => [k, v.ms])) : undefined;
    if (prof) Object.assign(prof, { "worker total": performance.now() - t0, "lp cache hits": solver.hits, "lp cache misses": solver.misses });
    ctx.postMessage({ id: m.id, sched, prof });
  } catch (err) {
    ctx.postMessage({ id: m.id, error: String((err as Error)?.message ?? err) });
  }
};
