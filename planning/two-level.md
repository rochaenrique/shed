# Two-level horizon: a detailed near window, coarse far cells (prototype, 17 Dec 2026)

Branch `t3/two-level-horizon`. Code: `src/core/coarse.ts` (layout of the far cells, spread back to days),
`model.ts` (`buildModel(plan, { coarse })`), `schedule.ts` (`schedule(…, { coarse })`), tests in
`src/core/coarse.test.ts`. **Off unless `schedule()` gets `coarse`:** the app, the worker and the MCP
server don't pass it, so nothing changes for them. With it off, `buildModel` writes the same LP as before
(tested).

Scripts (planning/two-level/): `measure.ts` (time, size, quality per end and variant), `compare.ts`
(how much the near window moves between plans), `fallback.ts` (relax-and-fix), `size.ts` (what the
far part adds), `hlog.ts` (HiGHS's log for one model). Data: the January draft
(`january-draft.shed.json`, the plan with its log; today = Dec 11 15:00), its end moved.

## The model

- **Near:** from the plan's start to `nearEnd`, day by day, exactly as today (session and "day used"
  switches, min sessions, spread, commutes, after-links).
- **Where near ends:** `near: "deadline"`: the latest deadline among the plan's own work (not
  generated tasks: ids with `@`), at least 14 days from today; or `near: n`: n days from today. Either
  way rounded up to a Sunday, so far cells are whole weeks.
- **Far cells:** calendar weeks (Mon–Sun); from `monthAfterWeeks` (default 13 weeks, ~3 months) on,
  runs of four weeks.
  - Per task and cell: one continuous amount, between its fixed hours there and fixed + the sum of its
    days' upper bounds (`spread` keeps only the roomiest 1-in-N days). No switches.
  - Per cell: one capacity row, the sum of its days' capacity.
  - The task's demand, review, weekly-total and pace rows sum its near days and its far cells. Pace
    rows sit at cell ends. Weekly totals in a four-week cell merge into one row.
  - Pace deviation, stability (the accepted plan) and spare-time terms per cell, with the same weights
    as a day.
  - **After-links:** in the near window a "done by day" switch, as today. In far cells "done" is a
    fraction in 0–1, cumulative hours over the need, and the waiting task gets at most that share of
    its cell. That keeps it linear, so there is no binary per occurrence (DESIGN §4).
- **Deadlines and starts** map to cells through each task's own days: a task due Wednesday only counts
  Mon–Wed in its bound. The cell's capacity is shared, though (see "optimistic", below).
- **Back to days** (`spreadCell`):
  - Each task's far hours are rounded to quarter hours along its cells, keeping its total.
  - Then whole sittings go to the roomiest days (tightest tasks first), within each day's capacity and
    the task's bound.
  - What's left under a sitting tops up a day the task already has.
  - Far days therefore show full dates, as asked. In every run here the spread fit: 0 h over capacity,
    0 h overflow.
- Option `relaxFix: false` solves the near window whole instead of with relax-and-fix (see below).

## Numbers

