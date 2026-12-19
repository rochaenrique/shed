import { profOn } from "@/core/prof";
import { LRU, requestKey, type ReplanRequest } from "@/core/replan";
import type { RefineDetail, Schedule, StartPlan } from "@/core/schedule";
import type { LPResult } from "@/core/solver";
import { readSettings } from "./desktop-status";
import type { NativeAsk, NativeEngine, SolverBackend } from "./solver-native";

/**
 * The re-plan engine as the app sees it (planning/replan-perf.md §6 A–B).
 *
 *  - `cached(req)`: the plan for a request seen before (undo, redo, no change), on the spot.
 *  - `run(req)`: plans it in a worker (engine.worker.ts). Only the newest request
 *    matters: an older one still waiting is rejected with "cancelled".
 *
 * One job per worker at a time. A newer request waits for a short job to finish (its
 * result is cached, and the worker keeps its warm solver and its model cache); a job
 * running longer than `killAfterMs` is stopped and a spare worker, already warm, takes over.
 *
 * Each plan is solved by the backend `backend()` names when it starts (solver-native.ts). For
 * the native one the worker asks here, and this asks the app (`native`); a stopped worker's
 * native solves are cancelled with it.
 *
 * Instant plans (`run(req, { instant: true, start, onFirst })`, planning/speed/README.md §6): the worker
 * answers first with the heuristic's plan (`onFirst`), then keeps solving; the promise settles with the
 * final plan (the solver's when it wins, else the first). A newer request while it refines stops it at
 * once: the warm spare takes over, so the refinement never holds up the next edit's first plan.
 */
export interface RunOptions {
  /** plan now with the heuristic, refine with the solver behind it */
  instant?: boolean;
  /** the plan on screen, where the heuristic starts */
  start?: StartPlan;
  /** the instant plan, as soon as it's there (not called when the final one comes first) */
  onFirst?: (s: Schedule) => void;
  /** how the refinement went (measuring) */
  onRefined?: (d: RefineDetail) => void;
}

export interface Engine {
  cached(req: ReplanRequest): Schedule | undefined;
  run(req: ReplanRequest, o?: RunOptions): Promise<Schedule>;
  dispose(): void;
  /** the worker's stage timings for the last plan (profiling on), then cleared */
  takeProf(): Record<string, number>;
}

type Out = { id: number; sched?: Schedule; error?: string; prof?: Record<string, number>; stage?: "first" | "final"; keep?: boolean; detail?: RefineDetail };

/** The app's native solvers (src-tauri/src/solver.rs); `job` is ours, unique in the page. */
export interface NativeBridge {
  solve(job: number, lp: string, options: Record<string, number | boolean>, engine: NativeEngine): Promise<LPResult>;
  cancel(job: number): void;
}

const inDesktop = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const tauri = () => import("@tauri-apps/api/core");
const tauriBridge: NativeBridge = {
  solve: (job, lp, options, engine) => tauri().then(({ invoke }) => invoke<LPResult>("solve_lp", { job, lp, options, engine })),
  cancel: (job) => void tauri().then(({ invoke }) => invoke("solve_lp_cancel", { job })).catch(() => {}),
};
/** The solver Desktop settings name, in the desktop app; WASM anywhere else. */
export const settingsBackend = (): SolverBackend => (inDesktop() ? readSettings().solver : "wasm");
let nativeSeq = 0;
type Waiter = { key: string; o: RunOptions; resolve: (s: Schedule) => void; reject: (e: Error) => void };

/**
 * `eager`: spawn the worker now (it loads its code and the solver while the plan loads), not at the first job.
 * `backend`, `native`: which solver plans, and the app's native one (both swappable for tests).
 */
