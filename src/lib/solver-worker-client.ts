import { DEFAULT_ABS_GAP, type LPResult, type LPSolveOptions, type LPSolver } from "@/core/solver";

/**
 * Browser LPSolver backed by `public/solver-worker.js` (HiGHS WASM).
 * If a solve is superseded (user kept editing), the worker is terminated and
 * restarted so stale solves never block the latest one.
 */
export function createWorkerSolver(): LPSolver & { cancelAll(): void } {
  let worker: Worker | null = null;
  let seq = 0;
  const pending = new Map<number, { resolve: (r: LPResult) => void; reject: (e: Error) => void }>();

  const ensure = () => {
    if (worker) return worker;
    worker = new Worker("/solver-worker.js");
    worker.onmessage = (e: MessageEvent<{ id: number; result?: LPResult; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result!);
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || "solver worker crashed"));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
    return worker;
  };

  return {
    name: "highs-worker",
    solve(lp: string, options?: LPSolveOptions) {
      const id = ++seq;
      return new Promise<LPResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ensure().postMessage({ id, lp, options: { mipAbsGap: DEFAULT_ABS_GAP, ...options } });
      });
    },
    cancelAll() {
      if (pending.size === 0) return;
      for (const p of pending.values()) p.reject(new Error("cancelled"));
      pending.clear();
      worker?.terminate();
      worker = null;
    },
  };
}
