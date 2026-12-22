# Warm start in HiGHS-WASM: measured, not worth turning on (18 Dec 2026)

`highs` 1.16.0 does have a warm start (`createModel` + `setSolution`). It is wired behind a flag that is off by default, and it was measured in Node and in the app. **Keep it off.** A re-plan that reaches the solver takes the same time with it, or longer, and on the phone's options it returned worse plans. It did help in one place: re-plans that ran out of time.

## What was built

- `src/core/solver-warm.ts`: keeps the last MIP's solution by column and passes it to the next MIP, as the desktop "shed" engine does. Columns are named by task id and date, not by position (`schedule.ts` `stableColumns`; far cells of the two-level horizon by their first day).
- The worker uses it only when the page sets `window.__shedWarmStart = true` (`"handoff"`: only from one solve of a re-plan to the next). Without it the app solves as before.
- Three ways of handing the plan over: `dense` (every column, 0 for new ones), `integers`, `binaries` (only the switches). `keep`: `dense`, and relax-and-fix doesn't lock off the sessions the last plan used.
- `scripts/warm-bench.ts` (Node), `scripts/unpack-plan.ts`, `scripts/profile-app.mjs --edits [--warm] [--phone]` (app).

## Node

Whole `schedule()` call, ms, median of 5. The laptop ran two bench jobs at once, so times are higher than on a quiet machine; variants in a row were interleaved. Cases: no change; one task +1h; a new 3h task; the biggest task's deadline 4 days earlier; a day off. `limit`: some run hit the 8 s limit. Every column of every run: `warm-start/node.tsv`.

| plan | variant | no change | +1h | new task | earlier deadline | day off |
|---|---|---|---|---|---|---|
| long-run (8 weeks) | cold | 1862 | 2724 | 2917 | 2814 | 2828 |
| | dense | **792** | 2809 | 2800 | 2765 | 3149 |
| | keep | **1074** | 2821 | 2901 | 3067 | 3188 |
| January draft, Jan 24 | cold | 3660 | 3582 | 3995 | 3505 | 5286 |
| | dense | 4022 | 3700 | 3953 | 3910 | 5409 |
| | keep | 3852 | 3440 | 4310 | 4202 | 4128 |
| January draft, Feb 28 | cold | 5662 | 7302 | 6089 | 6096 limit | 6200 |
| | dense | 5988 | 7448 | 6311 | 6519 limit | 6105 |
| | keep | 4698 | 4889 | 10882 limit | 6198 limit | 5960 |
| January draft, Mar 31 | cold | 7943 limit | 6693 limit | 10772 limit | 6677 | 10755 limit |
| | dense | 7984 limit | 6834 | 11085 limit | 6388 | 11078 limit |
| | keep | 8101 | 6592 | 11043 limit | 10994 limit | 7347 |
| January draft, Jun 30, `coarse` | cold | 5210 | 5153 | 5343 | 5170 | 5235 |
| | dense | 6974 | 5204 | 5484 | 5299 | 5565 |
| | keep | 7056 | 6445 | 5301 | 4957 | 5372 |
| long-run, whole model (no relax-and-fix) | cold | 3906 | 4022 | 3914 | 4259 | 4185 |
| | dense | **1587** | 4109 | 4181 | 4556 | 4137 |
| January Jan 24, whole model | cold | 5416 | 8495 limit | 8485 limit | 4761 | 8334 limit |
| | dense | 8633 limit | 4589 | 8596 limit | 5057 | 8429 limit |

**Objective and plan.** `dense` mostly gives the cold plan, because its start is thrown away (below). Where a start is taken (`keep`, `binaries`, any variant of the whole model), the objective is within the solver's gap of cold (±40 units; a quarter hour of shortfall is 1000) and the same hours are short, but 25–240 h of task-days are arranged differently (100–950 quarter hours, counted on both sides). Runs at the time limit are another matter (below).

Unchanged input never reaches the solver in the app (the request and LP caches answer it), so the "no change" column is not a gain a user would see.

## At the time limit

The one gain. At Mar 31 (and once at Feb 28), cold runs ran out of time without a usable plan and showed the approximate one: all five for "new task" and "day off", one of five for "no change" and "+1h". `dense` and `keep` never did: when the locked solve fails, the full-model fallback has about 1 s left, and the last plan gives it something to start from. Hours short, cold → `dense`: new task 2h15 → 1h45, day off 3h45 → 1h45. It took just as long (11 s), and on a quiet machine these plans are well under the limit, so this matters on slower hardware and longer plans.