export function createEngine({
  killAfterMs = 400,
  size = 16,
  eager = false,
  backend = settingsBackend,
  native = inDesktop() ? tauriBridge : null,
}: { killAfterMs?: number; size?: number; eager?: boolean; backend?: () => SolverBackend; native?: NativeBridge | null } = {}): Engine {
  const results = new LRU<string, Schedule>(size);
  let worker: Worker | null = null;
  let spare: Worker | null = null;
  let seq = 0;
  // `first`: the instant plan this job already gave (it's refining)
  let job: { id: number; key: string; started: number; first?: Schedule } | null = null;
  let queued: { req: ReplanRequest; key: string; o: RunOptions } | null = null;
  let waiter: Waiter | null = null;
  let lastProf: Record<string, number> = {};
  // the native solves each worker is waiting for
  const nativeJobs = new Map<Worker, Set<number>>();

  const spawn = () => {
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Out | NativeAsk>) => ("native" in e.data ? solveNative(w, e.data.native) : onResult(w, e.data));
    w.onerror = (e) => onCrash(w, e.message || "the planner's worker crashed");
    w.postMessage({ warm: true, backend: backend() });
    return w;
  };
  const solveNative = (w: Worker, { rid, lp, options, engine }: NativeAsk["native"]) => {
    if (!native) return w.postMessage({ nativeResult: { rid, error: "no native solver here" } });
    const job = ++nativeSeq;
    const jobs = nativeJobs.get(w) ?? new Set<number>();
    nativeJobs.set(w, jobs.add(job));
    native.solve(job, lp, options, engine).then(
      (result) => w.postMessage({ nativeResult: { rid, result } }),
      (e: unknown) => w.postMessage({ nativeResult: { rid, error: String((e as Error)?.message ?? e) } }),
    ).finally(() => jobs.delete(job));
  };
  // a worker given up on: its native solves stop too, not only its own thread
  const stop = (w: Worker | null) => {
    if (!w) return;
    w.terminate();
    for (const job of nativeJobs.get(w) ?? []) native?.cancel(job);
    nativeJobs.delete(w);
  };
  const current = () => {
    if (!worker) {
      worker = spare ?? spawn();
      spare = null;
    }
    return worker;
  };
  // a warm spare once the first plan is in: a long solve can then be stopped without a cold start
  const keepSpare = () => {
    spare ??= spawn();
  };

  const settle = (key: string, s: Schedule | null, err?: Error) => {
    if (!waiter || waiter.key !== key) return;
    const w = waiter;
    waiter = null;
    if (s) w.resolve(s);
    else w.reject(err ?? new Error("no plan"));
  };

  const start = (req: ReplanRequest, key: string, o: RunOptions) => {
    const hit = results.get(key);
    if (hit) return settle(key, hit);
    const id = ++seq;
    job = { id, key, started: performance.now() };
    current().postMessage({ id, req, prof: profOn(), backend: backend(), ...(o.instant && { instant: true, start: o.start }) });
  };

  const next = () => {
    job = null;
    const q = queued;
    queued = null;
    if (q) start(q.req, q.key, q.o);
  };

  function onResult(w: Worker, m: Out) {
    if (w !== worker || !job || m.id !== job.id) return;
    const key = job.key;
    if (m.prof) lastProf = m.prof;
    if (m.stage === "first" && m.sched) {
      // the instant plan: show it, and wait for the solver's verdict (the job isn't over)
      job.first = m.sched;
      if (waiter?.key === key) waiter.o.onFirst?.(m.sched);
      // a warm spare, so stopping the refinement for the next edit isn't a cold start
      setTimeout(keepSpare, 1000);
      return;
    }
    if (m.detail && waiter?.key === key) waiter.o.onRefined?.(m.detail);
    if (m.keep && job.first) m.sched = job.first;
    if (m.sched) {
      // a failed solve may be passing (the solver crashed): don't keep it
      if (m.sched.status !== "failed") results.set(key, m.sched);
      settle(key, m.sched);
      setTimeout(keepSpare, 1000);
    } else settle(key, null, new Error(m.error ?? "the planner failed"));
    next();
  }

  function onCrash(w: Worker, message: string) {
    stop(w);
    if (w === spare) spare = null;
    if (w !== worker) return;
    worker = null;
    const key = job?.key;
    job = null;
    if (key !== undefined) settle(key, null, new Error(message));
    next();
  }

  if (eager) current();
  return {
    cached: (req) => results.get(requestKey(req)),
    run(req, o = {}) {
      const key = requestKey(req);
      waiter?.reject(new Error("cancelled"));
      const p = new Promise<Schedule>((resolve, reject) => (waiter = { key, o, resolve, reject }));
      const hit = results.get(key);
      if (hit) {
        queued = null;
        settle(key, hit);
      } else if (!job) start(req, key, o);
      else if (job.key === key) {
        // the one running is the one wanted
        queued = null;
        if (job.first) o.onFirst?.(job.first);
      } else if (job.first || performance.now() - job.started > killAfterMs) {
        // (refining: its plan is on screen already, the solver's verdict on an old request isn't wanted)
        // a long solve for an old request: stop it, the spare takes over
        stop(worker);
        worker = null;
        job = null;
        queued = null;
        start(req, key, o);
        // the spare took over: warm the next one now, so another edit during this solve isn't a cold start
        keepSpare();
      } else queued = { req, key, o };
      return p;
    },
    takeProf() {
      const p = lastProf;
      lastProf = {};
      return p;
    },
    dispose() {
      waiter?.reject(new Error("cancelled"));
      waiter = null;
      stop(worker);
      stop(spare);
      worker = spare = null;
      job = queued = null;
    },
  };
}