Times are the fastest of 3 runs, with the variants interleaved. The machine was shared with another
solver benchmark and Defender throughout, so absolute times are ~1.3–1.5× a quiet run. Full at Jan 24
took 2.3 s quiet and 3.2 s here. Compare within a row. TL means the 8 s time limit (the desktop's) was
reached.

**Solve time and size** (`final.tsv`):

| End | Full model | Coarse, near = deadline (Jan 24) | same, solved whole | weeks only (no 4-week cells), whole | near 4 wk (Jan 10), whole | near 10 wk (Feb 21), whole |
|---|---|---|---|---|---|---|
| Jan 24 | 3.2 s · 1,939 bin · 6,791 rows | = full (near reaches the end) | = full | = full | 5.1 s · 1,641 | = full |
| Feb 28 | **8.5 s TL** · 2,801 · 9,815 | 5.1 s · 2,005 · 7,459 | **3.7 s** | 3.8 s | 4.9 s · 1,679 | 8.5 s TL · 2,639 |
| Mar 31 | **8.8 s TL** · 3,529 · 12,404 | 5.2 s · 2,005 · 7,805 | **3.9 s** | 5.6 s | 3.6 s · 1,679 | 8.7 s TL |
| Jun 30 | **10.4 s TL** · 5,635 · 19,853 | 9.3 s TL · 2,005 · 8,667 | 9.2 s TL¹ | 6.9 s | **4.6 s** | 9.4 s TL |
| Dec 31 2027 | **12.3 s TL** · 9,889 · 34,893 | 10.6 s · 2,005 · 10,315 | **7.8 s**² | 11.5 s TL | 7.4 s | 11.7 s TL |

¹ A gap proof, not a poor plan: HiGHS finds the plan at 2.8–3.5 s (sub-MIP heuristic), then root cuts
take the rest to close a 50.6 gap against the 45 tolerance. With `mip_abs_gap` 60 it stops at 2.9 s with
the same plan. In a quieter earlier run (before a month-cell fix that moved the cells' edges) the same
case was 2.8 s Optimal. So this solve is near the tolerance's edge, and sensitive to how the cells fall.

² At Dec 2027 a third of the time is outside the solver: compile 0.6–0.7 s (1,053 tasks, 882 of them
generated), model 0.4 s, and ~2 s after the solve (the day layout of 760 days, overcommit, explain).
The solve itself is 4.7 s.

Quieter runs (`run2.tsv`, `run3.tsv`): coarse/deadline solved whole took 1.9–2.2 s at Feb 28,
2.6–3.2 s at Mar 31 and 2.8 s at Jun 30. The full model took 5.6–7.1 s at Feb 28 and hit the limit from
Mar 31 on.

**What the far part costs** (`size.ts`):
- Binaries stay at the near window's 2,005 from Feb 28 to Dec 2027: 1,592 session switches and 413
  after-switches.
- Before the far after-links were made linear, they added 132 switches at Jun 30 and 260 at Dec 2027
  (generated tasks' links), and Dec 2027 took 6.1 s instead of 3.7 s.
- Rows grow slowly: 7.5 k → 10.3 k, against 9.8 k → 34.9 k for the full model.

**Plan quality against the full model** (reference: the full model with a 120 s limit; Optimal in
19–40 s at Feb 28 and Mar 31, still timed out at Jun 30):

| End | Placed after today (h): full ref / coarse | Short (h): full ref / coarse | Task totals moved (h) |
|---|---|---|---|
| Feb 28 | 331.75 / 331.75 | 0.50 / 0.50 | 0 |
| Mar 31 | 390.75 / 392.00 | 1.75 / 0.50 | 1.25 |
| Jun 30 | 550.00 (120 s TL) / 551.25; full at 8 s: 544.50 | 1.75 / 0.50; full at 8 s: 3.50 | 1.25 |

- The 0.5 h short in every plan is two overdue tasks due by Dec 11/15. Every model leaves them.
- At Mar 31 and Jun 30 the coarse plan gives 1.25 h more to two reviews due on Wed Mar 31, the last day
  of their window. The full model can't fit them that day. The coarse cell pools the day's capacity with
  its week, and counts commute work time for every task.
- So that 1.25 h is the far model being **optimistic** about sub-week deadlines, not a better plan.

**How much the near window moves:** hours moved between plans, today → Jan 24, about 270 h planned
there (`compare.txt`; in brackets, the next 14 days):

| | Hours moved |
|---|---|
| Noise floor: full Jan 24 vs full Feb 28 | 38.75 (15.9) |
| Noise floor: full Feb 28 vs full Mar 31 | 47.50 (18.8) |
| Coarse vs full, same end, Feb 28 | 32.25 (10.5) |
| Coarse vs full, same end, Mar 31 | 38.88 (14.8) |
| Coarse Feb 28 vs coarse Dec 31 2027 | 37.25 (11.1) |
| Near 4 wk vs full, Mar 31 | 54.00 (17.5) |
| Near 10 wk vs full, Mar 31 | 43.38 (15.9) |

- The coarse plan's first six weeks differ from the full model's by less than the full model differs
  from itself when its end moves. Many plans tie, and HiGHS picks one.
- Total hours in the window are the same within 1.5 h (269.0–270.5).

## Lazy repeats and generated work (17 Dec 2026)

Branch `t3/lazy-repeat-horizon`. Code: `src/core/lazy.ts`, `compile.ts` (`compile(input, { lazy })`,
`lazyPass`, `fitAggregates`), `repeat.ts` and `generate.ts` (the cut), `coarse.ts` (`nearEndFor`,
`farCellStarts`, options `lazy` and `lookahead`). Tests: `src/core/lazy.test.ts`. Scripts:
`planning/two-level/lazy.ts` (counts, times, the near window against coarse without lazy and between
ends), `lazy-diff.ts` (what differs in the near model). Numbers: `lazy.tsv`.

**What it does.** On with `coarse` (`coarse.lazy: false` turns it off):
- Compile finds the near window first, from the plan's own work alone. The buckets step runs on the own
  work (templates at no time, no generated work) and `nearEndFor` reads them, the same rule as
  `nearEndDate`. schedule() passes that date to `coarseLayout`, so both use one boundary.
- Repeat occurrences and work from events' `generates` (series rules too) are made one by one when
  they start before the near window's end plus `lookahead` (default 7 days). That is the same work,
  with the same ids, as today.
- Later ones become one task per series and far cell, in the cell holding the occurrence's deadline.
  - Ids: `plants@~2027-03-01`, `irm@~2027-03-01#s0:Math`. They hold "@", so they never move the near
    window.
  - Each is a child of the series' parent (template, project or event group), so it inherits its
    settings.
  - Its days are the union of its occurrences' windows (finish-early applied), not every day between:
    a class's "prep the day before" stays on those days.
  - Demand: each occurrence's, rounded to quarter hours one by one, with review time and min/max
    ranges, times the count. The far cells see the hours the occurrences would have had.
  - Its shortest session is one occurrence's. Its per-day limit grows by how many of its windows
    overlap on one day.
  - A repeat group with parts becomes one task with the parts' hours. Its order inside the
    occurrence goes; far cells have no order inside a cell.
- **Always made one by one, wherever they are:** occurrences that are logged, pinned (locks, slots),
  done, skipped (dismissed: made, then removed as before), on a freed slot, or waited on by other
  work's `after`. For a repeat group, state on any of its parts counts. Their ids, and so the log,
  pins and accepted plans, work unchanged.
- **Off by default:** without `coarse`, with `coarse.lazy: false`, or when the near window covers the
  plan, compile does exactly what it did. Checked two ways:
  - every example plan, both fixtures, the January draft at Jan 24 (full model) and coarse with lazy
    off at Mar 31 give byte-identical Schedules on main and this branch;
  - `lazy.test.ts` compares the LP text.

**Numbers** (January draft; best of 5, median in brackets; quiet machine; `lazy.tsv`). Before: main's
coarse model. After: coarse with lazy, plus the layout skip (item 3). Both near = deadline (Jan 24),
solved whole.

| End | Tasks | Compile | Outside the solver | Re-plan total |
|---|---|---|---|---|
| Mar 31 | 349 → 278 (89 summed) | 58 → 60 ms | 201 → 131 ms | 2.0 s (2.0) → 2.2 s (2.3) |
| Jun 30 | 583 → 341 (152 summed) | 121 → 93 ms | 486 → 208 ms | 6.1 s (6.5) → 3.9 s (4.0) |
| Dec 31 2027 | 1,053 → 438 (249 summed) | 325 → 166 ms | 1,550 → 474 ms | 3.9 s (3.9) → 2.8 s (3.0) |

- After-links at Dec 2027: 611 → 165 (the far generated groups' links go).

- **Outside the solver at Dec 2027,** before → after:

  | Step | Before | After |
  |---|---|---|
  | compile | 325 ms | 166 ms |
  | buildModel | 196 ms | 93 ms |
  | edfCheck | 288 ms | 52 ms |
  | far spread | 155 ms | 114 ms |
  | day layout | 563 ms | 33 ms |

  The ~3 s in the table above was measured on a busy machine; quiet, it was 1.55 s.
- **The solve** is the same model near (2,005 binaries) with a smaller far part: rows 10,315 → 8,229
  at Dec 2027. Its time moves either way with the model's shape, as HiGHS takes another path:
  - Mar 31: 1.8 → 2.1 s.
  - Jun 30: 5.6 → 3.7 s. That case sits at the gap tolerance's edge (¹ above).
  - Dec 2027: 2.3 → 2.3 s.
  Lazy doesn't make the solve itself faster or slower in any reliable way. What it removes is the
  time outside the solver, and that time no longer grows with the end.
- **Compile at Mar 31 is flat:** the own-work pass (~5 ms) costs about what the 71 fewer tasks save.

**The near window:**
- **The same model, by task id.** `lazy-diff.ts` at Dec 2027: the same near buckets, days, demand,
  bounds and pace targets, and the same near rows.
- **The same plan, per task.** Hours per task in the near window (today → Jan 24) match coarse without
  lazy within 0.25 h at every end, on one review whose window crosses into the far cells. Placed
  hours and shortfall are identical (392.00 / 551.25 / 870.75 h; 0.50 h short).
- **Arranged differently by day:** 70–79 h of ~270 h. That is HiGHS picking another of many equal
  plans. Coarse without lazy moves by 79–89 h between its own ends (Mar 31 → Jun 30 → Dec 2027, solved
  whole), with the same per-task totals (0–0.5 h). Lazy moves 72–75 h between ends.

**Approximations (far cells only):**
- A summed repeat group takes its settings from the template (and above): a part's own `minSession`,
  `when`, places or `maxPerDay` don't reach it. Fine for far capacity, but worth it if a series'
  parts differ a lot.
- Occurrences' `notBefore` (after the class is over) and pick-a-day deferral don't apply to summed
  ones; both are about days near today.
- An accepted plan's hours on a far occurrence that is now summed have no pull (its id isn't in the
  plan). That fits item 6 (accept far days per cell or not at all).
- When wiring the option into the app (item 10), views must handle the summed ids (`isAggregate`):
  they're far out, so never today, but the Plan view and the task panel would show "Plants ×3, cell of
  2027-03-01". Removing one must not dismiss it as an occurrence.

## Which near window

- **The latest deadline (Jan 24 here) works best.** It gives the fastest whole solves up to Mar 31,
  the smallest moves against the full model, and binaries that don't grow with the end. On Dec 11 it
  is the same window as a fixed 6 weeks (Dec 11 + 42 days → Sun Jan 24), so 6 weeks wasn't a separate
  result here.
- **Fixed 10 weeks (Feb 21) is too long** for this plan: 2,639 binaries, and the time limit from
  Feb 28 on.
- **Fixed 4 weeks (Jan 10) isn't faster up to Mar 31** despite 18% fewer binaries. The hard part is the
  first weeks (exams, trips), not the length. Its cut falls inside the exam period, so it moves the near
  plan more (54 h). It was the steadiest at Jun 30 and Dec 2027 (4.6 / 7.4 s).
- The rule needs a cap as a guard: a plan with a deadline months out would make the whole plan near.
  Suggested: latest deadline, at most ~8 weeks, at least 2.

## Relax-and-fix on this plan: it never helps (pre-existing, not the prototype's)

- Today, plans of 42+ days solve the fractional model, lock the zero switches, then solve that. They
  fall back to the whole model when the locked plan leaves more unpaid work than the fractional one.
- On the January draft with its log, the whole model's best plan is 0.5 h short (the two overdue
  tasks). The fractional plan is 0 short. So the locked plan (4 quanta short) always fails the test.
- Every long re-plan then pays the fractional and locked solves (~1–1.6 s) and then the whole model,
  in the full model too: at Jan 24, 77 + 665 ms wasted before a 2.0 s whole solve.
- Locking only 1, 3, 7 or 14+ days out doesn't help either: the locked plans come out 1–2 quanta short
  elsewhere.
- perf:check's 8-week fixture has no log, so it never shows this.
- In coarse mode, solving the near window whole saves that time: `relaxFix: false`, the "whole"
  columns. A fairer test for the fallback would be worth a look: for example, allow the fractional
  plan's unpaid rounded up per task.

## Verdict

**Keep it.** With weeks and four-week cells beyond the latest deadline, the plan's length stops
mattering to the solver:
- binaries stay at the near window's;
- the solve stays at about the near window's own cost (2–4 s quiet) from Feb 28 to Dec 2027;
- the near plan stays within the full model's own variation.

The full model reaches the 8 s limit from about Mar 31 (Feb 28 on a busy machine), and its timed-out
plans are worse: at Jun 30, 6.75 h less placed and 3 h more short.

Set up for it:
- near = latest own deadline, capped;
- solve the near window whole, not with relax-and-fix;
- linear order in the far cells;
- four-week cells from ~3 months (weeks-only was slower at Mar 31 and Dec 2027).

What it doesn't fix: the near window itself. 6 weeks of exams is 2,000 binaries and 2–3 s, which is
today's January cost. That is the next limit, and the stop gap (¹) is the cheapest lever there.

## What's needed to productionize

1. ~~**Lazy repeats and generated work.**~~ Done (17 Dec 2026, branch `t3/lazy-repeat-horizon`):
   see "Lazy repeats and generated work" below.
2. **Compile from today.** Days before today are fixed from the log (`settledBefore`) but still built,
   laid out and modelled. Start compile at today, and read the past from the log for Review and stats.
3. **Post-processing by range.** ~2 s at Dec 2027 is the day layout and summaries for 760 days. Lay out
   the near window (and what's on screen); lay out far days on demand.
   - Partly done (17 Dec 2026): the day layout skipped no task. It built a cell (pins, places, the
     avoid list) for each of the 1,053 tasks on each of 760 days, though only tasks with time that
     day get placed. It now skips the others, with the same output. Dec 2027 (coarse): 563 → 33 ms.
     That also helps the full model and today's plans.
   - Left: far days are still laid out in full (33 ms at Dec 2027 now, so not urgent). The
     summaries, capacity and travel warnings still run for every day: ~100 ms at Dec 2027, mostly
     `compileCapacity` and `travelWarnings`. Compile from today (item 2) and by range would cut it.
4. **Sub-week deadlines inside a cell.** Shared cell capacity is optimistic for tasks due mid-week
   (seen: 1.25 h). Add a prefix-capacity row per distinct deadline inside a cell (EDF within the cell),
   or split cells at deadlines that have demand. Commute work time in far cells is also counted for
   every task today.
5. **A stable boundary.** `nearEnd` jumps by weeks when the last deadline passes or a new one is added,
   which changes which days are detailed. Move it only forward and on Mondays, or with some hysteresis,
   so re-plans don't flip days between levels.
6. **The accepted plan and "changes since accepted".** Far days' per-day hours come from the spread,
   not the solver. Accept them per cell (or not at all), and leave far days out of the per-day diff.
7. **Display.** Far tasks show full dates for now, as decided. Their days are a spread, so mark far
   days as approximate, or later show "~3 h, week of Mar 8".
8. **The stop rule.** On the coarse models the plan is found at ~3 s and the rest is the gap proof (¹).
   Options:
   - an `absGap` allowance for far cells (their pace terms are LP and need no proof);
   - a work limit after the first good plan;
   - the 45 cap revisited with the user (it bounds how much an accepted plan may move for nothing).
9. **Relax-and-fix's fallback test** (above): today it wastes ~1–1.5 s on every long re-plan of this plan.
10. **Wiring:**
    - the option through `engine.worker.ts` (`req.solve` today) and the MCP;
    - the plan's end becomes rolling (today + 2 years), per "Longer plans" item 2;
    - `edfCheck` and overcommit already work per day and stay valid;
    - the LP cache keys on the LP text, so far cells need nothing.
11. **Tests to add when it ships:** a long plan with the flag in perf:check (Dec 2027 under ~4 s
    quiet), and a re-plan with today moved by a day, checking the boundary and the near days' stability.
