# Why a plan takes seconds, and a step change (research, 18 Dec 2026)

Research (§1–7), then built (§8: Instant plan). Scripts in this folder, cases from `cases.ts`:
- `long`: the 8-week fixture (src/core/fixtures/long-run.json), today Dec 11 15:00, whole model.
- `jan24`: the January draft (outside the repo) with its end at Jan 24, whole model.
- `mar31c`: the same at Mar 31 with `coarse` at main's defaults (near = latest deadline, capped).

Times are Node, single thread, on the laptop (Ryzen 5 PRO 215). Defender scanned at 4–6 cores for part
of the day; every number in the tables comes from a quiet run (under 20% load) unless marked.

## Verdict

**The solver is slow because HiGHS doesn't know the problem's shape, not because the problem is
hard.** Once the hours the other tasks use are known, the objective splits by task: each task's whole
share of it (pace per day, weekly pace, days touched, minimum sessions, stability, shortfall) depends
only on its own hours per day. So each task can be planned exactly by a small dynamic program over its
days. The only things tying tasks together are the 56 daily capacity rows, a few commute pools and the
after-links. HiGHS instead spends 0.4–1.0 s in presolve, 0.7–1.2 s in cut rounds closing an LP gap of
800–5,600 units to within 45, and 0.9–1.3 s in a sub-MIP heuristic before it has any plan at all.

A heuristic built on that (`heur.ts`: a DP per task, coordinate descent, moves for pairs and
prerequisite chains) gives a full plan in **40–135 ms** against 1.2–3.4 s:
- **8-week fixture:** +39 objective units over the MIP's optimum, which is inside the MIP's own
  stopping gap (45). The same unpaid work. After an edit, −3 to +92.
- **January draft:** the arrangement is about as good as the MIP's (the part that isn't unpaid work is within 7%), but it
  leaves 3–12 more quarter hours of work unpaid in the congested exam week. About half of the edits
  have the same issue.

**Recommendation: plan now, refine in the background.** Show the heuristic's plan at once (about
0.15–0.3 s from edit to plan in Node, against 1.25–1.9 s today and up to 8 s on long plans). Then run
the MIP as today, started from that plan, and swap its plan in only when it places more work. On the
fixture that never happens; on the January draft it happens on about half of the edits, 1.5–4.5 s
later. Separately, a tighter big-M in `model.ts` makes the MIP 13–22% faster with slightly better
plans, and a model artifact worth fixing showed up (§3).

## 1. What the MIP encodes

| | long | jan24 | mar31c |
|---|---|---|---|
| tasks (all "fixed" mode) | 188 | 171 | 278 |
| days (day by day) | 56 | 56 | 111 (45) |
| free task-days (x) | 1,495 | 1,526 | 1,592 near + far cells |
| binaries: session switches + after-link "done" | 1,495 + 137 | 1,526 + 413 | 1,592 + 238 |
| rows | 5,614 | 6,791 | 6,697 |
| switches whose minimum is one quarter hour | 694 | 726 | 792 |
| after-links (deps), waiting tasks | 130, 54 | 121, 52 | 145, 68 |
| remaining demand per task, quanta (p10 / p50 / p90 / max) | 1 / 5 / 10 / 120 | 0 / 4 / 10 / 120 | 0 / 4 / 10 / 120 |
| commute pools, far cells, reviews, weekly totals, spread | 4 rows, –, –, –, – | 4, –, –, –, – | 4, 7 cells, –, –, – |

Rows per task-day: `ms`/`mx` (minimum session and big-M on the switch), `dv` (L1 distance to the pace
target), `sb` (accepted plan). Per day: `cap` (capacity), `pl`/`lk` (commute pools). Per task: `dm`
(demand with shortfall `s`, shrink `k`, extra `e`, overshoot `o`), `pc` (weekly pace, cumulative).
Per after-link: `cu` running totals, `dn` done switches, `gt` gates.

**Structure:** this is a multi-item capacitated lot-sizing problem with setup costs (CLSP). Items are
tasks, periods are days, capacity is shared per day, and the setup is the day-used switch (3 per day
touched, ±1.5 for mixing) with a semicontinuous minimum session. On top come L1 tracking of a target
(daily and weekly cumulative) and precedence. The unpaid tier (shortfall ≫ everything) is a
transportation problem; the switches make the rest hard. It is a classic structure. Its LP relaxation
is known to be weak, and the strong methods use per-item dynamic programs with prices on the shared
capacity (Lagrangian) rather than generic branch and cut.