It isn't free of risk either: `keep` hit the limit on Feb 28 "new task" where cold didn't (10.9 s against 6.1 s), and left a quarter hour more short.

## In the app

Production build (`next build --profile`), headless Chrome, 5 edits of each kind one after another, edit to plan (ms, median). "Now" was 18 Dec, so the days before it are settled.

| | | +1h | new task | earlier deadline | day off |
|---|---|---|---|---|---|
| long-run, desktop | off | 1716 | 2138 | 2147 | 1887 |
| | warm | 1742 | 2144 | 2224 | 1940 |
| January Feb 28, desktop | off | 2286 | 2561 | 2958 | 2463 |
| | warm | 2328 | 2632 | 3020 | 2499 |
| long-run, phone (4 s, 3% gap) | off | 1895 | 2896 | 2779 | 2506 |
| | warm, before the fix | 974 | 1172 | 1303 | 916 |
| January Feb 28, phone | off | 2222 | 2426 | 2887 | 2363 |
| | warm, before the fix | 2306 | 2554 | 2933 | 2280 |

(A first long-run desktop pair had off at 5.4 s for "+1h"; its times swung from 2 to 6 s within the run, and the repeat above shows no difference.)

The phone's speed-up on long-run was not real: those plans were up to 1h45 shorter of work than the cold ones.

## Why it doesn't help

1. **The start is usually infeasible.** Relax-and-fix locks off switches from the new fractional plan, and nearly every edit leaves one the last plan used among them; a day off does the same. HiGHS then drops the whole dense start (`x` in the `calls` column). The locked solve passed its check, so the full model was not solved, except at the time limit and for `binaries` and `keep` on the phone options.
2. **A feasible start doesn't shorten the proof.** `keep` and `binaries` get a start accepted, completed from part of the last plan, and take as long as cold or longer. The time is presolve, root cuts and heuristics; a start only supplies a plan, and for an edit it isn't within the gap of the best one, so HiGHS does the same work.
3. **It pays only when the start is already optimal**: an unchanged model (long-run: 1.6 s → 0.37 s in HiGHS for the locked solve). The January draft doesn't even get that.

The native measurements that suggested 25–65% (shed-solver `docs/findings.md`, step 3) were on whole models with that solver's presolve; they don't carry over here.

## Correctness

- **Infeasible or stale start: safe.** HiGHS checks it and drops it or completes it; it never returns an infeasible plan.
- **Partial start: safe but not free.** HiGHS completes it with a sub-MIP; the result can be a poor incumbent (91,000 units above the optimum in one log) that the main solve then improves.
- **Feasible start with a relative gap: wrong plans.** A new task with no time is feasible (all short). With the phone's `mipRelGap: 0.03`, on a plan whose objective is mostly unavoidable shortfall (12 M), anything within 366,000 units is accepted, so the start came back as the answer: with `keep`, a new task got **no time** and the plan did not change at all; `binaries` left up to 20 h more short. Fixed here: no start is passed when a relative gap is set (`solver-warm.ts`, with a test). That leaves the phone solving cold.
- **With only the absolute gap: safe.** It stays under a quarter hour of unpaid work (`model.ts` `absGap`), so a kept old plan can differ only in pace.
- **Follow-up, not checked:** the desktop "shed" engine starts from the last plan too (`src-tauri/src/solver.rs`), and a window narrower than 768 px (the minimum is 420) gets the phone's 3% gap (`use-planner.ts` `solveOptions`). The same stale plan looks possible there. It also matches columns by position, so adding a task shifts its start. Worth a test with the native build. **22 Dec 2026:** the desktop app no longer gets the phone's gap at any width (`solveOptions`), so this can't come from it; still not run with the native build.

## Verdict

Don't turn it on: it doesn't make re-plans faster. The code costs little to keep behind the flag; drop `solver-warm.ts` and the worker wiring if it isn't wanted around.

If timeouts become a problem (phones, longer plans), one narrower use is worth measuring: the last plan as a start for the full-model fallback only. It wasn't measured on its own, and on the phone it needs the relative gap off, or the old plan comes straight back.

Better places to look for re-plan speed: the far level of the two-level horizon, and fix-and-optimize on edits (keep the untouched switches fixed, so the model itself is smaller), from `horizon-research.md`.
