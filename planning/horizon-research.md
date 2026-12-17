# Planning ~2 years ahead: what others do (research, 17 Dec 2026)

Web research, plus a read of this repo and `shed-solver/docs/findings.md`. Nothing here was benchmarked on our models except where a repo measurement is quoted. Gain figures in the ranking are estimates.

## 0. Two corrections to the premise

1. **highs-js does have a warm start now.** The installed `highs` 1.16.0 (`node_modules/highs`) has a persistent API: `highs.createModel()`, `setSolution` (full or sparse `{indices, values}`), `setBasis`, and callbacks ([README](https://github.com/ERGO-Code/highs-js), "Warm starts and bases"). I checked it on a small random MIP (60 binaries) in Node: `setSolution` returned status 0 and the log said `MIP start solution is feasible`. No speed-up measured, not tried on our models or in the browser. `TODO.md` ("Current focus" and Phase C item 2) and `shed-solver/docs/findings.md` say this is impossible; that holds for the one-shot `highs.solve()` the app uses, not for the package.
2. **Relax-and-fix is already in** (`src/core/schedule.ts` `solveModel`, plans of 42+ days), and the desktop "shed" engine already starts from the last plan. The ideas below build on those.

## 1. Rolling horizon, time aggregation, relax-and-fix

- **Rolling horizon** = solve over a window, keep the near decisions, move on. Relax-and-fix is its close relative inside one solve: integer in one window, relaxed later, fix, slide ([Glomb, Liers, Rösel](https://optimization-online.org/wp-content/uploads/2020/05/7809.pdf); [relax-and-fix on a real lot-sizing problem](https://arxiv.org/pdf/2107.10738)). Overlapping windows are the usual guard against bad choices at the edge ([MIP heuristics for capacitated lot sizing](https://optimization-online.org/wp-content/uploads/2005/11/1244.pdf)). Short windows have no worst-case guarantee ([analysis](https://repub.eur.nl/pub/117494/Relax_and_Fix-1-.pdf)).
- **Fix-and-optimize** = start from a solution, free a small set of binaries (some days or tasks), fix the rest, re-solve. Often run after relax-and-fix ([multi-level lot sizing](https://www.researchgate.net/publication/281408895_A_relax-and-fix_with_fix-and-optimize_heuristic_applied_to_multi-level_lot-sizing_problems); [overview](https://arxiv.org/pdf/2103.04199)).
- **Aggregated far periods.** Medium-term production planning combines rolling horizons with time aggregation ([single-stage multiproduct plants](https://www.researchgate.net/publication/225350338_MILP-based_approaches_for_medium-term_planning_of_single-stage_continuous_multiproduct_plants_with_parallel_units)). I found no paper matching "fine days near, weeks or months far, one personal model".
- **Demand crossing the boundary.** The standard form is one model: a task's demand row sums its near daily `x` and its far cell `x`. No hand-off and no salvage term.
- **When aggregation is exact.** For splittable work with release dates and deadlines, feasibility is a flow over the intervals between consecutive release dates and deadlines (Horn's network-flow method, as cited by [Lawler/Labetoulle et al.](https://ir.cwi.nl/pub/9670/9670D.pdf); interval-indexed LPs: [example](https://arxiv.org/pdf/2001.07011)). So (my inference) far cells cut **at every start and deadline** lose nothing for capacity and deadlines in the continuous model. Per-task daily caps, ordering links, spread rules and session minimums make it approximate.

## 2. Decomposition

| Idea | Fit | Tradeoff |
|---|---|---|
| Two levels in one model (days near, cells far) | good | far plan is approximate; one solve, no coordination |
| LP over everything, then MIP on the near window only, with the LP's per-task amounts as targets | good | near MIP size independent of horizon; needs slack or a penalty so the near part can deviate |
| LP + rounding / diving | already have the core of it (relax-and-fix) | rounding can cost quarter hours (seen: +0.5–1.25 h shortage) |
| Per-week MIP subproblems | weak | weeks are coupled by task totals, pace and order links; needs a master plan anyway, which is the row above |
| Column generation / branch-and-price | poor | used in rostering and task scheduling ([shift + task scheduling](https://arxiv.org/pdf/2208.07645)); highs-js has no branch-and-price, and we'd write pricing and branching ourselves |

## 3. HiGHS tuning and warm starts

**Versions.** `highs` here is 1.16.0 (HiGHS 1.16.0). The highs-js `package.json` on main says 1.16.1, but the latest [GitHub release](https://github.com/ERGO-Code/highs-js/releases) seen is 1.16.0. [HiGHS 1.16.1](https://github.com/ERGO-Code/HiGHS/releases) fixes wrong "infeasible" and suboptimal "optimal" MIP results, speeds up root cut separation, and adds `mip_find_analytic_centre`.

**WASM limits.** Single-threaded, so 1.16's parallel MIP search does nothing for us; run parallel work in separate Web Workers ([README](https://github.com/ERGO-Code/highs-js)).

**Options** ([definitions](https://ergo-code.github.io/HiGHS/stable/options/definitions/)):
- Already tested here, no gain: `mip_heuristic_effort`, symmetry, restarts, shifting, ZI round, gaps.
- Already applied: feasibility jump off.
- Untested here, cheap to try: `presolve_mode` 1 or 2 (lighter rules, new in 1.16 per release notes; presolve is ~43% of a warm-started solve), `mip_find_analytic_centre=false` (needs 1.16.1), `mip_root_presolve_only`.
- `objective_bound` is a dual simplex cutoff; `objective_target` stops the MIP once a solution that good exists. Neither speeds finding the first good plan.
- Path-aggregation cuts off gave −20–43% on 8-week models in `shed-solver`, but it's a fork switch, not a stock option.

**MIP start** ([further features](https://ergo-code.github.io/HiGHS/stable/guide/further/)): a partial assignment of the integers is completed by a sub-solve, bounded by `mip_max_start_nodes` (default 500). So we can pass just the previous plan's session switches. It gives a primal bound only; presolve and root cuts still run.

**Measured here (native shed engine):** previous plan as start: 1255 → 426 ms when it still fits, 2905 → 1206 ms after a day off, 1488 → 1238 ms for a new task (`findings.md` step 3). Caveat from `TODO.md`: with a loose gap the old plan can be kept when a better one exists. Our absolute gap limits this.

## 4. GPU (PDLP / cuPDLP-C / HiPDLP)

From the [GPU](https://ergo-code.github.io/HiGHS/stable/guide/gpu/) and [solvers](https://ergo-code.github.io/HiGHS/stable/solvers/) docs:
- A first-order **LP** solver. `mip_lp_solver` does not offer it, so the MIP search never uses it.
- NVIDIA (CUDA) on Linux/Windows; AMD (ROCm) for HiPDLP only. HiGHS must be built from source with `-DCUPDLP_GPU=ON`. Not in WASM, not on a phone browser.
- "a GPU only pays off for large LPs. For small LPs, the cost of launching GPU kernels dominates". Lower accuracy than simplex; no basis.
- Speed-ups are on large instances and are uneven, some much slower ([thesis on cuPDLP-C](https://aaltodoc.aalto.fi/items/af219af0-4d66-45ce-adac-932574439079), [cuPDLPx](https://arxiv.org/html/2507.14051)).

Our LP alone already solves in 66–170 ms and the time is presolve, cuts and heuristics. **Recommendation: drop the GPU item**, or time-box it to confirm; I expect no gain. I did not run it.

## 5. Personal schedulers

None of the commercial ones publish their algorithm. They mostly cap the horizon:

| Product | Stated range |
|---|---|
| [SkedPal](https://docs.skedpal.com/scheduling-preferences/scheduling-granularity-and-window) | a rolling window the user sets (example 21 days); "A long scheduling window will slow down" updates |
| [Reclaim](https://reclaim.ai/pricing) | "scheduling range" 1 / 8 / 12 weeks by plan (page summary; not specific to tasks) |
| [FlowSavvy](https://flowsavvy.app/pricing) | 2 weeks free, 8 weeks Pro |
| [Motion](https://www.usemotion.com/help/time-management/auto-scheduling.md) | no figure found |

Academic: [SelfPlanner](https://ccia.ugr.es/~lcv/SPARK/08/Papers/paper06.pdf) schedules personal tasks with Squeaky Wheel Optimization (greedy build, reorder, repeat), not MIP. Each task has a finite domain of time intervals; periodic tasks have a fixed number of repetitions; incremental re-scheduling locks chosen old tasks.

Planning 2 years with day-level detail is beyond what these products advertise. A coarse far level is what makes it reasonable.

## Ranked ideas

**Flag on the decided near window.** "Detail up to the latest active deadline" puts no bound on size: one deadline six months out means ~180 detailed days, past the 5.6 s already measured at ~120 days. It's fine as a first try, but idea 2 is what bounds it.

| # | Idea | Expected gain (estimate) | Effort |
|---|---|---|---|
| 1 | **Real two-level model.** Far: continuous `x` per task per cell, no switches, no daily rows. Cells cut at starts and deadlines, else weekly, monthly past ~3 months. Cell capacity = sum of its days after events and routines, derated a little for fragmentation. Don't quantize far cells into days (that rounding is what hurt the earlier split); show them per week or month. | Solve time depends on the near window, not on 2 years. Far part is roughly 7–30× fewer rows and columns, and LP-only. Far demand is seen, so it gets pulled near when later capacity is short. | Medium–large (model, quantize, UI of far tasks, tests) |
| 2 | **Cap the integer window apart from the deadline.** Sessions (binaries) only in the first N days (e.g. 42–56); up to the latest deadline use weekly continuous cells with the same deadlines. A graded form of #1, or relax-and-fix where later windows are never made integer. | Keeps every solve near today's 8-week cost (~1 s) whatever the deadlines. | Small once #1 exists |
| 3 | **Warm start in WASM** via `createModel` + `setSolution` with the previous plan's switches (phone and web get what desktop has). With relax-and-fix, don't lock off sessions the last plan used (`findings.md` notes this). | Re-plans up to ~3× faster when the old plan still fits, ~15–25% otherwise (native measurements). Nothing on a first solve. | Small–medium (switch the worker from `solve()` to the model API, handle disposal) |
| 4 | **Fix-and-optimize on edits.** Keep the previous switches outside the affected tasks and weeks, re-optimize the rest; fall back to the full solve if more work is left unpaid than in the fractional plan (same guard as now). | Perhaps 2× or more on small edits; some risk of a slightly worse plan. | Medium |
| 5 | **Coarse first, refine after.** Show the fractional plan (0.1–0.5 s, already used on timeouts) at once and replace it when the MIP finishes. For the far level, an LP-only result is the final one. | No solver speed-up; much lower felt latency. | Small–medium (UI must not jump) |

Not recommended: GPU, column generation, per-week independent subproblems.

**Suggested next measurement:** the two-level prototype on `planning/jan` at Jan 24, Feb 28, Mar 31 and a 2-year end: solve time, shortfall in quarter hours against a long best-known solve, and whether near days change.
