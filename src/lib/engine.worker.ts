/**
 * The whole re-plan off the main thread (planning/replan-perf.md §6 B):
 * compile, model, HiGHS, layout and explanations. In: {id, req, prof, backend}
 * or {warm, backend}. Out: {id, sched, ms, prof} or {id, error}. One job at a
 * time: the client (engine-client.ts) never sends a second before the first answers.
 *
 * With `instant` (the default in the app), a plan comes in two messages: the heuristic's at once
 * ({id, sched, stage: "first"}), then the solver's verdict ({id, stage: "final", sched} when its plan
 * wins, {id, stage: "final", keep: true} when the first stays). `start` is the plan on screen, where
 * the heuristic starts from. Without it, one message, as before ({id, sched, stage: "final"}).
 *
 * {id, free} asks what can be taken off (free-check.ts) and answers {id, free}: free-client.ts, in a worker of its own.
 *
 * `backend` picks the solver for that plan: HiGHS as WASM, here, or the desktop
 * app's native HiGHS, through the page (solver-native.ts), with WASM as its fallback.
 */
import { freeCheck } from "@/core/free-check";
import { profEnable, profTake } from "@/core/prof";
import { cachedSolver, hashText, type ReplanRequest } from "@/core/replan";
import { PlanMemo, schedule, scheduleStaged, type StartPlan } from "@/core/schedule";
import { runHighs, type LPSolver } from "@/core/solver";
import type { FreeAsk } from "@/logic/host";
import { nativeRelay, withFallback, type NativeAnswer, type SolverBackend } from "./solver-native";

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

type In = { warm: true; backend?: SolverBackend } | { id: number; free: FreeAsk } | { id: number; req: ReplanRequest; prof?: boolean; backend?: SolverBackend; instant?: boolean; start?: StartPlan } | NativeAnswer;
// the worker's global scope (the project's types are the DOM's)
const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<In>) => void) | null };

const relay = nativeRelay((m) => ctx.postMessage(m));
const solvers: Record<SolverBackend, ReturnType<typeof cachedSolver>> = {
  wasm: cachedSolver(highs),
  native: cachedSolver(withFallback(relay.solver("highs"), highs, (e) => console.warn(`shed: the native solver failed, planning with WASM from now on (${e.message})`))),
  shed: cachedSolver(withFallback(relay.solver("shed"), highs, (e) => console.warn(`shed: shed's own solver failed, planning with WASM from now on (${e.message})`))),
};

// the staged solve's decisions, by model: a rename, or a model seen again, is answered at once
const memo = new PlanMemo(16);

ctx.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  if ("nativeResult" in m) return relay.receive(m.nativeResult);
  if ("warm" in m) {
    // the native solvers need no warming; WASM loads when it is first needed
    if (m.backend !== "native" && m.backend !== "shed") void getHighs().catch(() => (instance = factory = null));
    return;
  }
  if ("free" in m) {
    const { req, plan, today, asks } = m.free;
    try {
      ctx.postMessage({ id: m.id, free: await freeCheck(req.inputs, solvers.wasm, req.log, plan, today, asks, { now: req.now, ...(req.coarse && { coarse: req.coarse }) }) });
    } catch (err) {
      ctx.postMessage({ id: m.id, error: String((err as Error)?.message ?? err) });
    }
    return;
  }
  const solver = solvers[m.backend ?? "wasm"];
  profEnable(!!m.prof);
  try {
    const t0 = performance.now();
    const opts = { now: m.req.now, solve: m.req.solve, ...(m.req.coarse && { coarse: m.req.coarse }) };
    const take = (extra: Record<string, number>) => {
      if (!m.prof) return undefined;
      const prof = Object.fromEntries([...profTake()].map(([k, v]) => [k, v.ms]));
      return Object.assign(prof, extra, { "lp cache hits": solver.hits, "lp cache misses": solver.misses });
    };
    if (!m.instant) {
      const sched = await schedule(m.req.inputs, solver, m.req.log, opts);
      ctx.postMessage({ id: m.id, sched, stage: "final", prof: take({ "worker total": performance.now() - t0 }) });
      return;
    }
    const staged = await scheduleStaged(m.req.inputs, solver, m.req.log, { ...opts, start: m.start, memo, key: hashText });
    ctx.postMessage({ id: m.id, sched: staged.first, stage: staged.instant ? "first" : "final", prof: take({ "worker to first plan": performance.now() - t0 }) });
    if (!staged.instant) return;
    const r = await staged.refine();
    ctx.postMessage({ id: m.id, stage: "final", ...(r.sched ? { sched: r.sched } : { keep: true, ...(r.stopped && { stopped: true }) }), detail: r.detail, prof: take({ "worker total": performance.now() - t0 }) });
  } catch (err) {
    ctx.postMessage({ id: m.id, error: String((err as Error)?.message ?? err) });
  }
};