## 2. Where HiGHS spends the time

From HiGHS's log, whole model, the app's options (`timeline.ts`; logging on, so a little slower):

| | presolve | root LP + cut rounds | sub-MIP to the first plan | total | dual bound at the end of the root |
|---|---|---|---|---|---|
| long | 0.4 s | 0.7 s (3,252 cuts made, 756 kept in the LP) | 1.1 s | 2.2 s | 24 below the optimum |
| jan24 | 0.7 s | 1.1 s | 0.9 s | 2.7 s | 41 below |
| mar31c | 1.0 s | 1.2 s | 1.3 s | 3.5 s | 33 below |

- **HiGHS has no plan at all until the sub-MIP** (source `L`). Its cheap rounding heuristics find
  nothing; the sub-MIP's first plan is already within the gap, and the solve ends at node 1.
- **Why a good start doesn't help** (and why planning/warm-start.md found none): to stop, HiGHS needs
  an incumbent within 45 of its bound. The bound stops 24–41 below the optimum, so the incumbent must
  be within about 4–21 of the optimum. A start at +39 (the heuristic's on `long`) isn't, so the sub-MIP
  runs anyway (`hybrid.ts`: no reliable change, on a loaded machine). Only an optimal start skips it:
  warm-start.md's unchanged model, 1.6 → 0.37 s.

## 3. Where the integrality gap comes from

Objective of the LP relaxation and of the MIP's plan, by term (`decompose.ts`):

| term | long LP → MIP | jan24 LP → MIP | mar31c LP → MIP |
|---|---|---|---|
| switches (days touched, mixing) | 159 → 856 (**+697**) | 165 → 797 (+632) | 164 → 798 (+634) |
| daily pace | 181 → 285 (+104) | 378 → 567 (+189) | 507 → 692 (+185) |
| weekly pace | 32 → 48 (+15) | 63 → 193 (+130) | 59 → 183 (+124) |
| shortfall | = | 0 → 2,000 (**+2,000**) | 0 → 2,000 (+2,000) |
| overshoot | = | 0 → 2,700 (**+2,700**) | 0 → 2,700 (+2,700) |
| stability, accepted-0 cells | – | −56 | −60 |
| **gap** | **816** | **5,596** | **5,583** |

- **Switches.** In the LP, a switch is x/U of a day, so a day touched costs 3·x/U instead of 3. U is
  the day's capacity (29 quanta on average), while the task's remaining demand is 6.6 on average. That
  is 4× looser than it needs to be on 85% of the switches (`shape.ts`). Presolve can't tighten it
  because overshoot `o` has no upper bound in the demand row. The rest of the switch gap is inherent:
  the LP follows the pace target across many days and pays a fraction of a day for each; a whole plan
  must choose between pace and fewer days.
- **Shortfall and overshoot (January only).** 2,700 of it is one task. A prerequisite whose hours are
  all pinned Dec 13–19 counts as "done" only after its last pin, so the MIP plans **6.75 h of overshoot
  on it on Dec 11–12** (100 a quarter hour). That makes it "done" by Dec 13, so its two followers
  (essential, 0.5 h each) fit before their deadline. That's cheaper than their shortfall, but it's
  fake work in the plan. **Worth fixing in the model, separately from speed:** for example, a
  prerequisite whose remaining hours are all pinned could count as done at its last pin when compile
  cuts its followers' windows, or overshoot on work others wait on could be capped. Either is the
  user's call. The other 2,000 is two tasks a quarter hour short that the LP fits with fractional
  sessions.
- Fractional pace targets add little (13 units on `long`); x itself is fractional in only 114 of
  2,359 cells.

## 4. Options measured

Interleaved runs, median of 3–5. "Objective" is priced in the model the app solves (integers fixed,
the rest as an LP).

| option | long | jan24 | mar31c | verdict |
|---|---|---|---|---|
| **the app today** (`schedule()`, relax-and-fix / its fallback; `app.ts`) | 1.25 s | 1.88 s | 1.72 s | baseline; 77–171 ms of it is outside the solver |
| MIP, whole model | 1.42 s | 1.72 s | 3.41 s | |
| tight big-M (U ≤ the task's remaining max demand, never under its minimum session; not for work others wait on) | 1.55 s vs 1.91 s (−19%), obj −9 | 2.46 vs 2.82 s (−13%), obj −22 | 2.18 vs 2.78 s (−22%), obj −10 | **take it**: small, valid, slightly better plans |
| integer pace targets | +5% | −4% | +86% | no |
| tight big-M + integer targets | −3% | −17% | −34% | about tight alone; integer targets on their own don't help, so the big-M is what counts |
| x continuous, only switches whole | −9% | +29% | | no: and its plan, rounded, costs 44–48 k |
| MIP started from the heuristic's plan | no reliable change (loaded machine) | | | no: see §2 |
| HiGHS options | | | | not redone: 11 settings, none over 20% (planning/native README §3) |
| **heuristic** (`heur-bench.ts`) | **92 ms**, +39 | **117 ms**, +3,116 | **74 ms**, +12,092 | see §5 |

**A first invalid try, kept as a warning:** capping U for *every* task removed the January overshoot
plan (objective 21,550 against 6,406). Work that others wait on may take more than its estimate to
count as done earlier, so it must keep its U (`lp.ts` `remaining`).

**Not prototyped, and why:**
- *LP first, then a small MIP per day:* given each task's hours per day there is nothing left to decide
  per day (sessions are just x > 0; clock times are L2's). Days aren't independent either, because the
  demand and weekly-pace rows run across them. The independent pieces are tasks, not days, and that is
  what the heuristic uses.
- *Min-cost flow:* the unpaid tier is a transportation problem, but the LP already solves it in
  130–300 ms, and minimum sessions and after-links make it integer. The time is in the switches.
- *Symmetry removal:* HiGHS's symmetry detection was tried before, with no gain. Tasks differ in
  windows and targets, so there's little exact symmetry.
- *Incremental re-plan:* this falls out of the heuristic (start from the last plan, §5) and needs no
  model change.

## 5. The heuristic (`heur.ts`)

It reads the LP text, so it prices plans exactly as the MIP does and can't drift from the model. In the
app it would read a structured form of the same model (§7).

1. **A DP per task.** States are cumulative quanta over the task's days and far cells. Each day offers
   0 or a session from max(minimum, floor) to min(U, room left, gate). It covers the daily pace, day
   cost, stability and spare terms; the weekly pace rows at week ends; and the demand row's shortfall,
   shrink, extra and overshoot at the end. After-links are gates (a follower only on days its
   prerequisites are done) and lower bounds on the cumulative (a prerequisite must be done before its
   followers' days). This is exact for one task given the others.
2. **Construct:** by shortfall weight, then the earliest last day, each task after its prerequisites.
3. **Coordinate descent:** re-plan each task alone with the others fixed. This is never worse. The
   objective is separable by task (capacity, pools and links carry no cost), so the sum of the DP costs
   is the objective.
4. **Moves**, each kept only if the total drops:
   - *rival swap:* a task with unpaid work and one using its days, re-planned in the other order;
   - *bump:* a task (or chain) may take room from no-more-important work at 50 a quarter hour; the
     displaced tasks, only as many as cover the overdraw, are re-planned and swapped;
   - *chain:* a prerequisite with its ancestors and followers, followers first, each unplanned member
     counting as done, so a prerequisite can be made to hurry (this finds the January overshoot);
   - *congestion prices:* if work is left unpaid, a second construct prices its days for everyone else.
5. **Start from the last plan:** each task keeps its old plan where it still fits; the rest go through
   steps 2–4.

**Cold, against the MIP** (`heur-bench.ts`, median of 5; the times include 20–60 ms of reading the LP
text):

| | MIP whole | heuristic | objective vs MIP | unpaid (MIP / heuristic) | the rest (MIP / heuristic) |
|---|---|---|---|---|---|
| long | 1,424 ms | 92 ms | **+39** (inside the gap of 45) | same | 1,188 / 1,227 |
| jan24 | 1,724 ms | 117 ms | +3,116 | 4,700 / 7,700 | 1,707 / 1,823 |
| mar31c | 3,414 ms | 74 ms | +12,092 | 4,700 / 16,700 | 1,835 / 1,927 |

On the January draft the heuristic avoids the MIP's 6.75 h of fake overshoot only partly, and loses
quarter hours where three tasks would have to move together.

**After an edit** (`edits.ts` → `edits.tsv`). The MIP is solved from scratch, as the app does. The
heuristic starts from the MIP's plan before the edit, as it would once the background solve has
finished. "Hours moved" is how much of the plan lands on other task-days than before the edit.

| case | edit | MIP | heuristic from the last plan | objective vs MIP | hours moved: MIP / heuristic |
|---|---|---|---|---|---|
| long | +2 h on a task | 1,389 ms | 110 ms | −3 | 0 / 1.5 |
| long | a day off | 1,618 ms | 41 ms | +75 | 62 / 47 |
| long | a new 3 h task | 1,665 ms | 38 ms | +21 | 28 / 6 |
| long | a deadline 4 days earlier | 1,370 ms | 66 ms | +27 | 44 / 20 |
| jan24 | +2 h on a task¹ | 1,812 ms | 37 ms | −9 | 0 / 4 |
| jan24 | a day off | 4,462 ms | 54 ms | +55 | 69 / 46 |
| jan24 | a new 3 h task | 2,091 ms | 59 ms | +3,007 | 42 / 9 |
| jan24 | a deadline 4 days earlier | 1,581 ms | 86 ms | +5,015 | 43 / 11 |
| mar31c | +2 h on a task¹ | 2,318 ms | 31 ms | −3 | 0 / 1.5 |
| mar31c | a day off | 3,216 ms | 41 ms | +42 | 65 / 54 |
| mar31c | a new 3 h task | 2,738 ms | 41 ms | +3,005 | 48 / 9 |
| mar31c | a deadline 4 days earlier | 3,179 ms | 41 ms | +3,011 | 39 / 11 |

¹ The task the edit picks had no effect on the January plan; the row is a "nothing changed" check.

- **8-week fixture:** every edit lands within +75, about the MIP's own stopping rule, 13–44× faster.
- **January draft:** within +55 on 4 of 8 edits; on the other 4, 3–5 quarter hours of priority-1
  work more unpaid.
- **It moves less.** After a real edit the MIP's new plan puts 28–69 h on other task-days (it picks
  another of many equal plans); the heuristic moves 6–54 h. That's a stability gain the app gets for
  free.

## 6. Recommendation and expected latency

**Plan now, refine in the background:**
1. In the worker, on every re-plan that changes the model, run compile → model → the heuristic, starting
   from the plan on screen → layout and explain. Post that plan.
2. Then run the MIP as today (same options, the tight big-M), with the heuristic's plan as its start
   (free, and it makes the time-limit case safe: warm-start.md saw that help at the limit). Post its
   plan only if it leaves less work unpaid. A pure rearrangement isn't worth moving the user's plan for:
   the MIP's own re-solves rearrange 28–69 h.
3. The next edit starts from whatever plan is on screen. When the MIP finished, that is the MIP's.

| | today, edit → plan | proposed: edit → first plan | proposed: refined plan (when it differs) |
|---|---|---|---|
| 8 weeks | 1.25 s | ~0.15–0.2 s (outside-solver ~80 ms + heuristic 30–110 ms) | none needed |
| January Jan 24 | 1.9 s | ~0.15–0.25 s | ~2–4.5 s later, on ~half of the edits |
| January Mar 31, coarse | 1.7 s | ~0.2–0.3 s (outside-solver ~170 ms) | ~3–4 s later, on ~half of the edits |
| phone | up to its 4 s limit on long plans (TODO: Feb 28 / Mar 31 take 3.3–3.6 s of it on the laptop) | estimate: 2–3× the Node figures, under 1 s | as today, but never blocking |

Node numbers; the browser worker was within ±30% of Node before (planning/replan-perf.md). The LP text
also stays off the critical path: it's built only for the background MIP.

**What it doesn't change:** the worst case of the MIP itself. With the plan already on screen,
though, a MIP that runs out of time costs nothing visible. The approximate-plan fallback
(`relaxed()`) becomes unnecessary: the heuristic's plan is always a real plan, with whole sessions,
minimums and order kept.

## 7. Implementation plan

Order matters: the IR comes first, because model.ts, coarse.ts, lazy.ts and schedule.ts are being changed by
another task.

1. **A structured model next to the LP text** (`model.ts`): buildModel already knows every number
   the heuristic reads back from the text (U, minimum, targets, costs, week ends, demand tiers, gates,
   pools, far cells). Emit them as arrays (the "IR") and build the LP text from the same values, so the
   two can't drift. This removes the 20–60 ms of parsing. Test: the LP text is byte-identical before
   and after.
2. **core/heuristic.ts** from `planning/speed/heur.ts` on the IR, with the row families these cases
   didn't have:
   - review rows: a second cumulative only over review days, or the review shortfall priced at the
     end from the same state when review days are a suffix of the window;
   - weekly totals: reset the state at each week's end, with that week's demand tiers;
   - spread: add "days since the last session" to the state (≤ N);
   - elastic share/fill tasks: no demand row, which already works.

   Tests: on every example and both fixtures the plan is feasible in the MIP (fix its integers, solve
   the LP: Optimal), and on `long` it's within the absolute gap of the MIP.
3. **Worker pipeline** (`engine.worker.ts`, `use-planner.ts`, schedule.ts): `schedule()` returns the
   heuristic's Schedule. A second message brings the MIP's, when it leaves less unpaid. Keep the
   cancel-on-edit behaviour: an edit cancels the background MIP, never the heuristic. UI: a quiet
   "refining…" mark while the MIP runs. The LP cache still answers unchanged models.
4. **Tight big-M** in buildModel: `U = max(min(U, remaining max demand), min(minimum, U), floor)` for
   fixed tasks without weekly totals that nothing waits on. Test: the same objective at optimality on
   the fixtures (it was equal or lower in every run here).
5. **The overshoot artifact** (§3): decide with the user how a prerequisite with only pinned hours left
   counts as done; then the January draft's 6.75 h of fake work goes, and both solvers get easier.
6. **Measure in the app** (`scripts/profile-app.mjs --edits`, desktop and phone), and add the
   heuristic's time and its objective against the MIP to `perf:check`.

The desktop's "shed" engine and the native backends are unaffected: they're the background MIP.

## 8. Built: Instant plan (19 Dec 2026, branch `t3/instant-heuristic-planning-1`)

§7's items 1–3 and 6 are in the app; item 4 (tight big-M) and 5 (pinned prerequisites) were done on main before.
- `model.ts`: the model as data (`ModelIR`: rows, bounds, objective) next to the LP text, which is printed from it.
- `core/heuristic.ts`: §5's heuristic on the IR, with every row family the model emits: review rows and spread in
  the DP's state, weekly totals as runs, commute pools, after-links, minimum sessions, max per day, far cells with
  the rows inside them and summed occurrences' parts, fixed/pinned hours. `checkModel` checks a plan against every
  row, bound and whole number; a plan that breaks one (never seen) or a shape it doesn't know makes it decline,
  and the app waits for the solver as before.
- `schedule.ts`: `scheduleStaged()`: the heuristic's plan from the plan on screen (`startPlan`), then `refine()`
  solves as `schedule()` does. The solver's plan replaces the quick one only when it leaves less work unpaid, or the
  same and is better by more than both twice the stop gap and the price of the hours it moves where a plan was
  accepted (`refineWins`, WEIGHTS.stability a quarter hour). A model decided before is answered at once (`PlanMemo`).
- Worker and client: two messages (first, then the solver's plan or "keep"); an edit while refining stops that
  worker at once and the warm spare plans the edit. Planner: the quick plan shows, "refining…" in the status bar
  (not a live region); Accept while refining is recorded with the final plan (as pressed when the quick plan stays
  or a newer change stops the refinement). Plan settings → Horizon → "Instant plan" (this device, on by default),
  palette "Instant plan: on / off".

**Feasibility** (`heur-check.ts`, `src/core/heuristic.test.ts`): on every example (day by day and far days by
week), both fixtures and the January draft at Jan 24, Jan 31 and Mar 31, the heuristic's plan is one HiGHS accepts
with its whole numbers fixed (same objective).

**Quality, cold** (heuristic − MIP objective; unpaid in model units, 1,000 = a priority-1 quarter hour):

| case | heuristic | MIP | objective over the MIP | unpaid heuristic / MIP |
|---|---|---|---|---|
| examples (8, both ways) | 1–37 ms | 15–1,300 ms | 0–57 (stop gap 8–13) | equal |
| real-run fixture | 84 ms | 104 ms | 3,019 | 45,000 / 42,000 |
| 8-week fixture, by week | 68 ms | 2.5 s | 51 (gap 45) | equal |
| January Jan 24 / Jan 31, by week | 63–172 ms | 2.3–2.6 s | 138–145 | equal |
| January Mar 31, by week | 192 ms | 3.1 s | 1,153 | 4,000 / 3,000 |

**After edits, the staged re-plan** (`staged.ts` → `staged.tsv`: none, +2 h, a day off, a new 3 h task, a deadline
4 days earlier; each from the plan before): the solver's plan replaced the quick one on 6 of 45 edits, every time
for less unpaid work (Mar 31: all 5, one quarter hour; overload: a new task, 0.7 h). It moved 2.5–57 h when it did
(Mar 31: 2.5 h twice, ~50 h three times). Where unpaid was equal it was 35–240 units better, never enough to move
the 14–73 h it would have moved (Jan 24/31: ~100 units for ~60 h).

**In the app** (headless Chrome, `scripts/profile-app.mjs --only newTask`, today Dec 11 15:00 via `--now`, a new 3 h
task due in 9 days, median of 5, quiet laptop; "since edit" includes the app's 150 ms debounce):

| plan | today (Instant off): edit → plan | Instant on: edit → first plan | → final plan |
|---|---|---|---|
| 8-week fixture | 1.11 s | 0.28 s | 1.22 s (kept) |
| January, Jan 24 | 1.29 s | 0.29 s | 1.44 s (kept) |
| January, Jan 31 | 1.34 s | 0.28 s | 1.46 s (kept) |
| January, Mar 31 | 1.71 s | 0.43 s | 1.94 s (the solver's: less unpaid) |

- The final plan comes ~0.1–0.25 s later than today's plan (the heuristic, its layout and a second message first).
- An edit that leaves the model as it was (`estimate`'s +¼ h, on these plans) is answered by the memo: ~0.25 s
  either way.
- Found on the way: since Fast open (20f325a) `profile-app.mjs` stored a bare tree the app no longer reads, so it
  quietly profiled the example plan. Fixed (it stores the file's text, and fails if the plan didn't open).

**Left:**
- The heuristic leaves a quarter hour more unpaid on the January draft at Mar 31 and 0.75 h on the real-run fixture;
  there the swap moves up to ~50 h about 1.5 s after the quick plan. Closing it (a repair move for the last short
  quarter hours, or pricing the squeezed cells better) removes most swaps.
- The 150 ms debounce is now half of edit → first plan; with Instant on it could be shorter.
- The MIP isn't started from the heuristic's plan (§6 item 2): warm-start.md saw no speed-up, only a better plan at
  the time limit; worth it for the fallback solve.
- Not run in the desktop app (native engines get the same LP text, so they are the background MIP) or on a phone.

## Scripts

| script | what |
|---|---|
| `cases.ts` | the models, built as schedule() builds them |
| `shape.ts` | §1's counts, the big-M against remaining demand |
| `timeline.ts` | §2: HiGHS's log reduced to presolve, root rounds and incumbents |
| `decompose.ts` | §3: LP and MIP objective by term |
| `overshoot.ts` | which tasks the MIP overshoots or leaves short (ids only) |
| `lp.ts`, `parse.ts` | LP text tools: reformulations, fixing integers, reading it back |
| `reform.ts` | §4: reformulations, solved and priced in the original model |
| `heur.ts`, `heur-bench.ts` | §5: the heuristic, cold against the MIP |
| `edits.ts`, `edits.tsv` | §5: re-plans after edits, from the last plan |
| `hybrid.ts` | the MIP started from the heuristic's plan |
| `app.ts` | the app's `schedule()` today, per case |
| `models.ts`, `heur-check.ts` | §8: every model (examples, fixtures, the January draft); the core heuristic's feasibility and objective against the MIP |
| `staged.ts`, `staged.tsv` | §8: the app's staged re-plan per edit: first-plan time, refinement, swaps, hours moved |

`HEUR_TRACE=1` prints the heuristic's moves. The January draft's path is `JAN` or the default in
`cases.ts`; no script prints its task names.
