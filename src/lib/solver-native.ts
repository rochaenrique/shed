import { highsOptions, type LPResult, type LPSolver } from "@/core/solver";

/**
 * The desktop app's native solver, as the planner's worker sees it.
 *
 * Which solver plans is a choice made per plan (`SolverBackend`, Desktop settings), and the
 * two are interchangeable: the same model text and the same HiGHS options (`highsOptions`)
 * go to either, and the same `LPResult` comes back. WASM stays the fallback: if the native
 * one fails (not built in, or an error), the worker plans with WASM from then on.
 *
 * A worker can't call the app (Tauri's `invoke` is the page's), so the native solver is a
 * relay: the worker posts `{native: {rid, lp, options}}`, the page (engine-client.ts) runs
 * `solve_lp` and posts back `{nativeResult: {rid, result | error}}`.
 */
export type SolverBackend = "native" | "wasm";

export type NativeAsk = { native: { rid: number; lp: string; options: Record<string, number | boolean> } };
export type NativeAnswer = { nativeResult: { rid: number; result?: LPResult; error?: string } };

/** The worker's end of the relay: `solver` asks through `post`; hand the page's answers to `receive`. */
export function nativeRelay(post: (m: NativeAsk) => void): { solver: LPSolver; receive(m: NativeAnswer["nativeResult"]): void } {
  let seq = 0;
  const waiting = new Map<number, { resolve: (r: LPResult) => void; reject: (e: Error) => void }>();
  return {
    solver: {
      name: "highs-native",
      solve(lp, options) {
        const rid = ++seq;
        return new Promise<LPResult>((resolve, reject) => {
          waiting.set(rid, { resolve, reject });
          post({ native: { rid, lp, options: highsOptions(options) } });
        });
      },
    },
    receive({ rid, result, error }) {
      const w = waiting.get(rid);
      if (!w) return;
      waiting.delete(rid);
      if (result) w.resolve(result);
      else w.reject(new Error(error ?? "the native solver failed"));
    },
  };
}

/**
 * `primary`, or `backup` once `primary` has failed: that solve is redone with `backup`, and
 * so is every later one (a solver that failed once, here, is likely not built in).
 */
export function withFallback(primary: LPSolver, backup: LPSolver, onFallback?: (e: Error) => void): LPSolver & { readonly failed: boolean } {
  let failed = false;
  return {
    get name() {
      return failed ? backup.name : primary.name;
    },
    get failed() {
      return failed;
    },
    async solve(lp, options) {
      if (!failed) {
        try {
          return await primary.solve(lp, options);
        } catch (e) {
          failed = true;
          onFallback?.(e as Error);
        }
      }
      return backup.solve(lp, options);
    },
  };
}
