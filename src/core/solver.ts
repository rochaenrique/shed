/**
 * Pluggable LP/MILP backend (DESIGN §4.2). The scheduler builds model text and
 * hands it to any implementation of this interface: HiGHS in Node for tests,
 * HiGHS in a Web Worker in the browser, a native HiGHS in the desktop app
 * (src-tauri/src/solver.rs, via solver-native.ts), or something else later.
 * All the HiGHS ones get the same options (`highsOptions`), so they are
 * interchangeable.
 */
export interface LPResult {
  status: string;
  objective: number;
  /** primal value per column name */
  values: Record<string, number>;
}

export interface LPSolveOptions {
  timeLimitSec?: number;
  mipRelGap?: number;
  /** absolute gap in objective units; see DEFAULT_ABS_GAP */
  mipAbsGap?: number;
}

export interface LPSolver {
  readonly name: string;
  solve(lp: string, options?: LPSolveOptions): Promise<LPResult>;
}

/**
 * Stop once the plan is provably within this many objective units of the best
 * one. One unit is one 15-min quantum of drift from the ideal pace, while a
 * quantum of shortfall costs 1000, so this only trades away pace differences
 * nobody would notice (2h in total over the whole plan) and never hides a
 * shortfall. Without it a plan of many small tasks can spend seconds proving
 * that an equally good arrangement is not 0.5% better.
 */
export const DEFAULT_ABS_GAP = 8;

/** Statuses for which HiGHS still returns a usable primal solution. */
export const USABLE_STATUSES = new Set(["Optimal", "Time limit reached", "Iteration limit reached", "Solution limit reached", "Objective bound"]);

/** HiGHS's options for a solve: the same for every HiGHS backend (WASM here, native in the desktop app). */
export function highsOptions(options: LPSolveOptions = {}): Record<string, number | boolean> {
  return {
    time_limit: options.timeLimitSec ?? 8,
    // no relative gap by default: it scales with unavoidable shortfall (model.ts absGap)
    mip_rel_gap: options.mipRelGap ?? 0,
    mip_abs_gap: options.mipAbsGap ?? DEFAULT_ABS_GAP,
    // the feasibility-jump heuristic finds nothing on these models that the others don't, and costs
    // up to 2/3 of a small plan's solve (shed-solver docs/findings.md, step 2: 3 weeks 70 -> 22 ms)
    mip_heuristic_run_feasibility_jump: false,
    output_flag: false,
  };
}

/** Shared by the Node and Worker adapters: run a HiGHS instance and normalize its result. */
export function runHighs(
  highs: { solve(lp: string, opts?: Record<string, unknown>): { Status: string; ObjectiveValue: number; Columns: Record<string, { Primal?: number }> } },
  lp: string,
  options: LPSolveOptions = {},
): LPResult {
  const res = highs.solve(lp, highsOptions(options));
  const values: Record<string, number> = {};
  for (const [k, c] of Object.entries(res.Columns ?? {})) values[k] = c.Primal ?? 0;
  return { status: res.Status, objective: res.ObjectiveValue, values };
}
