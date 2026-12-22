# TODO

Only work that isn't done yet. What was built, and why, is in DESIGN.md and the git history (this file held the full record of rounds 1–5 until 5 Dec 2026; see the commit before "TODO: only open work").

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Work plan (agreed 10 Dec 2026)

The order, and why: each phase makes the next cheaper or safer. Sections below hold the detail.

**Built 22 Dec 2026, waiting for the user's test on the desktop:** all of the smaller things below, tested on screen ("Found by testing the built steps on screen" has what's left and to decide); the leftovers (find in every view, the Tasks view, a task's fields by command, where a repeating task stops); the rolling horizon's open items (scrolling calendar, Review over any dates, far weeks as amounts, groups waiting on a missed occurrence). Next: task state consistency.

**Current focus (21 Dec 2026): the smaller things, in one run.** The 20 Dec bugs, cheap polish, date references and time maths, event-generated tasks, repeat patterns, the page structure, and phase 8b (keyboard-first views). Section "Current focus: the smaller things" below has the order. **Parked until they are done (user, 21 Dec 2026):** the bigger things: the rolling horizon (its remaining items), task state consistency, Review as insight, the web revamp, phases 9, 10 and 12.

The smaller things, 1. ~~**A rename doesn't re-plan**~~ (done 21 Dec 2026, core/relabel.ts): renaming an event, or a task that is a part with no parts of its own and no repeat, shows the new name by patching the plan on screen (no compile, no solve, no "solving…"); it plans as before when the name could matter (a routine following it by a match text, work generated from it, a project, the old name inside a warning); tests in relabel.test.ts and e2e/rename-no-replan.spec.ts.

1. ~~**Daily-use fixes**~~ (done 10 Dec 2026): the palette and Move to… anchored near the top; going to a repeating event opens it in Schedule → Routine; reminders open their panel on click in Today and Peek; Peek as an ordered timeline with a day bar; Esc in the palette's actions goes back to the search you had.
2. ~~**Tests and CI**~~ (done 10 Dec 2026): component tests, Playwright E2E, `perf:check` and E2E in CI; what's left is below.
3. ~~**Keyboard first**~~ (first round done 10 Dec 2026): one selected task across views, commands on it with keys, F2 Rename, single letters, Ctrl+Shift+P; the leftovers were done in phase 6.
4. ~~**Today's plan holds up**~~ (done 10 Dec 2026): the accepted day kept only if that isn't worse (packed layout tried too; Thu 10 Dec: 2h30 outside → 15m); work past midnight reads "23:30–00:45 next day"; the setting "Today's plan changes" (when it fits better / ask me first / never / always, plus "freely before the day starts") next to Accept, with "Re-plan today to fit this?"; tests for all of it and the time range E2E. "Outside work time" is "freely before the day starts": before the day's first free time, nothing of it has begun.
5. ~~**"Work during it" at part capacity**~~ (done 10 Dec 2026): `freeShare` / `freeMinutes` on an event change, counted in compile; the button opens 25/50/75%/All or a length, the last choice per event shows as one press ("50% during Lunch"); "Lunch · working 30m" in Today and the calendar; typed as "work during Lunch at 50%", "work 30m during Lunch" in quick add and the palette (>), and "Lunch Dec 10 work 50%" in Schedule.
6. ~~**Before the revamp, the small ones**~~ (done 10 Dec 2026): commands for the current block (done, partly, skipped, fix its time: Today's focus block; Shift+D/P/S/T) and for the task's status and "deadline a week from today" (N, I, L, X, W); Tab on an event in the palette (cancel, move, work during, back to normal, its hours every week, with a typed time or amount); commands that take an argument ("Change today's hours…", "Hours on a day…", "Go to project…", "Work during an event…"); the `WorkRow` test, which found that the React Compiler skipped Projects' panel and the task tree (a ref written during render, and a `for` update it can't compile), so every row re-rendered on every edit: both fixed, and component tests now run the compiler as the build does. The date panel's wording was already done.
7. ~~**Keyboard control everywhere, and text editing keys**~~ (done 12 Dec 2026): modes in the keymap and the Vim preset, chords, the mark as a setting; every grid, the graph, the calendar's time range, the task panel's buttons and every list by keys; one more task by keys, nest / un-nest and the palette's list for several. Section below.
8. ~~**UI revamp: simpler and consistent**~~ (built 12–13 Dec 2026: panels, layouts, Selection, the dark restyle; the moving keys everywhere 14 Dec, committed 16 Dec): what's left of it is phase 8b. Section below.
8b. **Keyboard-first views and consistent selection** (user, 16 Dec 2026; part of the current focus, step 7). Section below. In three rounds:
   1. **Bugs and small fixes** (mostly done 17 Dec 2026): ~~"work during" turning a chosen 30m into a fixed 45m slot~~ (only the chosen amount of the event is open now, from when the work starts); ~~Browse's Tab-to-actions on generated tasks and events~~ (and on a folded series); ~~the routine's card shown twice after a range edit~~ (two siblings shared a React key; its E2E runs again); ~~the picker's time words in any case~~ (also "in one hour", "next 15 minutes", "Evening"); ~~"1h 30m" in the small task preview~~ (Peek: "1h30 left", as Today); ~~undo and redo restoring the plan~~ (the plan shown for each state comes back, not one re-planned from a later "now"). Editing the slot on now: dropped (not reproducible; in core a range or Fix time on the block on now keeps its start and edits again). ~~Space-insensitive time entry (`20 30` → `20:30`)~~ (done in step 3).
   2. ~~**Selection and views**~~ (built 22 Dec 2026, waiting for the user's test; DESIGN §8.2): the selected task as the reference in Plan and Today, scrolled into view; one detail view per kind (task, event, range); keys for a panel's tabs 1–4; no name boxes in the Plan tree (F2 renames); range creation in Today with a before/after diff; search scoped to the current view.
   3. ~~**Layout and model**~~ (built 22 Dec 2026, waiting for the user's test): the Week view refresh; adjacent sessions of the same task as one block; task colours from their project; a few minutes' grace around now.
   - **Waiting on the user's decisions, not on code:** task state consistency (one "overdue", inbox and backlog, dropped and done, one Skip) and Review as insight (a proposal to agree on). Both sections below.
   - **After the smaller things (current focus):** back to the rolling horizon (its open items), then task state consistency, Review as insight, the web revamp (web branch / phone UI), pomodoro, the solver GPU spike, event-linked deadlines, Review capacity by planning stage, then phases 9, 10 and 12.
9. **Separate the app logic, the engine and the UI** (user, 12 Dec 2026): three layers with one-way imports, so another UI can sit on the same app. Section below.
10. **Small revolutions: native UI experiments** (user, 12 Dec 2026): a raddbg-style immediate-mode UI (copied), GPUI (Zed's), Clay (C layout), on raddbg's Windows backend, SDL, or GPUI's own. Section below.
11. ~~**Before more days**~~ (phases A–D done 11 Dec 2026): what's left is the rolling horizon (the current focus, above) and moving the user's real plan (the user's to do).
12. **The landing page** (needs the new look and installers built by CI on a tag; with it, the desktop build in CI and the import/export and big-plan E2E).
- ~~**Solver speed**~~ (done 12 Dec 2026, shed-solver repo and app `main`): native HiGHS and shed's own solver in the desktop app, swappable with WASM in Desktop settings; shed's own is the default. Racing on several cores is parked. "Native code on the desktop", item 8.

Later, as they come up: sync's `bad piece id` fix, clean-and-override error recovery, plan switcher and devices list (emails wait for a sending domain); desktop icons and CSP (signing and updater only when shipping to others); planner features (reserve days, deadline at a time of day and ICS import first); quick capture's undo toast and "where it would land".

## Current focus: the smaller things (agreed 21 Dec 2026)

The user's order. Each step is finished (built, tested, committed) before the next; the sections named hold the detail. When the whole list is done, return to the rolling horizon below and the other bigger things.

1. ~~**The 20 Dec bugs**~~ (built and merged 21 Dec 2026, waiting for the user's test; left: a chain whose parts share one open window still shows a plainer slow-plan notice, since turning it into dates would change the plan; the slow layout switch is fixed too, see below) ("Next: the 20 Dec 2026 dump" → Bugs):
   - the slow-plan notice, and rewriting "after" links into dates where the plan stays the same;
   - the stray box on the routine calendar (look at the same cause as "a range's edit leaves a second card");
   - renaming an event re-plans;
   - events with a time and a length that are hard to see (goes with marker events, step 3's neighbour);
   - the graph jumping when something changes (also in phase 8b's "Graph layout changes");
   - **switching layouts is slow** (added 21 Dec 2026): the delay after the button or key should go; instant, crisp, with a timing check.
2. ~~**Cheap polish**~~ (built and merged 21 Dec 2026, waiting for the user's test) (same section → Plan tab and the tree, Routine): the tree's open state kept; the task's full path; "show done" off by default, with a done style in the graph; the graph following the selection; the duplicate pencil / sliders button; choosing what the routine calendar shows; marker events; removing the study-plan UI (check which plans use `study:` first).
3. ~~**Date references and time maths**~~ (built and merged 21 Dec 2026, waiting for the user's test; src/core/expression.ts, date-ref.ts, DESIGN §3.8; left: `this event` has no caller, no palette catalog command, deleting a referenced marker/task keeps the ref with a warning) (one expression reader): markers, events and tasks as date references ("the day before Exam", "that task + 1 week"); `30m * 5`, `2h + 15m` in the time and length fields (with the space-insensitive time entry, `20 30` → `20:30`). Batch create stays parked until this exists.
3b. ~~**Events, markers and reminders belong to a project** (user, 21 Dec 2026; nice to have, for organisation): see "Dates from other things" below. Goes with step 3: a project's exam event is the natural target of a date reference.~~ (built and merged 21 Dec 2026)
3c. ~~**Search events by category and date** (user, 21 Dec 2026): "first exam", "first exam in January", "exams in the second week of January", "exams after I return". See "Dates from other things" below; it extends the search language and uses the same date reader as step 3.~~ (built and merged 21 Dec 2026)
4. ~~**Event-generated tasks:** an event generates a task (name, length, offset from its start or end), e.g. "Pack" before a trip.~~ (built and merged 21 Dec 2026)
5. ~~**Repeat patterns that aren't a week** (a cycle of N days, each with its own event or length), and conditional colour.~~ (built and merged 21 Dec 2026)
6. ~~**Page structure**~~ (built 21 Dec 2026, waiting for the user's test; DESIGN §8.1; left: no tutorial steps for the list views) (the 20 Dec "Pages and panels" and "rethink how the pages fit together"): Setup's Week and Calendar as one panel with two modes; events, markers and changes, the plan text, and Routine each their own view with a real lister; Review from the status bar opens a Review view.
6b. ~~**Search in the view, and the Calendar split**~~ (user, 22 Dec 2026; built 22 Dec 2026, waiting for the user's test; DESIGN §8.1, §8.2): "Find in this view" puts the keys in the Routine view's own search box, also from the palette; it works in Tasks (nothing listened there); clicking in a view focuses its panel (panel commands could go to another one); the Calendar's week is a view of its own, **Weekly routine**, and Calendar keeps Days / One week. The list of routines is called **Routines**.
7. ~~**Phase 8b, keyboard-first views**~~ (rounds 2 and 3 built 22 Dec 2026, waiting for the user's test) (section "Next: keyboard-first views and consistent selection"; round 1 is mostly done): round 2 (selection and views), then round 3 (layout and model). Steps 1–6 touch the same views, so fold their overlaps in here instead of building twice.
8. ~~**Events across days**~~ (night flights; built 22 Dec 2026, waiting for the user's test; DESIGN §8.1): an event on one date may end on a later one (`endDay`, up to 14 days); it is laid out as one part per day on compile, and stays one occurrence everywhere else. In the event's editor ("on" a day after the end), as text (`2026-12-12 22:00-05:00+1 travel: Flight`), in the Calendar's box (`Dec 12 22:00-05:00 Flight`).
   - The phone version (`web`) takes and shows them since 22 Dec 2026. A desktop build from before this still drops versions that have one: update every device before using it.
   - Not done: repeating events across days (a night shift every week); time zones on events (each day's part is that day's clock).

## Parked until the smaller things are done: a longer time range (rolling horizon)

**Goal** (17 Dec 2026): plan months to about 2 years ahead without choosing an end. The end becomes today + 2 years, moving with the date.

**Main blocker: solver speed.** The details are in the three sections below.
- Node, the January draft with its end moved (11 Dec 2026, before relax-and-fix and shed's own solver): Dec 19 0.22 s · Jan 24 1.8 s · Feb 28 2.7 s · Mar 31 5.6 s.
- The time limits are 8 s on desktop and 4 s on the phone.
- The time is presolve plus the root's cuts and heuristics.
- Native HiGHS is not faster than WASM.
- Warm start: highs-js 1.16 does have `setSolution`; measured 18 Dec 2026, no speed-up (planning/warm-start.md).
- A near/coarse split that only dropped the far days' switches was tried and not kept. It needs the real two-level model, where the far days' rows go too.

**Decided (user, 17 Dec 2026):**
- The detailed near window reaches the latest deadline among active work. Try that first; settle for a shorter fixed window only if speed forces it.
- ~~A far task still shows its full dates for now. A cleaner "~3h in March" view comes later.~~ (22 Dec 2026, item 3 below)
- Undecided: how to stop the near window crowding out far demand. See once it's prototyped.

**In progress (17 Dec 2026):**
- [ ] Prototype the two-level model (detailed days near, weeks or months as single cells far) and measure it on planning/jan.
  - Result:
- [x] Try HiGHS on the GPU (its PDLP solver, cuPDLP) and report. Covers "solver GPU investigation" below.
  - Result (17 Dec 2026): no help, desktop included. PDLP solves LPs only, and the LP relaxation is 0.4–3% of the MIP time; on CPU it is slower than simplex (8 weeks 40 ms simplex vs 109–292 ms PDLP). No NVIDIA GPU here (AMD 740M). planning/native/gpu/README.md.
- [x] Web research on similar problems and optimizations (rolling-horizon MIP scheduling, aggregation, decomposition, warm starts).
  - Result (17 Dec 2026): planning/horizon-research.md. Ranked: the two-level model; whole-number sessions only in the first 6–8 weeks even when deadlines are later; warm start from the last plan; re-plan only what an edit touches; show the fractional plan first. Risk: "up to the latest deadline" has no size cap (a deadline 6 months out is ~180 detailed days).
- [x] Warm start in the browser (`setSolution`), measured on the fixture and the January draft.
  - Result (18 Dec 2026): don't turn it on (planning/warm-start.md). Re-plans after an edit take the same time or longer; only an unchanged model gains, and the app's caches already answer that. Relax-and-fix's second solve locks off sessions the last plan used, so the start is thrown away; accepted starts don't shorten the proof either. One gain: at the time limit (Mar 31) it kept a real plan where cold showed the approximate one (worth trying for the fallback solve only). With the phone's 3% relative gap it handed back the old plan, a new task with no time. The code is not on main: branch `t3/measure-warm-start`.
- [x] **Check the desktop "shed" engine in a window under 768 px:** it starts from the last plan and gets the phone's 3% gap, so it may hand back a stale plan the same way (a new task getting no time). planning/warm-start.md "Correctness".
  - Result (22 Dec 2026): possible by the code: the engine always starts from its last plan, and nothing took the gap off in a narrow window. Fixed in `solveOptions` (use-planner.ts): the desktop app never gets the phone's options, whatever its width. Read and unit-tested, not reproduced with the native build.
- [x] **Relax-and-fix fixed (17 Dec 2026).** On the January draft it never passed its own check, so it spent ~1 s and then solved the whole model; at Feb 28 and Mar 31 that ran out of the 8 s (4 s on a phone, which then showed the approximate plan).
  - Two causes: it locked days that work waiting on other work needs (two tasks got no time), and the check asked for the fractional plan's own total, which no plan in quarter hours reaches.
  - Now: waiting work and the first 10 days stay unlocked; the check allows two priority-1 quarter hours (schedule.ts `solveModel`, model.ts `locks`).
  - `schedule()` on the laptop, before → after, same unpaid work as the full solve: Jan 24 3.7 → 1.6 s, Feb 28 9.1 s (timed out) → 3.4 s, Mar 31 8.9 s (timed out) → 3.5 s. The 8-week fixture is ~0.3 s slower (1.6 → 1.9 s cold).
  - Still open: on a phone, Feb 28 and Mar 31 take ~3.3–3.6 s of its 4 s even on the laptop.

**A pinned prerequisite, and a tighter big-M (done 18 Dec 2026, branch `t3/fix-prereq-pinned-hours`; planning/speed/README.md §3–4).**
- **Decided (user, 18 Dec 2026):** work others wait on counts as done only once its pinned hours have happened; what waits for it starts after that.
- The leak: nothing caps overshoot, and "done by day d" counted every hour up to d, so the plan gave a prerequisite with pins still to come extra time early (January draft: 6.75 h on Dec 11–12) to let its followers in. Now compile's earliest finish is never before a prerequisite's last day with fixed hours (marked done: waits for nothing). Followers that no longer fit are short, with "can't be finished … it waits on …".
- Big-M: a session switch's is what its task still needs (or its review hours), not the day's room; not for work others wait on or weekly totals (model.ts `sessionCaps`). Same optimum on the examples and the real-run fixture; within the stop gap, plans can differ among equals.
- Laptop, Node, the whole MIP, before → pin fix only → both (median of 9):

  | | Solve | Objective | LP gap | Unpaid |
  |---|---|---|---|---|
  | 8-week fixture | 1.15 → 1.09 → 1.05 s | 12,208,188 → …182 → …179 | 816 → 811 → 659 | same |
  | January, Jan 24 | 1.62 → 1.84 → 1.54 s | 6,407 → 21,553 → 21,545 | 5,596 → 763 → 622 | 2,000 → 20,000 |
  | January, Mar 31 coarse | 2.16 → 2.32 → 1.75 s | 9,548 → 4,717 → 4,708 | 5,582 → 763 → 630 | 5,000 → 3,000 |

- schedule() end to end (median of 5): 1.11 → 1.07 s, 1.57 → 1.36 s, 1.85 → 1.43 s. The 8-week fixture with `coarse` (near 14 days): MIP 1.6 → 1.2 s.
- Jan 24's unpaid rises because two essential 30m followers can't be done by Dec 13 and now say so. At Mar 31 it falls: the fake hours had taken the room two other tasks needed.

**Instant plan (done 19 Dec 2026, branch `t3/instant-heuristic-planning-1`; planning/speed/README.md §8).**
- A change shows a quick plan at once (core/heuristic.ts on the model as data, starting from the plan on screen); the solver refines it behind ("refining…" in the status bar) and replaces it only when it leaves less work unpaid, or is clearly better by more than the price of the hours it moves. A newer change stops the refinement. Accept while refining is recorded with the final plan.
- Plan settings → Horizon → "Instant plan" (this device, on by default); palette "Instant plan: on / off".
- The quick plan passes every row on every example, both fixtures and the January draft (Jan 24, Jan 31, Mar 31): a plan HiGHS accepts. Equal unpaid work everywhere except the real-run fixture (+0.75 h) and the draft at Mar 31 (+0.25 h), where the solver's plan then replaces it.
- In the app (headless Chrome, today Dec 11, a new 3 h task; includes the 150 ms debounce), edit → plan on screen, today → Instant:

  | Plan | Today | First plan | Final |
  |---|---|---|---|
  | 8-week fixture | 1.11 s | 0.28 s | 1.22 s, kept |
  | January, Jan 24 | 1.29 s | 0.29 s | 1.44 s, kept |
  | January, Jan 31 | 1.34 s | 0.28 s | 1.46 s, kept |
  | January, Mar 31 | 1.71 s | 0.43 s | 1.94 s, the solver's |

- Swaps after edits (Node, 45 edits on the fixture, the draft and five examples): 6, all for less unpaid work; they moved 2.5–57 h.
- Found: `scripts/profile-app.mjs` had profiled the example plan since Fast open (it stored a tree the app no longer reads). Fixed: it now stores the file's text and stops if the plan didn't open.
- Left: close the heuristic's last quarter hours (Mar 31, real-run) so those swaps go; a shorter debounce with Instant on; the desktop app's native engines and a phone not tried.

**Then, in order:**
1. ~~**Lazy repeats and generated tasks**~~ (done 17 Dec 2026, branch `t3/lazy-repeat-horizon`; planning/two-level.md "Lazy repeats and generated work").
   - On with `schedule(…, { coarse })` (`coarse.lazy: false` turns it off). Compile finds the near window from the plan's own work first.
   - Occurrences (repeats, events' `generates`, series rules) are made one by one up to a week after the near window. Later ones become one task per series and far cell (`plants@~2027-03-01`): the occurrences' hours, each rounded as before; only their own days.
   - Occurrences that are logged, pinned, done, skipped, on a freed slot or waited on are always made, with their ids.
   - Without the option, the output is byte-identical (checked on every example, both fixtures and the January draft).
   - January draft, before → after (quiet machine, best of 5):

     | End | Tasks | Outside the solver | Re-plan |
     |---|---|---|---|
     | Mar 31 | 349 → 278 | 0.20 → 0.13 s | 2.0 → 2.2 s |
     | Jun 30 | 583 → 341 | 0.49 → 0.21 s | 6.1 → 3.9 s |
     | Dec 31 2027 | 1,053 → 438 | 1.55 → 0.47 s | 3.9 → 2.8 s |

     - Compile at Dec 2027: 325 → 166 ms.
     - The solve's own time moves either way with the model's shape (Jun 30 sits at the gap tolerance's edge).
   - The near window: the same model by task id, and the same hours per task (within 0.25 h). 70–79 h of ~270 h sit on other days. That is within how much coarse moves when only its end changes (79–89 h).
   - With it, a cheap part of "post-processing by range": the day layout skips tasks with no time that day (same output). Dec 2027: 563 → 33 ms, and it helps every plan.
   - Left:
     - a summed repeat group uses the template's settings, not each part's;
     - ~~views must handle summed ids when the option is wired in~~ (done, next item);
     - far days are still laid out (now cheap);
     - ~~capacity and travel warnings still run for all 760 days~~: travel and stuck-routine warnings are for near days only now (item 2); `compileCapacity` still runs for every day (far cells and far days' layout need it);
     - ~~the near window's cap (~8 weeks) isn't an option yet~~ (done in item 2).
2. ~~**Compile from today**~~ (done 18 Dec 2026, branch `t3/compile-from-today`; planning/two-level.md "Compile from today, the near window's cap, near-only warnings").
   - With `coarse`, three options, each on by default:
     - `fromToday`: compile cuts the settled days off the plan. The model starts at today; each task's past hours are constants from the log (demand, review, weekly totals of a week that started before today, `spread` after yesterday, prerequisites done). schedule() puts the past days back in its output, so Review, totals and "changes since accepted" read them as before.
     - `maxNearDays` (56): the near window stops 8 weeks out; far cells carry the rest of a later deadline.
     - `nearWarnings`: stuck routines and travel warnings only for the near window.
   - Without `coarse`, byte-identical output (every example, both fixtures, the January draft), and main's coarse with the options off too.
   - January draft, main's coarse → this (a busy machine, ~3× quiet times; 8 s limit):

     | Today, end | Rows | LP text | Outside the solver | Re-plan |
     |---|---|---|---|---|
     | Dec 11, Mar 31 | 7,509 → 6,697 | 598 → 498 k | 0.46 → 0.39 s | 7.3 → 7.6 s |
     | Dec 11, Dec 31 2027 | 8,229 → 7,337 | 695 → 590 k | 1.44 → 1.13 s | 8.4 → 9.5 s |
     | Jan 10, Mar 31 | 1,944 → 1,318 | 287 → 107 k | 0.67 → 0.38 s | 0.82 → 0.50 s |
     | Jan 10, Dec 31 2027 | 2,586 → 1,860 | 379 → 172 k | 2.30 → 1.14 s | 3.7 → 2.5 s |

     - Binaries 2,005 → 1,830 at Dec 11: the switches of prerequisites already done go.
     - Jan 10, Dec 2027: edfCheck 889 → 16 ms (it summed every settled day once per deadline; now once, for every plan), travel warnings 161 → 7 ms.
     - The solve's time still moves either way with the model's shape. At optimality the same hours placed and short at every end; the near window's days within the usual tie noise.
   - The cap, one task due Jun 1: near to Feb 7 instead of Jun 6, binaries 4,792 → 2,162, LP 1.4 → 0.7 MB, 1.5 h less short in the 8 s.
   - Left: past days' capacity and occurrences are still built (the output shows them; item 5); ~~a stable near boundary~~ (done, next entry).
   - ~~**Coarse made steadier and exact inside cells**~~ (done 18 Dec 2026, branch `t3/stabilize-coarse-planning`; planning/two-level.md "A stable boundary, rows inside a cell…"). All with `coarse` only; without it, byte-identical (every example, both fixtures, the January draft).
     - Stable boundary (`hold`, 14 days): accept entries store the near window's end; re-plans keep it unless the deadlines need it later or it's 2+ weeks too long. Four-week cells sit on a fixed grid, so far days keep their cell as today moves. Draft at Mar 31: the latest deadline a week earlier moved 41.5 h of the accepted plan, now 12.5 h; the latest-due task dropped 50 → 22 h. A later deadline still grows the window.
     - Inside a cell (`inCell`): capacity rows per run of days (deadlines, starts), review days and each summed occurrence's own window, commute time. With lazy off, placed and short hours now equal the full model's at Mar 31, Jun 30 and Dec 2027 (was 1.25 h optimistic). With lazy on, 0.5–0.75 h is left: a summed repeat group's parts lose their own days (lazy's approximation). Cost: up to +1,000 rows (Dec 2027), +0.3–0.6 s at Jan 10, within noise at Dec 11.
     - Accepted plan per cell: accept entries also store the far cells; far cells pull and compare ("changes since accepted") by their totals, not the spread's days. A plain re-plan: 1.25 h day by day → 0.25 h.
     - Stop rule: the gap proof no longer takes the time (the plan is found at 4–5.5 s, the gap then closes at once). A far-cell allowance (`farGap`) is there but off.
     - Left: per-part sums for repeat groups; summed far tasks have no pull toward the accepted plan; the time is now finding the near window's plan (1,592 session switches at Dec 11).
   - ~~**On in the app**~~ (done 18 Dec 2026, branch `t3/enable-coarse-planning`).
     - Plan settings → Horizon → "Far days by week": Auto (default: on when the end is more than 6 weeks past today), Always, Off. Kept in the plan (`PlanInput.coarse`, plan text "far days by week"); palette commands "Far days by week: auto / always / off". The app's options: near window to the latest deadline, capped at 8 weeks (`APP_COARSE`).
     - Every engine: the worker passes it to schedule() (WASM in the browser and on the phone); the desktop's native HiGHS and "shed" engines get the same LP text through the relay, so nothing native changes (not run in the desktop app yet). The MCP tools plan the same way.
     - Views: far days' blocks are lighter and dashed (Week, Timeline). A summed task ("Plants · 3 times, week of Mar 1") opens as "N occurrences, ~Xh in …" with Show the series. Done / Skipped / Fix time / Finish / Remove on its block, a drag in Week, Today's buttons on a far day: all act on the occurrence due that day, which then gets planned day by day (`summedOccurrence`, `fixBlock`). The task browser lists a far occurrence as "by week, with N more". Changes since accepted: far cells by totals ("Mar 1–28"); a series' occurrences and its summed task count as one there, so turning it on isn't a change.
     - The January draft in the app (headless Chrome, today Dec 18; re-plan after moving the end, quiet machine, two runs):

       | End | Off | Auto |
       |---|---|---|
       | Jan 31 | 0.45–0.47 s | 0.20–0.22 s |
       | Mar 31 | 0.92–1.0 s | 0.27–0.43 s |
       | Jun 30 | 1.8 s alone; 15 s and approximate after other edits | 0.43–0.68 s |
       | Dec 31 2027 | 21 s, approximate | 0.9 s |

       - Auto: optimal at every end. Nothing moves on today or past days. 0.9–1.1 h of the accepted plan moves up to the old end (Off: 0.5–0.9 h).
       - The real-plan copy (Dec 11): Jan 31 0.6 s both ways, Mar 31 1.3 (Off) / 1.7 s (Auto) on a busy machine.
       - Found and fixed: at Jun 30 with Off, the Timeline's heat map overflowed the stack (a spread of 124,000 cells), and the app stayed on the old plan.
     - Left:
       - ~~a cleaner far view ("~3h in March") instead of full dates~~ (22 Dec 2026): a task's far blocks are "~3h in Mar 2027" in its panel and the lists; the Timeline spreads a far week's (or four weeks') hours evenly and says them under it; the Week and the Calendar say them beside the month. The Week still draws the dashed blocks, since that's where one occurrence is acted on;
       - ~~the Week and Timeline draw every far day: at Dec 2027 the page takes ~4 s to render after a 0.9 s re-plan~~ (item 4, done);
       - Off at long ends is slow and approximate (as before);
       - check the desktop app's native engines with it on;
       - the e2e test "Pin keeps a task open…" fails on main too (Physics isn't in the example's agenda).
3. ~~**The rolling end**~~ (done 19 Dec 2026, branch `t3/rolling-plan-end`; core/horizon.ts).
   - `horizon.rolling`: the end is today + 2 years, computed when the plan is read (`resolveHorizon`); edits are put back as stored (`editResolved`), so nothing stored changes with the date. `horizon.end` keeps the last fixed end. Existing plans stay fixed until switched. Plan text: `start: …` / `end: rolling`.
   - Plan settings → Horizon → "Rolling end (2 years ahead)", palette "Plan end: rolling / fixed date". Switching goes through "Moving the end": ticked by default, undated tasks and classes stop at the old end; repeating tasks and weekly totals go on. A date picked in End, or unticking, makes it fixed (unticked: the latest dated thing, at least 3 months out).
   - Bounded for two years: Timeline, heat map, weekly bars and the Dates calendar draw six months (further for a selected day); calendar export three months; "free" in the status bar four weeks; an accept covers ~six months (two years of it was 308 KB per accept, now 75 KB, and a new day shows no false changes).
   - Node, long-run.json (fixed end Jan 24, median of 5): 1.00 s; rolling with the review's defaults 1.26 s (188 → 246 tasks, the same 1,530 binaries, LP 365 → 455 KB); rolling with every class left running 2.6 s (631 tasks, 1,055 KB).
   - **Found (the same with a fixed end):** an "in order" repeating group whose past occurrence was never logged leaves every later one unplanned ("waits on …"). In long-run.json two such groups are 24 h short by Jan 24 and 363 h over two years (rolling: 412 h short, 49 h without the order). The cause: the template's "in order" chains its occurrences too, not only each one's parts.
   - [x] **Wait or overlap (user, 19 Dec 2026):** a switch on a repeating group with its parts in order, "Occurrences overlap" (`overlap: yes` in the text, palette "Occurrences overlap / wait for the one before", plus a palette "Parts in order / in any order", which had none). Off, the default, keeps today's behaviour: each occurrence waits for the one before. On, only each occurrence's own parts go in order. Turning "in order" off clears it.
   - [x] **A group waiting on a missed occurrence says so (22 Dec 2026):** above the plan's issues and in the task panel (the group's, or one of its occurrences'): which one was missed, how many later ones wait and the hours they're short, with "Let occurrences overlap" (palette: "Let repeating groups that wait on a missed occurrence overlap", for all of them). `core/waiting.ts`.
     - Shortfall with overlap off → on for the two groups of long-run.json, on Dec 11: 73 → 49.5 h to Jan 24, 418.5 → 48.5 h with a two-year end.
   - [ ] Turn overlap on for the two groups in the real plan (yours to press). Overlap stays off by default for new repeating groups (user, 22 Dec 2026).
   - Left: ~~the views past six months belong to the scrolling calendar~~ (item 4, done); not tried on a phone or the desktop's native engines; an older app version drops `rolling` and shows the last fixed end.
4. ~~**A scrolling calendar**~~ (done 22 Dec 2026, branch `t3/rolling-horizon-calendar-review`; lib/windowed.ts, date-nav.tsx).
   - The Calendar's Days, the Timeline, the weekly bars, "Done by end of week" and the heat map go from the plan's start to its end and draw only what's in and near sight. The six-month cap is gone. The Days scroll in a box of their own, so the command box and the weekday names stay.
   - One bar in the Calendar, Timeline and Week: the month in sight (a list of every month), the one before and after, Today. Palette: "Back to today", "Go to a month…", "Next month", "Previous month"; they act on the view you're in. Page up / down: a month in the Calendar and Timeline, a week in the Week.
   - A day asked for from elsewhere (a task's day, a search, a marker) is gone to, drawn or not, also in "One week", and also when it's the same day again.
   - The Week drew one week already; what made it slow was the Timeline's heat map, kept behind it. A second cost was in `overdueWork` (each task looked for its parts among all tasks), now one pass.
   - Production build, headless Chrome, long-run.json on Dec 11, medians of 3 (a machine shared with other work); open = the view's tab, edit = an hour more on a task until the page is quiet (re-plan included):

     | End | Timeline, open | Timeline, edit | Calendar, edit | Week, edit | Timeline's elements |
     |---|---|---|---|---|---|
     | Dec 31 2027 | 12.4 → 0.05 s | 6.0 → 0.75 s | 2.5 → 0.80 s | 2.8 → 0.88 s | 231,000 → 3,000 |
     | Dec 11 2028 | 25.9 → 0.05 s | 8.2 → 1.4 s | 3.4 → 1.6 s | 7.8 → 1.1 s | 608,000 → 3,000 |
     | Rolling (was six months) | 2.1 → 0.06 s | 2.5 → 1.2 s | 2.3 → 0.82 s | 3.2 → 1.1 s | 99,000 → 3,000 |

   - Left: the first opening of the Calendar at two years takes 0.3–0.5 s (every day's hours, worked out once per edit); what's left of an edit is mostly Tasks and the generated work's names.
5. ~~Review and stats over any range~~ (22 Dec 2026): this week, last week, this month, last month, last 4 weeks, the whole plan, or a from and to of your own; the arrows step by the range's length; each is a palette command. This week's numbers are as before (compared on both fixtures).
   - Days before this week are compared with the plan accepted then. They read what was logged before, so planned always equalled done there.
   - Left: hours on generated tasks (repeats, what events make) are said in one line, not under their project, since they never counted in "by area" (9 of 249 h on long-run.json). Decided (user, 22 Dec 2026): apart by default, with a switch and a palette command to count them in their areas (built).

Throughout, keep the rule at the top (DESIGN §4: linear, no binary per occurrence).

## Next: before more days (plan, 11 Dec 2026)

**Goal:** plans of 2–3 months (the semester, the January exams, the next term) are as quick to set up and as fast to use as the 3-week plan is today. The rolling "infinite" horizon comes on top of this (the current focus, above).

**Why this order:** the measurements and the January draft are in "Longer plans", item 3. In short:
- January works today, but re-plans take 1.9 s instead of 0.56 s.
- A solver timeout can show an empty plan.
- Trips and periods are most of the typing.
- Pasting text can give the wrong ids.
Safety first (small, protects the user's daily plan), then routines (the main feature), then speed (needed past about February), then the study conveniences.

**Done when:**
- The user's December–January plan is written with routines, not day by day: each trip or period is one item, with no `@zone` day lines.
- Re-plan stays under 1 s in the app at 8 weeks (the profile-app median).
- No solve ever shows an empty plan.
- Plan → Text pastes back every example and the user's plan unchanged (a test on a copy of the real plan, kept in planning/).
- Extending the end doesn't change today or past days, and the accepted plan covers the new days.

### ~~Phase A: safety~~ (done 11 Dec 2026)
1. **A timeout never shows an empty plan.** schedule.ts: when the solver runs out of time, the relaxed model (`model.relaxed()`: no whole numbers, switches 0–1; ~0.1–0.5 s) is solved too. If the timed-out plan places under 80% of its hours, the relaxed plan is shown, with a warning that it is approximate (sessions may be shorter than their minimum, order loose) and to re-plan. Showing the last plan instead was dropped: it belongs to other inputs (a deleted or renamed task). On the January draft with the exam parts linked one by one: the timed-out plan placed 0 of 269.5 h; the fallback 208.5 h after Dec 19 (full solve 215 h).
2. **Many `after` links.** Each task others wait on gets a "done by day d" switch per day from its earliest finish to its followers' last day: real plan 160, January draft 413, the linked exam parts 1,173 (`model.orderBinaries`). Above 800 the plan says so and suggests dates (a deadline on the first task, a start on the next). Making the links cheaper wasn't safe: work can run over its estimate, so "the group's sum reached its total" doesn't mean every part is done. "In order" compiles to the same links, so it isn't suggested. **Done 21 Dec 2026 (branch `t3/after-to-dates`):** the model leaves out the switches that only repeat another (days after the first task's last day; links its pinned or logged hours already satisfy), the same plan: January draft 406 → 57 (binaries 1,919 → 1,570), real copy 153 → 27. A chain whose parts share one open window still needs them, and still shows a plainer notice.
3. **Text ids by content** (text-ids.ts `keepIds`): events, holidays, day changes and approximate rules match the base strictest key first. For an event: everything; title, time, days and dates; title and time; title; then time and days (a renamed event). For ranges: dates and label, then dates, then label (non-empty only). There is no position fallback: after a deletion it handed the deleted line's id to an inserted one. Markers and reminders already matched by title / target. Tests: insert, delete, edit in place, rename.
4. **Moving the end later asks first** (end-move.ts, under Plan dates' End): it lists tasks with no deadline that would drift, repeats and classes with no end, and work due or starting between the two ends. Choices: keep due at the old end (ticked), end the repeats, end the classes. Applied with the new end as one change; Cancel. An earlier end moves at once.
5. **The accepted plan covers its days only:** accept entries store `to`. Past it, nothing is "accepted 0" (no pull in the model, no "changes since accepted"). Older entries cover every day until the next accept.

### ~~Phase B: routines per date range~~ (done 11 Dec 2026)
Built: `routines`, `ranges`, `overlaps` in schema.ts; core/routines.ts picks the routine per date (the typical week is the "Default" routine, so old plans are unchanged: no migration needed, nothing new is stored); an inner range wins, a partial overlap needs the user's choice (first, second, neither = empty) and is an error in the plan's issues until then (those days follow Default); place and zone come from the range around it when a routine has none, pauses add up. Dated changes, event changes and holidays apply on top. Events of a routine happen only on its days; `everyDays` (with `anchor`, else the range's first day) for "gym every two days". Trips: `arrive` / `leave` times on a range's first and last day, a packing task offered the day before (Add it / Not needed). UI: Schedule → Routine lists the routines (Default first) and edits each one's week on the week grid; on Dates, select days, then "Follows routine…" (an existing one, a new one, or Default to take them out); bands on the Dates calendar and the timeline; the Plan week's header says "this week: Brazil, Family"; the overlap prompt with the three choices (top of Dates and in the day panel). Text: `# routines` (week lines, events, `at:`, `tz:`, `pauses:`, `from … to …`, `overlap A & B: A`), round trip tested. The January draft rewritten with routines (january-routines.shed.json): the same hours, windows, zones and events on all 56 days; the Brazil part 20 → 26 lines but 1,561 → 1,085 characters, and 14 → 1 `@zone` lines (the one left is the Nov 30 flight, outside the trip).

Built after (11 Dec 2026), each with core, component or E2E tests (e2e/before-more-days.spec.ts):
- **A routine's place is home** for its days' commutes (places.ts `withHome`, events.ts `placesOn`). A place the plan doesn't list (a trip) means no commutes that day.
- **`where:` on work** (inherited): routine names or places, e.g. `where: home`. Only days that match are in the task's window; if none are left, the plan warns. In the task panel this is "Only while", one toggle per routine.
- **Cycles and colour rules, left open** (DESIGN §3.10, §3.11): colour rules tint Setup → Dates only (not the Week view or the timeline); a cycle is edited as a list, not drawn as a strip of hours; a project's recurring time can't be put in a cycle from its rules.
- **"Every N days" events on the Routine grid:** drawn on every day, dashed, labelled "every 2 days". Their editor chooses "On weekdays" or "Every N days".
- **A range edited in place:** click its dates in Routine to edit from / to, a label, arrive / leave and "Offer a packing task".
- **"The routine from now on":** in the day panel, next to Set, "Every Wed of <routine>" changes that routine's week: the weekday's hours, or its "at most" with clock windows.
- **The Default routine:** a name of its own (`defaultRoutineName`), and events only on its days (`routine: "default"`). Text: a block `Madrid (default)` (or `Default`) holding only events.
- **The routines list by keys,** the grid vocabulary: Left / Right move, Home / End, Alt+Left / Right reorder. One Tab stop.
- **A study plan from text:** `study: 5 sections, write 2h, review 2h, 3 past exams 1h30, exam 2027-01-14` makes the parts once; they are written out as parts after.

Still left: week totals per routine in Review exist (D3); per-routine modifiers, places / travel and the checklist stay plan-wide.

### Phase C: speed for 2–3 months (11 Dec 2026: measured; what helps was done)
Where the time goes (planning/jan, the January draft):
- The LP alone solves in 66–170 ms. The whole-number plan is found at the first search node: 1.6 s at Jan 24, 2.5 s at Feb 28, whatever the node limit.
- So the time is presolve plus the root's cuts and heuristics, and it grows with the model's size.
- `mip_rel_gap` 2% or 5%, `mip_heuristic_effort` and symmetry detection all give the same plan in about the same time.
1. ~~**Fewer wasted solves**~~ (done): edits already queue behind a short solve, and only one running over 400 ms is stopped, with a warm spare taking over. New: the next spare is warmed at once after a stop; before, a second edit during that solve started a cold worker. Edits that can't change the plan already skip (the LP cache).
2. ~~**Start from the last plan**~~: not possible with this HiGHS build. highs-js 1.16 has no way to pass a starting solution: no option for it, and its file system is private. Would need a patched build. `objective_target` (stop at the last plan's objective) only helps when an edit doesn't change the objective.
3. **A detailed near window, a coarse far one: tried, not kept.** Far days (28 or 21 days on) as plain hours, without session or "day used" switches:
   - Jan 24: 1.8 → 2.1 s (slower).
   - Feb 28: 3.4 → 2.0 s.
   - Mar 31: 8.9 → 5.5 s.
   - Every plan got a little worse: 0.5–1.25 h more shortage, from fractional far hours rounded to quarter hours.
   Not worth it for January. For longer plans it needs the real two-level model: weeks as cells far out, so the far days' rows go too, not only their switches. That belongs with the rolling horizon.
4. **The log's size: no change needed.** On the real plan the log is 337 KB (accepts 317 KB, 36 of them, ~92 rows each). The weight is the version tree: 24.7 MB unpacked, stored whole in IndexedDB, 3 MB as an exported file (deltas). First open of the January draft takes 0.74 s to read and check it. Storing versions as deltas in IndexedDB too would be the next step if opening gets slow.
5. ~~**perf:check on a long plan**~~ (done): src/core/fixtures/long-run.json is the January draft with names, places, ids and labels replaced (planning/jan/scrub.ts); about 1.4 s, budget 4.5 s.

### ~~Phase D: study and long-plan conveniences~~ (done 11 Dec 2026)
1. **Study plans** (core/study.ts; task panel → "Study plan for an exam…"):
   - It takes sections; hours per section for writing flashcards, problems and reviewing; past exams and their length; and the exam date.
   - "Add the parts" makes them inside the task as one change:
     - writing (30m sittings) and problems (45m) are due a few days before the exam;
     - reviews start the next day (15–45m, spread every 2 days);
     - past exams get one sitting each, in the last days.
   - The order comes from dates, not `after` links, so it costs the solver nothing (A2).
   - The task's own hours go to the parts.
   - From text too: `study: 5 sections, write 2h, review 2h, 3 past exams 1h30, exam 2027-01-14`.
2. **Spread** (`spread: every 2 days`, Spread in the task panel next to Max per day, inherited):
   - At most one day with time in any N days running.
   - One row per window over the day switches already there, so it adds no switches.
   - A logged or pinned day takes up its window.
3. **By routine in Review:** a week that isn't all Default lists its routines, with days, hours done of planned, and hours a day.

### ~~Then: allow more days~~ (11 Dec 2026)
- There was no hard limit. The End field now offers ends past the current one: the last deadline, the last marker and the end of the last routine range. A long plan says what it costs: past 8 weeks, a few seconds per change; past about 12, slow.
- **Moving the user's real plan to the end of January is for the user to do, with the user** (not done here). Use End → the suggested date, then the "Moving the end" review. The checked January draft is in the scratchpad (planning/jan/build.ts) to compare against.
- Then the rolling horizon (the current focus, above). It needs the two-level model from C3 to go past about 3 months.

## Native code on the desktop: measured (11 Dec 2026)
Prototypes in planning/native (README there; local, not in the app).

1. **Native HiGHS: not faster.**
   - Same HiGHS 1.16, same LPs: the 8-week plan takes 1389 ms native against 1254 ms WASM.
   - Threads: 1370 ms. Four racing seeds: 1962 ms.
   - The plan is found at the first node; the time is presolve, cut rounds and sub-MIP heuristics.
   - The solver is 94% of a re-plan. Everything in JS together is about 85 ms.
2. **Starting from the last plan: fast only when it's still best.**
   - About 240 ms against 1.4 s.
   - With a 1% gap, the start is kept even when a cold solve finds a plan with about 10 quarter-hours less shortfall.
   - With a gap tight enough to stop that, the warm start saves nothing.
3. ~~**`mip_rel_gap` 1% was too loose for plans with shortfall**~~ (fixed, branch fast-open):
   - It was relative to the whole objective (12.2 M on the January draft, mostly overdue work), so up to about 30 h of avoidable shortfall was allowed in theory.
   - Now: no relative gap. Each model gets an absolute gap: max(8, min(45, 0.9 × its cheapest quarter hour of shortfall, shrink or review, free cells / 24)) (model.ts absGap).
   - Small plans stop where they did (8). The 8-week fixture stops at 45, with the same plan in the same time.
   - The other options measured: 8 alone takes 6–8 s; a relative gap of 1e-6 takes 7.5 s.
   - The phone setting (4 s, `mipRelGap` 3%) is unchanged: it still trades plan quality for speed on purpose.
4. **Opening a plan** (branch fast-open):
   - ~~Lazy versions~~ (done): only the current version is read and checked on open; the others when used, or in idle time after the load (plan-file.ts `lazyNodes`, `checkVersions`).
     - January draft copy: 345 → 17 ms.
     - A save writes unread versions as they were. The file gets this schema's stamp only once every version is checked, so a trusted load never skips a check that never happened.
     - A damaged older version no longer refuses the whole file. It's reported (a notice above the plan); versions stored as changes on top of it are damaged with it.
     - It stays in the file as it was. Undo or a branch can't move onto it.
   - ~~Raw bytes~~ (done): the desktop reads and writes plan files as bytes (`store_read_bytes`, `store_write_bytes`), not as a JSON string. That's about 7 ms on 3 MB.
   - **Binary file (SHB1): not done; the design that's left.**
     - Opening would go from 17 to about 2 ms, but saving is the catch. Today a save after an edit costs 0.6 ms: each version's JSON is cached, so only new versions are encoded.
     - SHB1 has one string table for the whole file, so every save re-encodes everything: 34 ms in Rust, more in JS. That runs on every edit.
     - What it needs:
       - an append-only layout: a header and node table at the end, new versions and new strings appended, and a rewrite only when the file has grown 2× (or in idle time);
       - the MCP server (src/mcp/plan-files.ts) reading and writing the same format;
       - the watcher hashing bytes (done with raw bytes);
       - a `.shed` name beside `.shed.json`;
       - migration that writes the binary file, reads it back and compares every version, tree and log with the JSON before using it, and keeps the JSON untouched as a backup;
       - store_list and the newest-file pick preferring the binary file of a plan.
     - Worth it when plans or histories grow enough that 17 ms or the 3 MB write is felt; not before.
5. **Other solvers: HiGHS is the fastest here.**
   - SCIP, CBC and OR-Tools CP-SAT ran on the same models, each held within 500 of the best plan.
   - On the 8-week plan and its edits, HiGHS took 1.4–2.5 s. CBC took 2.8–4.1 s, SCIP 4.8–25 s, and CP-SAT 4–9 s with 8 cores (never finished within 30 s on one).
   - Only on the 3-week plan are SCIP and CP-SAT (8 cores) a little faster: about 50–80 ms against 130 ms.
6. **What makes the 8-week model slow: no single rule** (planning/native README §3).
   - Each kind of row removed (pace, minimum sittings, switch costs, after links) changes the time by at most 25%. Removing daily pace doubles it.
   - The time goes into HiGHS looking for a good plan at the first node.
   - Handing the model over costs about 45 ms.
   - **Relax-and-fix** halves the 8-week solves at nearly the same plan: solve with fractions, then lock the session switches that come out at 0 (1064 of 1495).
   - But on the 3-week fixture it costs 5 quarter-hours of shortfall and 10× the time. It needs a guard (only far days, or a fallback) before it can ship.
   - Guards measured in WASM against a best-known plan (gap 1, 60 s):
     - 8 weeks: lock all zeros takes 0.58–0.74 s against 1.2 s today, with the same hours short and 31–45 points over the best (today 3–15).
     - Only days 14+ out: 0.9–1.0 s.
     - 3 weeks: lock all loses 0.5 h. A fallback catches it, but at 10× the time; 14+ days out is safe there (77 ms).
     - ~~Built~~ (11 Dec 2026): plans of 42+ days are solved this way (schedule.ts `solveModel`, model.ts `withOff`).
       - The fallback is the whole model, in the time left, when the locked solve isn't optimal or leaves more unpaid than the fractional plan.
       - perf:check, 8 weeks: 1.29 → 0.71 s (budget now 2.5 s).
       - Tests: relax-fix.test.ts.
7. **SIMD: no.**
   - highs-js 1.16.0 (HiGHS 1.16.0 inside) has no SIMD: no function uses v128.
   - A native build with AVX2 is no faster than plain x64 (1.40 against 1.38 s on 8 weeks). The work is branchy and sparse, not vector math.
   - HiGHS 1.16.1 (2 Dec 2026) fixes MIP correctness; highs-js hasn't caught up yet. Both are MIT, so a fork could rebuild it with Emscripten.

8. **The solver in the app (12 Dec 2026; app `main`, details in shed-solver's docs/findings.md):**
   - The desktop app has three solver backends, chosen in Desktop settings ("Planner's solver") and swappable at any time:
     - **shed's own** (the default): our LP reader, presolve and the last plan as a start, then the fork's HiGHS (`shed_solve.lib`, linked into the Tauri app);
     - **HiGHS, native**: the fork through its C API;
     - **HiGHS, WASM** in the page (the web app and the phone always use this).
   - A native backend that fails falls back to WASM for the rest of the session.
   - **Measured, 8 weeks:** HiGHS native ≈ WASM (about 1.0 s). shed's own: about 0.95 s, and 0.24 s when the last plan still fits. 3 weeks: 33 → 22 ms.
   - **The fork as WASM** (`SHED_HIGHS_WASM=<folder> node scripts/copy-highs.mjs`) is 0–5% faster than stock; not shipped, the npm build stays the default.
   - **mimalloc** under native HiGHS: 2–4%, not kept.
   - **Parked (the user, 12 Dec 2026):** racing settings on several cores.
   - **Left, when picked up:** presolve piece two (substitution), then our own simplex; the native build in CI (it needs the HiGHS libs; without them `build.rs` builds the app WASM-only).

## Longer plans: extending the horizon, and a rolling one (user ask, 11 Dec 2026)

Tasks due or starting after the plan ends now get no time (built 11 Dec 2026: compile's `afterEnd`, noted in the task's row, its panel, Review and the plan's notes). Next:

1. **Checks for extending the user's plan (Nov 30 – Dec 19) to the end of January**, before doing it:
   - Solve time: days × tasks grows the model. Measure the real plan at ~62 days with `perf:check` and scripts/profile-replan.ts.
   - Generated tasks over a longer range: per-class prep and review, the MNT weekly sessions. Count them (see "Merging generated tasks").
   - Holidays and the semester's end, so classes and their generated work don't run through Christmas or past the last week.
   - Deadlines past Dec 19 become real (today they're left out); check what lands where.
   - The accepted plan and `replanFrom` when the end moves: extending must not reshuffle the current days.
   - Weekly totals and rates across the new weeks; markers and reminders far ahead; the ICS export's range.
   - A sync push's size (the 4.5 MB request limit); Review and the calendar over two months.
   - A core or E2E test that extends a plan and checks nothing before today changes.
   - **Checked (11 Dec 2026, on a copy of the real plan; details in planning/extend-horizon-checks.md):**
     - *Solve time: fine at Jan 31, watch it.* 82 → 194 buckets, 378 → 1458 binaries, replan 0.36 s → 2.1 s (node HiGHS); Feb 28: 3.5 s, sometimes the 8 s limit. The phone's 4 s limit is still Optimal at Jan 31. perf:check passes when the machine is quiet; it only times the 20-day fixture.
     - *Generated work: needs work.* Generated tasks 13 → 97, repeat occurrences 11 → 35 (MNT TSO/SO 3.5 h a week, no end). 42 generated tasks (26 h) fall Dec 21–Jan 7.
     - *Holidays and term end: needs the user's input; the app can do it.* The class events have no `to` and there's no Christmas holiday. The user flies Dec 19, yet Dec 20 on plans as normal Madrid weeks (50.5 h a week, 6.25 h on Dec 25). Add a holiday range (Events → Holidays), `to` on the classes (event details or `from..to` in the text), the trip as a dated change with `tz`, and an Until on the MNT repeats.
     - *Deadlines after Dec 19: fine.* All 4 tasks after the end get their full time. But undated tasks are due on the new end: Examen Practicas Prep moves 1.75 h past its Dec 16 exam to January. Give semester tasks deadlines first.
     - *Past days: fine; today and later can change.* Days before today keep their hours and blocks (src/core/extend-horizon.test.ts). Today isn't frozen: in the real plan one task goes 1 h → 0.5 h today. Hours moved against the accepted plan go 8.25 → 13. The accepted plan counts the new days as "accepted 0" (accept entries don't store their end). Today's "changes since accepted" goes 7 → 121. Not a bug.
     - *Weeks, rates, markers, reminders, ICS: fine.* End on a Sunday so no week is partial. ICS from today goes 37 → 135 KB (491 VEVENTs). The Tuesday Dinner/SD clash now warns every week (it already exists).
     - *Size: fine for sync, but the file keeps growing.* Pieces stay ≤ 37 KB and pushes are batched under 3.5 MB. The file goes 3.06 → 3.08 MB. Each accept entry grows 7 → 18 KB, and accepts are already 96% of the log (36 in 10 days): about 2 MB a month at 62 days. Consider deltas, or keeping only the latest accepts.
2. **A "virtual infinite horizon"** (the user's idea; now the current focus, above): planning like a calendar, where events and tasks can go months or years ahead without choosing a horizon. A working window of about 2 years from today; the past kept (tasks, the log) for stats and memory.
   - Split the dates the plan covers from the dates the solver plans in detail. The plan's end is always today + 2 years, moving with the date, so nothing is ever after it. The solver plans day by day only in a near window (the next 6–10 weeks, or up to the latest deadline that needs it); beyond it a cheaper level (weeks or months as single cells, or only a check of demand against capacity per month), so far deadlines still say whether they fit.
   - The past isn't solved: days before today come from the log (`settledBefore` already freezes them), so compile could start at today and leave the frozen days out of the model instead of fixing them.
   - Repeating events and generated tasks made lazily, inside the near window and a lookahead, so a weekly class doesn't make 104 tasks.
   - The UI moves from "the plan's dates" to scrolling a calendar; Review and stats read the log over any range.
   - Migration: existing plans keep their start, their end becomes rolling; an explicit end stays an option (a semester plan).
   - The window's reach, how a far task shows and crowding out: see "Decided" in the current focus. For crowding out, pace targets already spread work across a window.
   - Check against the rule at the top (DESIGN §4: whole days and amounts of time; linear, no binary per occurrence).
3. **Before more days: what building the January plan showed (11 Dec 2026).** The user's December–January plan (trips to Brazil, five exams, Marengos weeks 2–3) was built as a draft on a copy (branch `january-draft`, never the desktop plan). Scripts in planning/jan; numbers on that plan.
   - **Speed.** The solver is nearly all of the cost; compile, model, layout and rendering stay under 0.1 s.
     - Node, the same plan with its end moved: Dec 19 0.22 s · Jan 24 1.8 s · Feb 28 2.7 s · Mar 31 5.6 s (328 → 3,529 binaries).
     - In the app (headless Chrome, `scripts/profile-app.mjs`): a re-plan goes 0.56 s → 1.9 s (3.0 s on the first one); opening the plan 1.4 s → 4.3 s; typing stays under 14 ms a key.
     - January is fine. Past about March it reaches the time limit (8 s desktop, 4 s phone). That is the case for the detailed near window plus a cheaper far one (item 2).
     - The profiler needs the plan unpacked first (an exported file's versions are deltas; written as is, the app falls back to the example plan): `importPlanJSON`, then write `{tree, log}`.
   - **A solver timeout can leave the plan empty.** Linking each exam part to the one before it (`after`, about 70 parts) hit the time limit with nothing placed after Dec 19 ("partial", no shortfall warnings). Using dates instead (writing due by a day, reviews from the next) solved in 2 s. Fix before longer plans: on a timeout without a good plan, keep the last plan and say so, never show the empty one; and make `after` cheaper or warn when there are many.
   - **Trips and periods are the most typing: the routines feature.** The draft needed 15 dated day lines (each with `@America/Sao_Paulo`), holidays by category (`no bike` for the trip, `no class` until February), 4 dated gym events and a cancelled ride. A trip or period should be one thing: its dates, place and zone, its typical day, its events (gym every two days in SP), and the routine it pauses (bike in Madrid). See "Routines per date range" and "Week profiles and places per date range" below. This is the main feature to build before longer plans.
   - **Plan → Text didn't paste back on the real plan** (fixed 11 Dec 2026). Pressing OK without changing anything failed with 13 errors:
     - events got the wrong ids (taken by position, counting the class events that print under `# recurring`);
     - pins on generated tasks (`6f3gp6x@2026-11-30`) weren't read;
     - a change its event no longer has (the event's days changed since) was refused.
     Test: plan-text.test.ts. Still by position: events, holidays and markers take the base's ids by their order, so inserting a line in the middle gives the following ones the wrong ids, and changes and logged time follow them. Match by content (title, time, dates) first.
   - **Exam study needed many hand-made parts.** Each exam was 10–17 parts (writing per section, reviews per section, problems, past exams), each with its own session rules. Ideas:
     - a study template ("5 sections: write 3h, review 2h; 5 past exams × 1h30") that makes the parts and their order;
     - a "spread" setting for reviews, as a gap in days plus a length per sitting, instead of faking it with max per day 45m and mixing 1;
     - a sitting for past exams, already there (`sitting: 1h30`).
   - **Smaller things for long plans:**
     - ~~Packing before each trip~~ (done 21 Dec 2026, branch `t3/event-generated-tasks`): an event can generate tasks ("Pack 1h day before start"), in the event editor, the palette and text (DESIGN §9 "Events that generate tasks"). Routine ranges still use their own packing offer; unify when a range can generate.
     - Generated work without an end (MNT sessions run through January; the classes did until the "no class" range): ask "until when?" when the plan grows.
     - Tasks with no deadline drift to the new end, past their exam (Examen Practicas Prep). Warn when the end moves.
     - The accepted plan counts the new days as 0, and the log grows by about 2 MB a month (item 1).

## Event search: what's left (built 21 Dec 2026; DESIGN §3.12)
- Date fields that can't follow (marker, event and one-off dates) have no Browse….
- The slot bar's and the "waits for" pickers read calendar words but not the plan's names ("after Exam").
- A task's "planned after X" looks at its next block only.
- "after X" counts whole days: an event later on the same day as X isn't "after" it.

## Next: task state consistency (user, 14 Dec 2026)

**The goal (the user's words):** a task has only three states the user notices. **Future**: not done yet and still ahead (planned, waiting for a day to be picked, or with no time for it yet). **Overdue**: its time is past and it isn't done (deadline passed, skipped, missed, partly done: all one thing). **Done**: finished, or not wanted any more. Events and reminders work differently and are out of this. First the sweep below; then we decide together what to merge, rename or drop, and fix the odd states a task can reach.

**Decided and built (14 Dec 2026, evening): work not done on an earlier day is not "missed" or overdue.** Planning from today puts that time back into the coming days, so the task is *future* again; the user doesn't want it shown as an alarm when there's time for it. It shows as **each day's result** instead: cards at the top of Today ("Result · Sun Dec 13 · 2h45 done of 9h planned · 7h15 not done, back in the plan from today"), one per earlier day still to settle; a past day shows its own. Per task **Did it** (logs that day's planned time as done) and **Skip** (clears the row; the time stays planned); **Clear** skips the whole day. Commands: "Did it on earlier days" (on the task) and "Clear earlier days' results". Planning ahead instead, the card says "not planned again yet" and offers Re-plan from now. The status bar drops "hours missed" and shows **"Xh free"** (hours from today to the plan's end that no task has; hidden when the plan is short, where "more than you have" says it). Catch up's **Overdue** holds only tasks past their deadline again; Selection's panel is "Behind and overdue". Code: today.ts `dayResults`, `freeHours`; today-view.tsx `DayResults`.

**The sweep: what the app has today (14 Dec 2026)**

What is stored:
- `status` (schema.ts) is one of four: `next` (the default, and the only one planned), `inbox` (not triaged), `backlog` (someday), `dropped` (kept for the record). It is inherited from the parent. Done is not a status: it's a `done` entry in the log.
- `setTime` (a set date and time, or a date with the time picked later), `pickDay` (a repeating task whose day you pick each time), locks (a block fixed at a time) and `after` (it waits on another task) are ways a *future* task is planned.
- Check-ins on a block (log.ts): done, partly, skipped, and since 14 Dec "ticked early" (`free`). These are about one block, not about the task.

How a task gets to each, and what the user sees:

| What the user sees | How it gets there | Where it shows |
|---|---|---|
| Planned (future) | status `next` with an estimate (or elastic) | Today's agenda, Week, Timeline, the Tasks outline; the task browser's **Open** |
| Pick a time / day (future) | `setTime` without a start, or `pickDay` | Today's **Pick a time** card (pick-day-card.tsx) |
| No room (future) | more planned than the day holds | Today's "no room left today" on a block (`outside`); Review's **Not planned: after the plan ends** (`afterEnd`); the status bar's "hours over" (when nothing's over, it shows the hours **free** instead) |
| Inbox (future, not planned) | quick capture with no length, due date or link; `I`; "Status: inbox" | Review's **Inbox**; the task browser's **Inbox**; an amber "inbox" in task lists |
| Backlog (future, not planned) | `L`; Catch up's **Backlog** on an overdue task; Review | Review's **Backlog**; the task browser's **Backlog**; faded in the outline |
| Overdue: deadline passed | status `next`, deadline before today, not done, estimate not used up (review.ts `overdueWork`) | Today's Catch up and Selection's Catch up (**Overdue**: Do now, Done, +1 week, Backlog); Review's **Overdue**; the status bar's "overdue" |
| Not done on an earlier day (future again) | the accepted plan had it on an earlier day and nothing was logged (today.ts `missedFromAccepted`, or `missedSinceReplan` when past days are planned too); planning from today, the time is back in the coming days | Today's **day results** at the top ("1h30 not done", Did it, Skip; Clear for the day); no longer in Overdue or the status bar (since 14 Dec 2026) |
| Overdue: today's unchecked or skipped blocks | a block of today past its end with no check-in, or skipped or partly done | Today's agenda (skipped, partly); the status bar's "hours behind" and Catch up's **behind** (Re-plan) |
| Estimate used up, not marked done | time logged ≥ the estimate, no `done` entry | Today's **Overrun** card (asks: done, or more time) |
| Done | **Finish task** (Today, Focus, Selection), Done in Catch up, `D`, Did it | Today's **Completed**; Review's **Done this week**; the task browser's **Done**; the outline faded with "done" |
| Dropped (done-like) | `X`, "Status: dropped", Review's Drop | the task browser's **Dropped** only; hidden elsewhere |
| A repeat's date removed | **Remove** on a generated task (`dismissed`) | Gone; brought back from the task browser's series rows |

**The odd states found (to fix after we decide)**
1. **Three definitions of "overdue".** Catch up and Review use `overdueWork` (status `next`, not enough logged, not a template, not a reminder). The task browser's **Overdue** filter and the search word `overdue` (task-query.ts) use only "deadline before today". (Missed work is no longer one of them: it's a day's result, see above.)
2. **Inbox and backlog tasks can't be overdue.** `overdueWork` keeps status `next` only, so a backlog task whose deadline passed is in no overdue list. Inbox and backlog are both "future, not planned", told apart only by a word.
3. **Done has four ways in, with different results.** A block's **Done** is one block (the task stays open). **Finish task** marks the task done. **Did it** on missed work logs the hours as a day's total, which doesn't make the task done. The estimate running out without a mark asks in Overrun. **Dropped** works like done but shows only under the task browser's Dropped.
4. **Skip means two things.** Skip on a block logs 0 hours and the time goes back into the plan. Skip on a day result's task only clears it from the list ("it stays planned from today"). Still open.
5. ~~**"Missed" doesn't last.**~~ Decided 14 Dec 2026: it isn't overdue; it's each day's result, and the time is back in the plan. The blue "hours missed" in the status bar is gone (now "hours free").
6. **Overdue gets no more time "until you decide".** A task past its deadline stops being planned, so it never comes back on its own. Work not done on an earlier day does come back on its own (and since 14 Dec is future, not overdue). Still open for deadline-passed work.
7. ~~**The same task in two groups.**~~ Fixed 14 Dec 2026: a task past its deadline is only in Overdue (day results leave it out), and Get ahead leaves out both.
8. **States only one view knows about:** "no room left today" (Today only), "after the plan ends" (Review only), Pick a time (Today only), dropped (the task browser only).

**To decide with the user, then fix:** one function for "is this task overdue" used everywhere (Catch up, Review, the status bar, the task browser, search); whether inbox and backlog stay or become one "later" (future, not planned); whether dropped joins done; one meaning for Skip; whether deadline-passed work keeps getting planned (as work not done on an earlier day now does) or waits for a decision; and one colour and one word per state in every view. Decided: work not done on an earlier day is future (a day's result), not overdue.

## Next: Review as insight, not only lists (user wish, 14 Dec 2026; proposal, to agree on before building)

Review today is lists: overdue, inbox, backlog, done this week, planned vs done by area, hours by routine, coming up. The user wants it to answer questions about their time. Everything below can be worked out from what shed already keeps, on the device: the log (check-ins with outcome, block, `at` when ticked and `free` for early ticks; `done`; `tick`; every `accept` with its whole allocation), the plan (tasks with project, estimate, deadline, status, `after`; events and their per-date changes; capacity and routines) and the version tree (every change, with its time). Each item says what it shows, from what, and a first look. A week / month / plan switch on top, as Review's week arrows today. Every chart has a table under it (the dataviz rule: nothing readable only by hovering), and every number opens the tasks or days behind it.

**The eight questions**

1. **Where my time goes.** Logged hours by project, by area (study, career, life…), by routine (event categories: class, commute, meal) and "outside the plan" (Log time on something else). A stacked bar per day or week, and a share of the whole ("SD 31% · Career 12% · unplanned 8%"). Also time in events against time on tasks: how much of a day is classes, travel and meals before any task gets a minute. From: check-ins, events (`withCommutes`), the day's capacity.
2. **How much of the plan is used, and how much it changes.** *Plan kept*: of the hours the accepted plan had for a day, how many were done at that time (a check-in on that block), done another time, skipped, or never touched. *Churn*: between two accepts, how many hours moved, to which days, and why (a re-plan, a new task, a fixed block, a routine change). A line per week: "62% of planned hours done as planned · 4h moved by re-plans · 21 tasks moved since accepted". From: `accept` entries (each holds the whole allocation), check-ins, the version tree.
3. **How much time is left, and where.** Free hours per day to the plan's end (the status bar's "free", per day and per part of the day: morning, afternoon, evening), and against each deadline: "before SD's exam on Dec 15: 3h free" (the slack the solver already works out per deadline). A strip of the coming weeks, coloured by how full each day is.
4. **Where I can find more time.** Ranked suggestions with what each would give: events that could share time ("work during Lunch at 50%: +2h30 a week"), days below their usual hours, the "at most N hours of work" caps, routine blocks that are rarely used as planned (see 8), range estimates that could take their minimum, low-value tasks (backlog candidates: no deadline, skipped often). Uses the overcommit suggestions shed already makes, shown even when nothing is over.
5. **What's holding work up.** Tasks waiting on others (`after`) with how long they've waited and the chain behind them ("Apply GeoExponential waits for Finish LinkedIn, which was skipped 3 times"); tasks fixed before what they wait for; deadlines at risk (little slack left); tasks that keep moving (pushed by re-plans N times); inbox items waiting to be sorted, by age. A short "blocked / at risk / drifting" list, each with its fix.
6. **Intensity across the week and month.** A heatmap: days × hours of the day, coloured by hours planned or done (a GitHub-style month grid too). Peaks, empty stretches, late nights ("4 days this week past 23:00"), the longest stretch without a break, how even the load is (the most loaded day against the average).
7. **What the tasks I do have in common, and the ones I skip.** Done-as-planned, moved and skipped rates by project, by length of block (15m / 30m / 1h / 2h+), by time of day, by weekday, by how far ahead of the deadline, by whether it was fixed or placed by shed, by whether it was ticked early. Plain findings, not a model: "blocks after 21:00 are skipped 3× as often", "SD blocks of 2h+ are partly done 60% of the time", "Career tasks get pushed until 2 days before their deadline". Enough data first (say 3 weeks), with the counts behind each finding.
8. **How accurate the routine is, and how often it changes.** For each routine event: how often it happened as set (no change that date), was moved, shortened, cancelled or worked during; how often its time was changed in the routine itself (version tree); commutes against what was logged around them. "Dinner moved on 6 of 14 days, usually 30–60m later": a hint to change the routine itself.

**More data points worth having**

- **Estimate accuracy:** for finished tasks, hours logged against the estimate, by project ("SD tasks take 1.4× their estimate"); suggested when adding a task ("similar tasks took 1h20").
- **Forecast:** at the recent pace, when each project finishes, against its deadline ("SD: done Dec 17 at this pace; exam Dec 15").
- **When work happens before a deadline:** hours done in the last 2 days before deadlines against earlier ones (cramming).
- **Focus and switching:** blocks per day, subjects per day, the average unbroken stretch on one task; days with many short blocks against few long ones (the plan's "prefers big single-subject blocks" setting, checked against what happened).
- **Ticking habits:** how long after a block ends it gets ticked (`at` against the block's end), blocks never ticked, early ticks; whether Today's check-ins are being used at all.
- **Re-plans:** how often, at what time of day, and what triggered them; the days that needed most.
- **Reminders:** streaks and kept rates per reminder (core/reminders.ts `reminderStreak` already does it), late ones.
- **Day results over time:** the per-day "done of planned" as a line, and the hours put back into the plan each day (the debt that rolls forward).
- **Capacity vs reality:** the hours set as available on each weekday against the hours actually worked on that weekday, to suggest truer capacity.
- **Inbox flow:** items in and out per week, and how long they sit.
- **A weekly summary:** one short paragraph, written from the numbers ("Good week for SD (9h, 85% as planned). Career slipped: 3 of 4 blocks skipped, all after 21:00. 6h free next week, mostly Thursday."), copyable.

**How to build it:** a core module (core/insights.ts) of pure functions over the log, the plan and the version tree, tested like today.ts; Review gets sections in this order: summary, where the time went, plan kept, time left and where to find more, holding up, intensity, patterns, routine; each also an MCP tool (shed_insights) so an agent can answer "where did my week go". Start with 1, 2, 3 and 6 (the data is plain), then 5 and 8, then 7 and the forecasts (they need weeks of data).

## Next: pomodoro (user wish, 14 Dec 2026)

A feature on top of the app first, with very little integration; ways to use it across the app come later.

- **"Use pomodoro for this":** from the current context (the time left in the block on now, or the next task's block), work out the best focus/rest split from now to the block's end. A 45m task might be 20 work · 5 rest · 20 work, or all of it in one go and finish early. Short blocks get no break.
- **A Pomodoro panel** (a view in the dock), easily set from where you are: Focus, Today's current block, a task's Selection, a palette command ("Pomodoro for this"), with the time left on the task or the time until the next one filled in.
- **The look:** a nice UI with good graphics: the focus and rest periods ticking, where you are in the cycle, what comes after.
- **Later ideas:** a "tire factor" (breaks get longer as the day goes on); logging the focus periods as the block's check-in; sounds or desktop notifications at each switch; breaks that line up with events.

## Next: keyboard control everywhere, and text editing keys like Emacs and Vim (user wish, 11 Dec 2026)

The user wants more keyboard control in general, more than the app has now, and keys for editing text that go past what a browser text box does: a mark, editing in modes, and customization like Vim and Emacs. Built so far: the keymap (keymap.ts: scopes, `cmd:` actions, keys you set in Keyboard shortcuts, single letters only outside text boxes), the palette, one selected task with its commands, the block and status commands.

- **The rule for this phase (user, 11 Dec 2026):** clean and ergonomic, and the same everywhere: the whole app has one keyboard "flow" (the same key means the same thing on every page, focus moves in a predictable order, nothing is a dead end that needs the mouse). The UI may give way to make it keyboard friendly, but only in some cases, and **each such change is asked of the user first**.
- **The model: modes, a mark, presets (the user, 11 Dec 2026).** Emacs, Vim and plain keys are not three fixed sets of keys; they are starting points you change freely: start with Emacs and change any key, start with Vim and change any key. What sets them apart is only this:
  - **Modes.** A mode changes how every key is read. Vim has several (normal, insert, visual…: `d` deletes in one and types a "d" in another). Emacs and plain keys have one mode where every key always means the same.
  - **The mark.** Emacs has a mark: a selection you steer from the keyboard, with memory (it stays where you set it while the cursor moves, can be swapped with the cursor, and feeds a kill ring). Plain keys have none; Vim's visual mode is its own take on it.
  - **So the keyboard settings are:** a list of modes you can add or remove (one by default), each with its own keys, and which key moves between them; the mark on or off; and keys for every action in each mode. **Emacs and Vim are presets** that fill these in: Emacs = one mode, the mark on, its keys; Vim = normal, insert and visual modes, the mark off (visual mode instead), its keys and the keys between modes. After picking a preset everything stays editable, and Keyboard shortcuts shows what you changed from it.
  - **For the app:** the editing core (text-edit.ts) already takes the mark as part of the state; modes go into the keymap (an action's keys are per mode; a mode has a name, a cursor look and which keys type text), the dialog gets a mode picker per section and "add a mode", and the current mode shows at the box's edge. Plain keys stay the default.
- **Built (11 Dec 2026), first round:** the editing core (core/text-edit.ts: moves, a mark and its region, kills joined in a row, a kill ring with yank and yank-pop, transpose, case; tested per command) and its keys in every text box (components/text-keys.tsx, one capture listener at the root, so the editing key wins in a box; changes go through the browser's own editing, so Ctrl+Z in the box undoes them). Keymap scope `text`, with presets: Default (none) and Emacs (Ctrl+F/B/N/P/A/E, Alt+F/B/</>, Ctrl+Space, Ctrl+G, Ctrl+D, Alt+D, Alt+Backspace, Ctrl+K, Ctrl+W, Alt+W, Ctrl+Y, Alt+Y, Ctrl+T, Alt+U/L/C), chosen in Keyboard shortcuts, each key changeable, with a note on the app keys it hides in a box. In a one-line box Ctrl+N/P move the list's row (the palette). Alt+X opens commands (M-x), also from a box. Kills go to the clipboard too.
- **Decided (the user, 11 Dec 2026):** in a browser, the Emacs keys browsers keep (Ctrl+W, Ctrl+N, Ctrl+T) are swapped for others, with a note saying so; the palette's keys change with the preset (with Emacs, tree mode and next match move off Ctrl+E and Ctrl+G); Alt+1–4 for Today, Plan, Schedule, Review and F6 / Shift+F6 between the sidebar, the main view and the panel; the mouse-only parts before Vim.
- ~~**Left for the editing keys**~~ (done 12 Dec 2026, core/text-modes.ts, keymap.ts, keys-dialog.tsx, text-keys.tsx):
  - **Modes:** one grammar for every mode (counts, operators with motions, a character argument for f / t / r, chords, `.` repeating the last change with its typed text). Text keys are kept per mode (`text:<action>@<mode>`).
  - **Keyboard shortcuts:** a tab per mode with its settings (keys type text, selects, the cursor's shape, the start mode), adding and removing modes, the mark on or off, and chords pressed or typed (`g g`, `ctrl+x ctrl+x`).
  - **The Vim preset:** normal, insert and visual. A box starts in insert; Esc goes to normal, and a second Esc does the app's Esc. `u` and Ctrl+R are the box's own undo.
  - **At the box's edge:** the mode, a pending command ("d2") and "mark" when the mark is set and empty. The cursor takes the mode's shape (`caret-shape`).
  - **Chords:** Emacs's Ctrl+X Ctrl+X exchange works in the desktop app only, since a browser's Ctrl+X kills the region and a whole binding wins over a chord.
  - **Not done:** Vim's registers other than the kill ring, `%`, text objects (`ciw`), macros, `:` commands.
- **What still needs the mouse (audit, 11 Dec 2026):**
  - Painting: ~~the Week grid (Schedule → Routine)~~ (done 11 Dec 2026: one Tab stop with a cursor cell; arrows, Shift+arrows stretch a range from where it started, Home/End, Space or Enter applies the tool, Esc drops the range; keymap scope `grid`, shared by every grid). ~~The timeline's paint days~~ (done 11 Dec 2026: one Tab stop, arrows between days, Shift+arrows a range, Space paints it or opens the day). ~~Schedule → Dates~~ (done 11 Dec 2026: one Tab stop, arrows a day, up and down a week, Shift+arrows a range, Enter picks the day or the range). ~~The week-grid dialog and the weekday bars~~ (done 12 Dec 2026: the same `grid` keys; the bars are one Tab stop, Shift+←→ a range of days, ↑↓ half an hour on each).
  - ~~The Plan calendar's blocks~~ (done 11 Dec 2026: one Tab stop for the week's blocks, arrows between them, Alt+arrows move an outline 15 minutes or a day, Enter places it or opens the task, Esc puts it back). ~~A time range by keys~~ (done 12 Dec 2026: Shift+↑↓ from a block stretch a range 15 minutes at a time, Enter opens it as the slot bar; a week with no blocks is one Tab stop with a time cursor). Left: resizing a block (the mouse can't either).
  - ~~The graph view~~ (done 12 Dec 2026: one Tab stop; arrows go to the nearest item that way (lib/graph-nav.ts), Enter opens it, Space folds a group; L links from the item, then arrows and Enter pick the one that waits; N / Shift+N pick its links, Delete removes one).
  - ~~Getting around~~ (done): Alt+1–4 and F6 / Shift+F6 (11 Dec 2026); ~~the same arrows in every list~~ (12 Dec 2026, roving.ts `data-keylist`: ↑↓ between the rows of Today's agenda, Review's sections and Schedule's lists, onto the same button).
  - ~~The task panel~~ (done 12 Dec 2026, roving.ts): each button group (radio groups, toggles, the actions, Move up / down / to…) is one Tab stop, arrows inside; in a radio group an arrow also picks.
- **Everything reachable by keys:** walk each page and list what still needs the mouse (the calendar's blocks and drag, the Week grid's painting, the timeline's days, the slot bar, Schedule's lists, the task panel's fields and buttons, dialogs). Give each one a command or a key: move between the page's areas (a key to cycle focus between the sidebar, the main view and the panel), arrows within a list or grid, Enter to open, and the hints shown next to them (from the keymap, in the revamp).
- **Text editing keys in every text box** (task names, notes, quick add, the palette's search, the plan's text, the event changes text): a new keymap scope `text`, with actions that act on the box's text and cursor, so they work in the browser and the desktop app alike:
  - **Moves:** by character, word, line, start and end of the text; by sentence or paragraph in the multi-line boxes.
  - **A mark and a region (Emacs):** set the mark (Ctrl+Space), the region runs from the mark to the cursor and is shown selected; kill (cut) the region, copy it, kill to the end of the line, kill a word back; a kill ring with yank (paste) and yank-pop (go back through earlier kills). Transpose, upcase, downcase a word.
  - **Modes (Vim):** normal, insert and visual in a text box, the mode shown at the box's edge; motions (`h j k l w b e 0 $ gg G`), operators with motions (`d c y` + motion, `dd`, `cw`), counts (`3w`), `.` to repeat, `u` and Ctrl+R undo and redo inside the box (the plan's undo stays on the app's keys), `x`, `p`, `o`, `A`, `I`. Esc leaves insert mode; a second Esc (or the key you choose) does what Esc does in the app (close, go back).
  - **Presets and customization:** a choice in Keyboard shortcuts between Default (the browser's own), Emacs and Vim, each a set of `text` bindings you can then change one by one, as the other keys are; chords (Ctrl+X Ctrl+S, `g g`) in the keymap; reset to the preset.
  - **Watch:** the browser keeps some keys (Ctrl+W, Ctrl+N, Ctrl+T: desktop only, as `BROWSER_RESERVED` says), and Emacs keys clash with the app's own (Ctrl+K opens the palette, Ctrl+P, Ctrl+E): in a text box, the preset wins and Keyboard shortcuts says which app keys it hides, with another key offered for them. IME and phone keyboards must keep working: the presets are off on touch. Undo inside a box vs the plan's undo needs one clear rule. Single-line boxes (Enter submits) and multi-line ones (Enter is a new line) behave differently in Vim's `o` and `j k`.
  - **Shape:** one small editing core (text, cursor, mark, kill ring, mode, last change) as pure functions with unit tests per command, and a hook that attaches it to an `<input>` or `<textarea>` (keeps React's value in step, as `useDraftText` does). No editor library unless it stays small; CodeMirror only if the plan's text box needs it anyway.

## Next: UI revamp, a hacker-ish, straightforward look (user wish, 5 Dec 2026)

The app looks like most sites built with shadcn today: rounded cards, soft shadows, muted greys, icon buttons, generous spacing. The user wants something plainer and more direct, closer to a terminal or a tool than to a product page.

**Direction:**
- **Type:** monospace everywhere, or at least for numbers, times and the task lists; one size scale with few steps.
- **Surfaces:** flat. No shadows, no gradients, square or nearly square corners; 1px lines or nothing to separate things instead of cards inside cards.
- **Density:** tighter rows and spacing; more of the plan on screen at once (Today, the task browser, the week).
- **Colour:** a dark base with a few strong colours used for meaning (now, late, done, fixed), not decoration; project colours kept but flatter.
- **Words over icons:** labelled buttons and `[brackets]` / key hints (`u undo`, `/ search`, `a add`) where an icon alone says little today; keyboard first, with the shortcuts visible.
- **Text as UI:** lean on what's already textual (the plan text format, the Schedule command box, Add a task's one line, the search language) and show results as plain aligned text where that reads better than widgets.
- **Motion:** little or none.

**How:** the theme lives in `globals.css` (CSS variables) and the `src/components/ui/` kit (shadcn on Base UI), so most of it is a new set of tokens and restyled primitives, then a pass over each view. Same build for the web app and the desktop app.

**Simpler and consistent (user, 12 Dec 2026; replaces "same layout for now"):** simplify the UI around three ideas, used the same way everywhere, with little redundancy. What each means is a proposal, to settle with the user before building:
- **Panels:** a few fixed areas, the same on every page: navigation, the main view, and a side panel for the selected thing (task, event, day). F6 cycles them (phase 7). No floating boxes holding whole editors.
- **Tabs:** one row of tabs per area for its sub-views (Schedule's Routine / Dates…), all looking and keyed alike; no tabs inside tabs.
- **Solid views:** each view is a full, stable page with one job, and stays put while you work in it; no cards inside cards, no popovers that are really pages.
- **Little redundancy:** one place per job. Known duplicates to settle: the three places to plan (Week tab, Schedule, the Plan sidebar's tasks), the sidebar boxes the calendar makes redundant (calendar phase 4), Peek vs Today, the task browser vs Projects' tree, actions offered both as buttons and in menus.
- **Steps before the restyle:** map the user's flows (set up the term, add and adjust tasks, plan the week, run the day, review); list every view, panel, dialog and popover with what it shows and edits, and mark the overlaps; propose the panels, tabs and views (a sketch) to the user; then the restyle steps below on that layout.
  - ~~Flows, inventory, overlaps, sketch~~ (done 12 Dec 2026; reworked the same day to the user's panel model): the proposal page https://claude.ai/artifact/7usTfumJa8H6ESPmY3Fr9T (private). **Fully paneled, like raddbg:** the window is a tree of panels, each panel holds tabs, each tab is one of eleven set views (Today, Selection; Tasks, Week, Timeline, Graph; Routine, Dates, Places, Plan settings; Review). Today, Plan, Setup (today's Schedule) and Review become default layouts that match today's pages. One top bar, a status bar; Selection takes over the floating editor, the pencil drawer, the day box and the asides. **Decided (user, 12 Dec 2026), all as recommended:** layout edits kept per layout and per device, with Reset and Save as new layout; one copy of each view, Selection can be pinned; our own docking code, no library; docked only, no floating panels; the palette stays an overlay and gains view and layout commands (Tree mode stays); row icon buttons replaced by ✓ plus keys and Selection; on a phone one panel with the layout's tabs; Schedule renamed Setup, Accept this plan in the status bar and Review.
  - **Build order:** (1) ~~panel tree, tab strips, layouts and keys, current screens wrapped as views~~ (done 12 Dec 2026, branch `panels`: lib/dock.ts, dock.tsx, use-layouts.ts, layout-tabs.tsx; a status bar with the hours over; Selection shows the task, a day or the issues; the header the same in every layout. Left for later steps: Today's own floating editor, the File menu, Accept in the status bar, the palette's Split / Layout commands beyond the ones added); (2) ~~Selection takes the floating editor, the pencil drawer, the day box and the asides~~ (done 12 Dec 2026: selection-slot.tsx, an owner store; Dates', Routine's and Today's time-range details render into Selection through a portal and stay in their view when no Selection view is open; Today's tasks open there with their block; Projects' pencil and sliders open the one editor, the sliders with More settings unfolded; Show in Tasks opens the task there too; the routine's summary (hours per day) stays in Routine; old place names in help texts renamed. Not done: pinning a Selection copy, the Week view's time-range bar still inline in Week); (3) ~~Plan's sidebar split into Tasks and Setup's views, Weeks + Days + paint days into Timeline~~ (done 13 Dec 2026: the old sidebar's sections go each to its view through AvailabilityPanel's `parts`: Plan settings has the modifiers, Horizon and Approximate; Routine the typical week as text, Recurring and Events under its grid; Dates Known changes and Markers under its calendar; Places its own view; the palette's jumps open the view holding the section; the Timeline view stacks the timeline with its paint brush, the weeks and the days; a layout's * counts panels, tabs and sizes, not the tab showing); the leftovers (done 13 Dec 2026): a File menu in the top bar instead of its row of icons; Accept this plan and when it was accepted in the status bar; Today's rows and the palette's rows keep only ✓, the block's other actions in Selection (with their keys) and the palette's behind Tab; Week's time range in Selection; Selection pinned to a task (Pin, a `pin:<id>` tab under Selection); (4) ~~the restyle~~ (done 13 Dec 2026, steps below: one dark theme in `:root` (light tokens dropped), blue-grey base with panels a step lighter, 2px corners, shadows off through the theme, square scrollbars; the kit's controls 28px tall, square switches and slider thumbs, cards and dialogs with a 1px border, dialogs dim without blur; pill chips square; Accept left Today for the status bar and Review. Contrast checked: text 14.2:1, muted text 6.0–7.2:1 on every surface, the primary button 12.7:1, the focus ring 7.9:1. Phone checked at 390px. Not done: the reference board's screenshots (the rules came from the three apps as known, no pictures pulled), and the desktop app, which I don't launch (the user's daily session).

**Decided (user, 5 Dec 2026):**
- ~~Same layout for now~~: replaced on 12 Dec 2026 (above).
- Dark only: no light theme (drop the light tokens and any theme switch).
- References: wassimulator's Blick, Voidstar's File Pilot, Epic Games' RAD Debugger (raddbg). Handmade-style tools: dense, flat, fast-looking, monospace-friendly, colour used for meaning.
- The phone layout stays as it is (it takes the new look through the shared tokens, nothing phone-specific).

**Steps:**
1. ~~Reference board~~ (done 13 Dec 2026, from the user's screenshots): `docs/reference/` (Blick, File Pilot, raddbg and its palette) with the rules and the gaps left. Proposed follow-ups there, not built: a key footer in the palette, the focused view's keys in the status bar, shortcuts in the File menu, the status bar coloured by state, a + on view rows and tab strips, and (a change to the 5 Dec decision, ask first) sans for the chrome with mono for data.
2. Tokens: a new dark palette and type scale in `globals.css`; corner radius to 0–2px; shadows off; the font (a monospace for data, and decide whether it's monospace for everything).
3. Primitives: restyle `src/components/ui/` (button, input, select, tabs, toggle, switch, dialog, tooltip, badge, card) flat and compact; check every view at that point, since most of the look comes from here.
4. Views, one at a time: Today, Plan (calendar, Projects, the graph), Schedule, Review, the task browser and editor, the header, dialogs, the capture window. Tighter spacing; labels or key hints where an icon alone says little.
5. Check: contrast (WCAG AA on the new palette), the phone layout, the desktop app.

## Next: keyboard-first views and consistent selection (user, 16 Dec 2026)

Follow-up to the keyboard pass and the panel revamp above. Keep the existing named commands, keymap, mark/range, and selection panel work; this is about making the views behave consistently and keeping common edits on the keyboard.

- **Time entry and task editing:** make the time picker's words (`now`, `next 15 minutes`, `in one hour`, etc.) case-insensitive. ~~Add keyboard commands/actions for changing the selected task's due date, duration and other common fields; extend the task action list opened with Tab.~~ (built 22 Dec 2026) Treat this as a first pass toward a broader keyboard-use redesign, not a finished command language.
- **Space-insensitive time picker (user, 17 Dec 2026):** in the custom time picker (`TimeField` / `readTime` in `src/core/quick-time.ts`), accept spaces between hours and minutes so typing e.g. `20 30` registers as `20:30` without needing to type a colon.
- **Plan tree:** remove the inline task-name input from each node. Nodes show the title and existing buttons; rename through the Rename command (F2).
- **Selection as a shared point of reference:** in Plan and Today, show which task is selected, keep it selected for subsequent key commands, and scroll it into view (center it when opening/switching views). Support extending a marked range from the current highlighted item.
- ~~**Projects view:** simplify its buttons and information, make it more consistent and keyboard-friendly, and borrow the useful list/tree behavior from Browse.~~ (built 22 Dec 2026, waiting for the user's test: one button per row, icons in the header, Home/End, commands Add a part, New project, Tasks as text. To ask: Enter on a row makes a new task below, while in the other lists it opens the item; kept as it was)
- **One view per selected kind:** remove view-specific generic selection panels. A task opened from Plan or Today should use the same task view. Events and routine items should open their own detail view (which may share the same panel area); ranges should have a dedicated range view. Keep selection transient if useful, and allow a task and event to remain open together where the panel layout supports it.
- **Tab navigation:** add key bindings to jump to tab 1–4 in the focused panel, analogous to Ctrl+number in Chrome; make the bindings configurable in Keyboard shortcuts.
- **Today range creation:** remove the remaining old left-side range panel paths. Creating a range should open it in a new tab with the included items selected, while allowing reuse of an existing tab when appropriate. Improve the range view's keyboard flow, including a keyboard route from the time summary to the embedded task lister/search. Replace the crowded apply summary with a clear before/after diff: items already in the range, items entering or leaving, and task time that grows or shrinks.
- **Consistent keyboard interaction:** bring Today, Focus and the slot-range picker in line with the app's shared list and picker behavior. The timeline should behave like selectable rows, and range selection needs a clearer, less crowded UI. Search should be available by the same app-wide binding, scoped to the current view/list (Today, Plan week, etc.), so it filters visible items rather than making the user search all tasks and mentally match results.
- **Task colors:** remove per-task color overrides. Top-level tasks without a project may have a color; tasks in a project inherit that project's color, including after moving between projects. Keep project colors; consider group colors only if a concrete use case emerges.
- **Subtle task content indicator:** add a very small, understated cue (such as an icon, status light or three dots) to tasks with content in Links or Notes, as a quiet reminder that there's more to the task.
- **Plan Week and change details:** refresh the Week view layout, responsiveness, hover/focus states, today's date and time indicators, borders and truncation. Move fixed-task/plan-change summaries out of the main timeline UI into a secondary list or details view, in both Week and Today.
- **Graph layout changes:** resizing or repositioning the graph in response to edits feels too aggressive and makes the graph hard to use. Make those layout adjustments less disruptive and more predictable while changing things.
- **Work-during regression:** the feature and its initial implementation are already recorded as done above (10 Dec); investigate the reported case where a chosen amount such as 30 minutes becomes a fixed 45-minute slot and cannot be changed. Fix the regression/behavior if reproducible.
- ~~**Same-task sessions:** merge adjacent Today timeline sessions for the same task into one visible block where that preserves the actual planned interval and check-in behavior.~~ (built; in the Week too, 22 Dec 2026)
- **Timeline edits and history:** fix editing of the currently ongoing slot, and make undo/redo restore the corresponding plan as well as task edits. Review how project versions and timeline changes interact so undo returns to the last plan state, not only the last task action. Check that completed or rescheduled work appears consistently in Plan Week, including past slots.
- **Current-time leeway and predictable edits:** allow a small configurable or well-defined grace period (around five minutes) when allocating or changing a slot around the current time, so a minute boundary does not skip the usable remainder of a quarter-hour. Keep past-time changes possible through deliberate user actions. In general, the current time should not make otherwise identical timeline edits behave differently; handle genuinely time-sensitive cases explicitly instead of letting the clock silently dictate how a change is applied.
- **Time-left preview:** show hours and minutes in the small task preview (for example, 1h 30m), matching Today rather than showing 90m.
- **Browse action bug:** fix Tab-to-actions returning to the lister instead of opening actions for generated tasks and events.
- **Routine: a range's edit leaves a second card** (found 16 Dec 2026, already on `fbacddc`): in Setup → Routine, open a range (Edit Jan 20 – Jan 22) and pick Arrive (type 17:00, Enter). The time is saved, but the view then shows the routine's card twice: the old one frozen with its picker still open, and a new one with "from 17:00". Its E2E (before-more-days.spec.ts, "a range's dates and travel times are edited in place") is `test.fixme` until fixed.

## Next: the 20 Dec 2026 dump (user, from growing the routine; to sort and agree on before building)

Grouped by kind. "Overlaps" points at an entry already above, so nothing is built twice.

### Bugs (do first)
- **The slow-plan notice shows to the user** ("Many 'after' links across many days make planning slow (1278 day-by-day checks)…"). It should not appear. Instead the app rewrites tasks that link with "after" into dates itself: a deadline on the first task and a start on the next, when the dates are known. That is the faster path, so the user never sees a warning. Check which "after" links can be turned into dates without changing the plan (a fixed deadline on the first; a start on the next that cannot start before it ends), and keep the link where it can't.
- **A stray box stays on the routine calendar after creating something** (screenshot: an empty outlined box at Mon 09:00, next to the selected 08:30–09:30 block on Tue). The draft or selection outline is not cleared when the create ends. Related to the open "a range's edit leaves a second card" bug in Routine; look for the same cause (a draft kept after commit).
- **Renaming an event re-plans.** "Planned in X ms" shows while an event name is typed. A name is not a plan input: change it without touching the plan version (or debounce it, and skip compile when only labels changed).
- **Events with a time and a length that are hard to see** on the routine calendar (short ones vanish). See "marker events" below.
- **The graph jumps** when something changes (it repositions and ends out of place). Already in the keyboard-first list as "Graph layout changes"; add: keep the viewport where it is when the graph re-lays out.
- **Switching layouts is slow** (user, 21 Dec 2026). There is a noticeable delay between pressing the layout button or its key and the layout changing. It should be instant and feel crisp. Measure first (profile the click or key to paint: the layout store write, the dock re-render, views mounting and unmounting, a re-plan or engine call triggered by the switch, a persisted write on the main thread), then remove the cost: keep views mounted or cheap to mount, render the layout before any other work, move storage to idle time. Add a check with a budget (an E2E or perf test timing a switch with the example plan and the big fixture).

### Routine: what you see, and how events repeat
- **Choose what the routine calendar shows.** A simple toggle or filter by event kind / category, so lunch, shower and dinner can be hidden and the bike and classes are what you see. Saved per view.
- **Marker events.** An event can be shown as a marker (a small flag at its end) so a short or tight one is readable. An option on the event, "show as a marker".
- **Conditional colour (as in Notion).** Rules like "events of kind exam get this colour", colouring the day. The highlight a routine gives today is too strong: softer, perhaps a gradient.
- **Repeat patterns that aren't a week.** For example: bike 2 days (first 1h30, second 1h), rest 2 days (the two rests may differ), repeat indefinitely. A cycle of N days, each with its own event or length, anchored on a start date. When class days exist, a weekly routine still fits; this is for the weeks without class. Overlaps "Routines that follow others" and the repeating-groups work (d89e24a). Decide whether a cycle is a new rule kind on a routine event or a group with an order.

### Single events that generate tasks, and long events
- **An event can generate tasks** (a trip generates "Pack" before it). Today only routines at their range borders offer a packing task, and that doesn't fit every trip. Per event: "generates a task" with a name, a length and an offset from the start or end. Overlaps "Packing before each trip" (line ~387) and `generates` on repeating events.
- ~~**Events across days**~~ (done 22 Dec 2026, the smaller things step 8; tasks across days not planned) (a night flight Europe → America). Useful for long trips, not a high priority, and risky: the engine treats a date as a calendar day. Do it only if it can be a split into two day-parts from one event on compile. Overlaps "Time zones on events" and "Arrive at / leave at" under Smaller model items.

### Dates from other things
- **Use markers, events and tasks as date references.** In any date field: "the day before Exam", "Exam's deadline", "end of that task", "last day of that task", "that task + 1 week", "this event". Novice case: one day before this exam. Extends "Event-linked deadlines and deadline times" below, beyond events to tasks and markers; one reference model instead of `deadlineMarker` / `deadlineEvent` / follows.
- **Events (and markers, reminders) related to a project** (user, 21 Dec 2026). Not necessary, but it ties reminders, events and tasks to the same project. The trigger: while making the tasks for an exam's study, the user kept checking the exam's separate event, linked to the project only by name and by memory.
  - **Model:** an optional `project` on an event, marker and reminder (a project id; not in the solver, so no plan change). Events inherit nothing from it by default; it is for grouping, colour and navigation.
  - **UI:** set it in the event's editor and by text (`#SO` as tasks already do); the project's view lists its events, markers and reminders next to its tasks (the exam, with its date and countdown, at the top); an event shows its project tag; the task panel of a task in that project shows the related exam ("Exam · Jan 14 · 24 days"); filters by project in the routine calendar, Today and search. Palette commands to set and clear it.
  - **Links to other items:** the natural target of a date reference ("the day before Exam"), of event-linked deadlines, and of "event generates a task" (the generated task lands in the event's project).
  - **Watch:** plan-text round trip and ids by content (text-ids.ts), ICS export unchanged, and a moved or deleted project must not leave a dangling id.
- **Search events like tasks, with categories and dates** (user, 21 Dec 2026; a feature most users would want, not easy). Example: every exam is an event with the category `exam`, all in January; the user wants to ask "first exam" (which one comes first), "first exam in January", "exams in the second / third week of January", "exams once I return" (after the routine changes, i.e. after the range of a routine, a trip or a marker).
  - **Language:** extend the search language (core/task-query.ts and the palette's `/` scope) so it also finds events and their occurrences: `exam` as a category word, plus a date part: a month ("in January"), "week 2 of January", a range ("Jan 5–20"), "after <marker / routine / range / event>" ("once I return" = after the range that ends the trip), "before X", "this week", "next month". Same reader as the date references (step 3), so "after Exam" and "the day before Exam" work in both.
  - **Pickers of order:** `first`, `last`, `next`, `nth` ("second exam") over the matches by date; "first exam in January" = filter then take the first.
  - **Result:** a list of occurrences (date, time, title, category, project, countdown), opening the event on Enter, with "in N days"; also reachable as a palette command ("Next exam"). Understand a mixed query too: tasks and events matched together, grouped.
  - **Watch:** occurrences are generated per date (compile's `layDay`), so evaluate only inside the asked range; keep it fast with a long or rolling end; one-off changes (moved, cancelled) and holidays must show their real state; relation to routines ("once I return") needs a routine range as a date source.
  - **Order:** after step 3 (date reader) and 3b (events in a project make "my exam" queries easier).
- **A lister to search for an event** (user, 21 Dec 2026). Today the search for an event happens inside the date box (the reference field's name completion). Fine for a quick pick, not great. Add a proper lister: a list of events (and markers) with filter by text, category, project and date, opened from the date field ("Browse…") and from the palette, that returns the pick as a date reference. Same query language as the event search above.
- **Simple maths in times and durations.** Typing `30m * 5` or `2h + 15m` is read as a time or length. In the time picker and length fields only; no variables. Overlaps "Space-insensitive time picker".
- **Batch create** with a tiny scripting language: variables, loops, and dates and names computed. Park until the date-reference model above exists, since both need an expression reader (share it with the maths item).

### Plan tab and the tree
- **Show the full path of a task** inside a group: `SO › Section 5 › Problems` (the project tag it already has, then the groups). In Today, Plan, search results and the task panel.
- **Keep the tree open and closed** across leaving and returning to the view (and a restart). Per plan, per tree node.
- **Hide what is done** in the Plan tab and the graph: a toggle "show done", off by default, and a group only if all its children are done. Done projects stay collapsible; a collapse must stick (see the item above).
- **Graph: no sign of done or not.** A done style, plus the toggle above.
- **The graph follows the cursor / selection on the plan** (user, 21 Dec 2026: selecting a task in the plan tree only highlights it in the graph today; the graph should also scroll and zoom to it, without the jumpiness the stable layout just fixed). In the current focus, step 2. Part of "Selection as a shared point of reference".
- **The pencil and the sliders button on a task in Plan do the same thing.** Keep one (or give them different jobs).

### Pages and panels (part of "rethink how the pages fit together")
- **Setup: Week and Calendar as one panel with two modes** (days / one week and dates), as it is now. Events, markers and changes, the text editor at the bottom, and the Routine page each become **their own view**, with a real lister and editing, not the plain list and text box they are. (Built 21 Dec 2026, DESIGN §8.1.)
- **Review from the status bar** ("overdue", "dates free") opens in the Selection view; it should open a Review view. (Built 21 Dec 2026.)
- **Remove the study-plan / flashcards UI** ("Study plan for an exam…", core/study.ts): too much editing is needed after, and it saves little. Take out the task panel entry and the `study:` text; check what plans already use it first (a `study:` line is written out as parts after, so old plans stay valid).

### Order (agreed 21 Dec 2026; the steps are in "Current focus: the smaller things")
1. Bugs: the notice and the after→dates rewrite, the stray box, the rename re-plan.
2. Cheap polish: the tree's open state, the path, show done, the duplicate pencil, hiding events on the routine calendar, removing the study UI.
3. Reference dates and maths (one expression reader); event-generated tasks. Batch create stays parked until the reader exists.
4. Repeat patterns, conditional colour, the page restructure, then phase 8b's rounds 2 and 3.
5. Events across days last.

## Next: solver GPU investigation (user, 16 Dec 2026)

Solver speed is marked done above (native HiGHS and shed's own solver are already available). Separately investigate whether GPU solving is applicable to the current custom solver / HiGHS setup and benchmark it on the larger time ranges that are currently a bottleneck. Keep it as a research spike; only pursue an implementation if measured results justify the added complexity.

## Next: show every block of a task (user wish, 22 Dec 2026)

**The ask:** Today used to outline every block of the selected task. As the selection it was a bug (fixed: one block is marked), but seeing them all is useful. Give it a quick path of its own, a command or something like it. Searching the name isn't enough: names collide.

**Today:** "Find in this view" (view-find.tsx, `matchesFind`) compares the words with names, and with the project's in some views. Two tasks called "Read" both match, and so does any name with the word in it.

**Agreed (user, 22 Dec 2026), not to be built until the user says so:**

- [ ] A command, "Show every block of the task", with a key and a row under `$`: outlines the current task's blocks by its id, never its name, and fades the others, as Find does. Again, or Esc, turns it off.
- [ ] On an occurrence of a repeating task it shows that occurrence's blocks; "every repeat" is a second option.
- [ ] It stays on the task it was asked for while you select others. A "Follows selection" toggle, as on the graph (lib/graph-follow.ts), makes it go with the selection instead; it is a palette command too.
- [ ] It looks different from the selection (one marked block) and from a time range, so the three can't be confused.
- [ ] The same in every view that draws blocks (Today, Week, Timeline, Calendar), with how many there are and their hours, and keys to the next and previous one, also on another day.
- [ ] **A search by what a thing is, not only its name:** the same marking for a wider set: a task with its parts, everything an event makes, or a whole project. Find offers the exact task when several share the name (with its project and dates to tell them apart).

**Done when:** with two tasks of one name, the command shows only the chosen one's blocks in each of the four views; selecting another task changes nothing with the toggle off and moves the marking with it on.

**To decide while building:** whether the toggle starts off (as answered: it stays) and is remembered on the device, as the graph's is.

## Next: make a block longer or shorter (user wish, 22 Dec 2026)

**The ask:** quick ways to change how long a block is: "this is going well, 30 minutes more", or "1h30 for the book instead of 1h". Today it takes too many steps. In general the user wants one flow for the whole app (select, act, the plan adjusts), with extra steps only for complex things, and a quick path into that same flow for what is done often.

**How it fits:** the plan is a result, so the edit goes back in as an input: the block becomes fixed at its start with the new length, and the rest is planned around it, as a drag does today. No solver change.

**Today** (read in the code, not tried on screen):
- **Fix time…** (block-actions.tsx, and `moveBlock` in today-view.tsx) can change the length, but through a day and a time range: you work out the new end yourself.
- **Making a block shorter gives the time back to the same task that day:** `fixBlock` (core/fixed.ts) holds the day's hours at what they were, so 1h cut to 30m leaves 30m of it elsewhere that day.
- **A task at a set time ignores the new length:** `fixBlock` returns after moving the time (`moveSetTime`), before using `hours`.
- **A block made by a time range** is a pin with a `slot`, which `fixBlock` leaves alone; changing its length has to change the range's pin, not add a second one.
- Alt+Up / Down and dragging move a block. Nothing resizes one.

**Agreed (user, 22 Dec 2026), not to be built until the user says so:**

- [ ] **One editor, "Time…",** replaces Fix time…: day, start and length. Its length field takes a change (`+30m`, `-15m`), a new length (`1h30`) or a new end (`until 15:00`), with the quick words the time fields already read. The start stays unless you change it.
- [ ] **Quick paths into it:** the block's actions in Selection; palette commands for the block on now ("Current block: 30 minutes more", and one that asks for the value); a typed value in the current task's actions (`$ +30m`); dragging the block's bottom edge in Today and the Week. No key binding yet.
- [ ] **After `$`,** `+30m`, `-15m` and `until 15:00` change the block; a plain `1h30` still sets the task's length. Each row says which one it changes.
- [ ] **Longer:** the task keeps its size, so the time comes off its later blocks, and the other work that day makes room. With nothing left later, the task grows by the difference and the app says so. Checking the longer block in as done still completes the task.
- [ ] **Shorter:** the rest of the task's time goes to a later day, and the freed time today goes to other tasks.
- [ ] **Shorter when the task is due that day:** ask: "This is due today, and there may not be time for it later." **Re-plan it today** puts the rest later today (and says how much doesn't fit); **This is all it needs** drops the rest, so the task gets smaller; Cancel changes nothing.
- [ ] **What it runs into:** blocks shed planned move without asking; what moved is said, with Undo. Before anything else moves it asks, with the effect: "30m more pushes Lunch to 13:30 (30m later)".
  - A flexible event, or a block you fixed: **Push it**, or **Stop at 13:00**.
  - A set event (a class, a meeting): **Stop at 14:00** first, moving it for that day second.
- [ ] Running past the day's free hours is allowed, without asking.
- [ ] **A repeating task:** only that day's block changes, and what is taken off it stays inside the days that occurrence allows. Every repeat is changed in the task's own length.

**Done when:**
- With an example plan, `+30m` on the current block and on a later one takes one command or one drag, and a test shows the task's total is the same and its later blocks are 30m less.
- Cutting a 1h block to 30m leaves no other block of that task that day (a test that fails today); due that day, it asks.
- A block with nothing left after it grows the task, and Done on it completes the task.
- A block that reaches Lunch asks before Lunch moves; one that reaches a class offers stopping first.
- A task at a set time and a block made by a time range take the new length, with no second pin.
- One Undo takes back all of it, a pushed event and a grown task included.

**To decide while building:** what happens when the pushed event reaches another event, or a flexible one has no room left in its range (suggested: say so and offer only stopping); how "the block" is chosen after `$` when the selected task has several (suggested: the marked block, else the one on now, else the next).

**Not part of this:** a block that is already over ("I did 30m more") is a check-in. "Partly…" accepts more minutes than the block had, but its name hides that; a small follow-up is a "Done, but it took longer".

## Next: simplify the time range panel (user, 22 Dec 2026)

**The ask:** keep the panel, make it simpler. The user dislikes the Apply step, and that each button opens a different piece of UI: clicking a task's name, Focus and Split "all sort of do the same, but they don't". A range should mean one thing: "this is the time I have; choose what may go here, and re-plan it".

**Today** (slot-bar.tsx, core/slots.ts):
- Clicking a task or its **Focus** previews the whole range on it. **Split** adds the task to a tray with minutes per task, and with one task in it the tray's button says Focus again.
- **Clear** (no work there) and **Free & refill** (what's there leaves, the planner fills it) act on the whole range.
- All four open a before/after preview that waits for Apply or Cancel. Above and below are quick ranges, an expandable range field, six filters and a project menu.

**Agreed (user, 22 Dec 2026), not to be built until the user says so:**

- [ ] **One switch per task,** on or off for this range, in place of Focus and Split; the same UI whatever you press, and nothing the panel can do today is lost. More actions only if they turn out to be needed.
- [ ] **What is already in the range starts on.** Opening a range changes nothing. A task left on stays in it; one switched off leaves and isn't put back there. One on has the whole range, several share it, and with none on shed fills it with other work (today's Free & refill). "No work here" (Clear) is one switch on the range itself.
- [ ] **"Only this one" in one step:** a click on a task's name, or Enter, gives it the whole range and switches the others off; the switch adds or removes a task.
- [ ] **What shed fills in by itself** shows in the range but not as switched on, so your choices and shed's stay apart.
- [ ] **shed decides how much each chosen task gets** (today: an even split unless you type minutes).
- [ ] **Full control only when you want it:** you can set exactly how much time a task gets, by dragging the blocks in the range (move, and resize as in "make a block longer or shorter" above) or by typing its minutes. What you set stays, and shed divides the rest. None of it is in the way until you use it.
- [ ] **No Apply step:** a change applies at once. The before/after list shows what it did, after the fact (this replaces the 16 Dec 2026 ask for it as a step before applying; previewing the whole timeline instead would disrupt the UI more).
- [ ] **A visible Undo button** beside that list: one change per press, and pressing again goes further back. It is the app's own undo, not a second history.
- [ ] **A Restore button** goes back to how things were when the range was opened. It takes back only the range's changes, not edits made elsewhere meanwhile, and is one step that Undo can take back too.
- [ ] All six filters and the project menu stay.

**To check while building:** undo must bring back the exact plan shown before, with the range's pins gone, also on today, where a change re-plans from now. How shed divides the time needs a way that keeps the solver linear, with no binary per occurrence (compile or the day layout).

**Done when:**
- Giving a range to one task, to several, to shed, or to nothing uses the same control and takes no confirming step.
- With several tasks on and nothing typed, shed sets the amounts; setting one by drag or by minutes keeps it, and the others share what's left.
- Opening a range and closing it leaves the plan as it was. A task switched off has no block in the range after the re-plan, and one left on still has one.
- After each of these, on today and on a later day, the Undo button brings back the same blocks at the same times (a test for each); after several changes, Restore brings back those from when the range was opened, and keeps an edit made elsewhere in between (another test).

**Order:** after "make a block longer or shorter", whose resizing it uses.

## To discuss: a block and its task are different things (user, 22 Dec 2026)

**Nothing here is agreed; talk it through before building.**

**The ask:** make it clear whether you are acting on a block (this hour, today) or on the task (all of it). It came up with `$ 1h30`: the task's length, or the block's?

**Today:**
- `$` is the current task, and its fields (length, deadline, priority) are the task's; "Current block: …" commands act on the block on now, whatever is selected.
- Selecting a block selects its task. Selection then lists both kinds together: Done, Partly…, Skipped and Fix time… are the block's; Finish the task and Delete the task are the task's.

**Questions:**
1. Should the palette have a separate way to say "this block", beside `$`, or is a word enough (`$ block 1h30`)?
2. Should Selection show the block and the task as two groups, each with its own actions?
3. Should "Current block: …" mean the selected block when there is one, else the one on now?

**Fits with:** "make a block longer or shorter" (above), which only says which of the two each row changes; "Show every block of a task" (above).

## To discuss: an exam and the work for it (user, 22 Dec 2026)

**Nothing here is agreed; talk it through before building.**

**The ask:** an exam is an event (fixed day and time, you attend it, nothing to tick off). The study for it is ordinary tasks. Linking them takes a second step (make the exam, then pick it as each deadline), even when both are already in one project. Cut that step, show the time relation (perhaps in the graph), and make the free time honest: with a packed three weeks before an exam and an empty stretch after it, "200h free" is true and misleading.

**What exists (read in the code and docs, not tried on screen for this):**
- A deadline can follow an event, marker or task, and moves with it: Browse… in the date field, or "the day before Exam" typed (DESIGN §3.8).
- Events and markers can belong to a project; a task there shows "Exam · Jan 14 · 24 days" (§3.9). That line is display only: it sets no deadline.
- A group's deadline is inherited by its parts (§3.6). So one reference on a "Study" group inside the project covers everything under it. This may already be enough for some cases.
- An event can make tasks, e.g. "Pack" (§9 "Events that generate tasks"). They are derived from the event, so they can't be broken into parts and planned like your own.
- Quick add reads "before / after <task>" and calendar days, not an event's name as a due date.
- The status bar's "free" adds up all unused hours to the plan's end (four weeks with a rolling end), whichever side of a deadline they are on (`freeHours`, today.ts). The overcommit summary and `edfCheck` compare work due with time available per deadline, but speak only once something is short.

**Ideas for the link (they can be combined):**
1. **Offer it where the task is made.** A task in a project with a coming exam gets one press: "Due before Exam · Jan 14", in quick add and the task panel. Opt-in, since not every task there is for the exam. Small.
2. **Start from the exam.** On the event (editor, palette Tab): "Add work for this" makes a task or group in its project, already following it. You then split it as any task. Small to medium.
3. **Type it.** Quick add reads "Flashcards 3h before Exam" with an event or marker name, as it already does with a task's. Small; the date reader exists.
4. **A project setting, set once:** "its tasks are due before its next exam", with a per-task way out. Fewest presses, but it can date tasks silently and must say what happens once the exam has passed or there are two. Try 1 first.
5. **The graph shows time.** Exams as milestone nodes, a dashed arrow from the work that follows each, ordered left to right by date; dragging a task onto an exam makes it follow. A real calendar axis is the "Later" in DESIGN §3.7, and much bigger.

**Ideas for the honest free time:**
- **Room before a date:** for a date d, the smallest of (time available from today to D − work due by D) over every D ≥ d. It is how much more work due by d could still fit. Plain arithmetic, no solve. It is an upper bound: it ignores start dates, max per day, dependencies and session lengths.
- **Status bar:** name the tight date first ("3h free before Jan 14 · 197h after") when its room is small, else "free" as today. Open: what counts as tight.
- **On adding or growing a task:** "doesn't fit before Exam: 2h over" (with Quick capture's "Show the consequence before adding").
- **An exam with no work linked** says so, since the numbers can't know about study that isn't written down.

**Questions:**
- Due the exam's day or the day before? Today a same-day deadline can put study after the exam that day, until "Deadline at a time of day" exists. The day before is the safer default.
- Which events offer it: the categories exam / test / final, or any event in a project?
- Markers too? An exam can be either today (`examIn` reads both).

**Fits with:** "event-linked deadlines and deadline times" (below: the follow is built, the time of day isn't); "Review capacity by planning stage" (below) and "Review as insight" question 3 (the room per deadline is the same number; work it out once in core); "Exam markers linked to a course" (Timetables).

**A possible first cut:** ideas 1 and 3, then room before a date in the status bar. The graph after that.

## Next: event-linked deadlines and deadline times (user, 16 Dec 2026)

This extends the existing **Deadline at a time of day** entry under Planner features. Let a task's due time follow a selected event or event occurrence, so moving an exam also moves the dependent task's deadline. Support offsets such as finishing the day before, and use the actual event time as the deadline so planning cannot place work after an evening exam. Reconcile this with the existing `deadlineMarker` and proposed `deadlineEvent` model before implementation; the date-only deadline and `finishEarly` behavior already exist.

## Next: Review capacity by planning stage (user, 16 Dec 2026)

Extend **Review as insight, not only lists** with hours available at successive planning stages: routine capacity; after events and one-off restrictions; after fixed tasks/blocks; then after deadline constraints and the full plan. Show bottleneck days or deadlines alongside later free capacity, so an overdue/shortfall total does not hide hours available after the bottleneck. First verify which intermediate totals the compiler already exposes and what can be computed without changing solver decisions.

## Next: separate the app logic, the engine and the UI (user wish, 12 Dec 2026)

After the revamp, so the UI's new shape is known.
- **Today:**
  - `src/core` (123 files) is the engine: schema, compile, model, solve, layout, plan text, history. It is already plain TypeScript with no React, run in a worker.
  - `src/lib` is the glue: engine client, worker, store, settings.
  - `src/components/planner` (78 files, about 19k lines; today-view 1.8k, work-panel 1.5k) mixes app logic with drawing. 59 of its files import core directly (schema 44, dates 39, schedule 22): views compute rows, build edits and call the engine themselves.
- **The goal: three layers, imports one way only.**
  - **Engine** (core): plan in, schedule and explanations out.
  - **App** (no React, no DOM): the plan's state and undo, the selection, the keymap and its modes, commands as named actions (the plan's edits), and queries the views read ("today's rows", "the week", "the task panel's fields").
  - **UI:** views that render the app's queries and send commands, nothing else.
  - Then a second UI (the native experiments below) sits on the same app layer, and the MCP server runs the same commands.
- **How:**
  - Seed the app layer with commands.ts, schedule-edits and selection.ts.
  - View by view, move what a view computes into app queries, with their tests.
  - An eslint `no-restricted-imports` rule: components import core only for types; core imports nothing above it.
- **For a native UI**, the app and engine must be callable from Rust or C. The options are to embed a JS engine (QuickJS, or V8 through deno_core), to run the TS app headless and talk over IPC, or to port the engine and app to Rust over time. Decide once the experiments show which UI is worth it; the layering is needed in every case.

## Next: small revolutions, native UI experiments (user wish, 12 Dec 2026)

Try a native desktop UI instead of the webview, to see whether it is faster, denser and closer to the reference tools (raddbg, File Pilot, Blick).
- **Ground rules:**
  - Each experiment lives outside the app, as shed-solver does, on the app layer from the step above (or a copy of its data until that exists).
  - One view first (Today, then the Plan week), with real plan data.
  - The web app and the phone stay on the browser UI, so a native UI would be a second UI for the desktop only. That cost is part of the verdict.
- **Candidates:**
  1. **raddbg's immediate-mode UI, copied** (MIT, keep the notice): its UI core (boxes, signals, layout, animation), font cache and draw layer, with its Windows backend (Win32 and D3D11).
  2. **GPUI** (Zed's Rust framework, Apache-2.0): retained views with a React-like model, and its own Windows backend (Zed ships on Windows).
  3. **Clay** (C layout library, zlib): declarative immediate-mode layout that renders through any backend: raddbg's Windows backend, or SDL3.
  - **Backends:** raddbg's Win32 + D3D11 layer for 1 and 3; SDL3 as the portable alternative; GPUI's own for 2.
- **What to compare:**
  - startup, key-to-frame latency, frame time on the 8-week week view, memory, binary size;
  - text quality (fonts, ClearType, emoji), IME, and accessibility (screen readers; immediate-mode UIs have none built in);
  - how much code a view takes, and how the keyboard flow (modes, the mark, F6 areas) fits;
  - macOS and Linux later.
- **Downloads:** raddbg, GPUI and Clay approved by the user (13 Dec 2026). SDL is not approved yet.
- **First pass (done 13 Dec 2026):** `C:\Users\erb\dev\shed-native` (its own git repo; README has the numbers).
  - **What was built:** Today | Selection and the Week grid in panels with tabs, the status bar and the keys, in all three, from an exported example plan (`data/export.ts` runs the engine).
  - **raddbg's layers** (D3D11, DirectWrite): 280 ms to the window, 0.37 MB, about 85 MB of memory; the closest look; the most code per view.
  - **GPUI:** 600 ms, 12 MB binary, about 50 MB; the least code; macOS and accessibility.
  - **Clay on its GDI renderer:** 60–100 ms, 0.29 MB, 8 MB, 4.5 ms a frame; ANSI text only and no DPI scaling, so it would need a real renderer.
  - **Not yet:** live edits through the engine (needs the app layer above, or IPC), IME, accessibility, macOS.
- **Second pass (done 13 Dec 2026):** live edits, through the engine as a child process.
  - **The engine:** `data/engine.ts` keeps an example plan in memory and answers a line protocol, built on `src/mcp/tools.ts`, which is the nearest thing to the app layer today. Its live plan is in view about 0.5 s after start, and a re-plan after an edit takes 15–40 ms.
  - **In all three:**
    - the Today, Plan and Review layouts, with the Tasks and Review views;
    - check-ins with Shift+D/P/S, task done, undo;
    - a palette that adds tasks and runs schedule commands;
    - a red status bar when overcommitted.
  - **Code:** the two C ports share one model (`common/app.h`). raddbg 510 lines, Clay 359, GPUI 567 (its model included).
  - **Left:**
    - moving blocks;
    - the Dates and Routine editors;
    - text fields beyond the palette (IME, accessibility);
    - a real protocol in place of the MCP functions.

## Archiving old work (user, 18 Dec 2026)

With a rolling horizon the plan never ends, so done work piles up forever.
- **Archive:** done (or dropped) work that finished long ago leaves the plan: hidden from every view, search and the palette, out of compile. Kept for Review, stats and the log (and restorable), or cleared for good. A whole project can be archived too.
- **"Going stale" list:** a task untouched for 15 days (no edit, no logged time, not done) goes to a reminder list: "Archive", "Keep" (resets the clock), or "Done". The 15 days a setting. Done work could archive by itself after N days.
- **Watch:** archived tasks are still referenced by the log, accepted plans and `after` links; compile must treat an archived prerequisite as done. Sync and the version tree keep them (archive is a field, not a delete), unless cleared.

## Sync: what's left (built 5 Dec 2026; DESIGN §5.3)

Hosted at https://shed-snowy.vercel.app (Vercel + Neon), accounts with Better Auth, end-to-end encrypted sync in the web app and the desktop app, review mode. Left:
- ~~**Investigate and fix `bad piece id` on sync (user, 17 Dec 2026)**~~ (done 18 Dec 2026): log entry ids can hold a task's id, and generated tasks' ids have `@` (`auto-done:<part>@<date>` from "done once it's over" on a part of a repeating group pinned at a time; `migrated-<task>-…` from v2 plans), so `log:<entry id>` was refused, and the same push failed every sync after. Piece ids now come from `sync/ids.ts`: an id that fits stays as it was (pieces already on the server still match), any other is `<kind>64:` + base64url, or `<kind>h:` + a 128-bit hash when that is too long; plan ids likewise. Client-only, so it works with the server as deployed. Tests: the repro, and properties over random ids and every example plan with all its generated ids (`sync/ids.test.ts`).
- ~~**Clean sync and override from this device on error (user, 17 Dec 2026)**~~ (done 18 Dec 2026): Sync → Account → "Clean sync and override from this device" and the palette command ask first, then the server drops this plan's pieces (`POST /api/sync/clear`: the plan stays yours, the passphrase and other plans stay) and this device uploads its copy from the start; other devices get it from where they were. A bad piece no longer stops a sync: what the server wouldn't take is left out before sending (a push it turns down with 400 is halved until the culprits are found), a piece that doesn't open is left out when others open (or once the key is checked to be the account's), and the Sync dialog says what was left out. Needs the server deployed (the `clear` endpoint) for the button; the rest is client-side.
- ~~**An edit on the phone can lose what only the desktop knows**~~ (done 22 Dec 2026, both ways: `web` has `main`'s schema, and either build keeps fields it doesn't know when it reads a plan, `core/read-plan.ts`; live). Found 22 Dec 2026. `web` keeps only the plan fields in its own schema, so a synced version loses the others there (colour rules, cycles, marker flags, project links of events and markers, date references, the rolling end, far days by week, `overlap`, `edge`/`id` of what events make), and an edit made on the phone comes back to the desktop without them. Fix: bring `web`'s schema up to `main`'s, or keep unknown fields when reading a synced version.
- **Emails** (Resend or similar; needs an account and a sending domain): verify the address, reset a forgotten password. Until then a forgotten password means a new account (plans stay on the devices).
- **The phone:** check installing the hosted web app (Add to Home Screen) and syncing on a real phone; Capacitor later for real notifications.
- **Plan switcher:** the app shows one plan; opening another from the account replaces it on that device (the old one stays stored, unreachable without Import). A list of this device's plans to switch between.
- **Devices list** in Sync settings (from the refs pieces: name, last seen) and removing one.
- **Big first uploads:** a 25 MB plan sends thousands of versions; check the time and the size on the server, and consider trimming old versions (history pruning) before or after.
- **Sign in with Google / GitHub** (Better Auth social providers) if people ask.
- **A custom domain** instead of `shed-snowy.vercel.app` (change `HOSTED` in `lib/sync-api.ts` and `BETTER_AUTH_URL`).
- **Vercel's Hobby plan** is non-commercial: Pro before charging anyone.
- **Pushes and Vercel (22 Dec 2026):** `main` is the desktop version and can be pushed: `vercel.json` there turns its deployments off (don't remove it). The phone version ships from `web`, Vercel's production branch since 22 Dec 2026: a push there goes live.

## Next: a landing page (user wish, 5 Dec 2026)

A public page for people who don't know shed yet, on the hosted site:
- **What it is** in a line and a picture: a planner that decides how many hours go to which task each day, around your calendar, and re-plans as things happen.
- **Download:**
  - The desktop app: a download button for the latest Windows installer (macOS and Linux when they exist), with its version, size and date, and what to expect on first run (SmartScreen's "More info → Run anyway" while the build is unsigned; installs for your user only, no admin).
  - The installers come from GitHub Releases (built by CI on a tag), so the page always links the latest one; later, Tauri's updater keeps installed apps current.
  - The phone: open the web app and Add to Home Screen (steps for iPhone and Android, with screenshots).
  - The web app: an "Open in the browser" button, no install needed.
  - What each one gives: tray, notifications, Ctrl+Alt+Space capture and the MCP server for Claude Code on the desktop; offline use on all of them.
- **How to use it** (a short guide, one screen each, with a screenshot or a short clip):
  1. Add tasks in one line (`Essay 3h due Fri #SO`), and the reminders and routines lines.
  2. Your week: classes, events and free time (Schedule, the Week tab, the command box).
  3. Today: the plan for the day, check in what you did, re-plan from now, Catch up.
  4. Why the plan is as it is (the explanation, what doesn't fit and the fixes).
  5. Branches: try a what-if without touching your plan.
  6. Sync between devices, and what the encryption means.
  7. Claude Code and the MCP server (desktop): how to turn it on and what to ask.
  - Links into the app's guided tour; the same text can live in the app as Help.
- **Create an account** for sync, with what the encryption means in plain words (we can't read your plans; keep your passphrase).
- **Privacy and terms**, a contact, a changelog.
- In the new hacker-ish look (UI revamp) from the start. Routes: `/` the landing page, the app at `/app` (the desktop app opens `/app` directly).

## Next: rethink how the pages fit together (user feedback, 5 Dec 2026; part of the UI revamp since 12 Dec 2026)

Each view is useful on its own, but moving between them is confusing for someone new, and it doesn't follow the flow of using shed.
- **Today works:** one purpose (the day), Focus for a simpler version, and it ties into what's shared across the app: the search bar (task browser) and the task side panel.
- **Planning is split three ways:** the Week tab (routines, classes, free time), Schedule (dates: holidays, one-off changes) and the Plan sidebar's task list (Projects). Three places to "plan things", each with its own way of working.
- **The Plan sidebar is the odd one:** when you use the task list you use it fully, and don't look at the resulting plan next to it, so the side-by-side layout doesn't help.
- **To do:** map the user's flows (set up the term, add and adjust tasks, plan the week, run the day, review), then decide which pages they need and in what order; likely one place to plan (tasks and calendar together, with the result visible as you change things) next to Today and Review. Do it together with, or right after, the UI revamp (which keeps the layout for now).

## Moving tasks: what's left (built 11 Dec 2026)

Built: **across projects, in both trees** (core/work.ts `moveTarget` / `moveWorkSet` / `placeWorkSet`): Alt+Up / Alt+Down past a task's first or last sibling carry it into the group before or after its parent at the same depth (the project above or below, for a project's task), last going up, first going down; groups only (one with parts, or an empty project; loose tasks and reminders are skipped), never under itself, nothing at the ends of the list. The same in Plan → Projects, the palette's tree, the global key on the selected task and the task panel's ↑ ↓ (now enabled past the ends). The row says where it went for a few seconds ("→ Thesis") and the group it went into opens; a task (and its parts) with its old project's colour takes the new one's. **Several tasks at once** (selection.ts: a set plus the current one; `selectTask` / `selectedTask` / `useSelectedTask` unchanged): Alt+Shift+Up / Alt+Shift+Down extend from the current row anywhere, plain Shift+Up / Shift+Down only outside a text box (keymap `outline-extend-*` and `list-extend-*`, changeable, no clashes; `extendFromText`), Shift+click a range, Ctrl+click one more or one less, a plain click or arrow back to one; the set shows with the selected rows' background. The move keys, drag, Move to… and the palette's tree move the whole set, gathered in tree order, as one Undo; Done, the status keys, Big 3 (as many as fit), essential, deadline a week from today and Delete (asks first) apply to all of them in one step.
Left:
- **Ask before moving** a task with its own `at:` place or a set time into a project at another place (the user's open question)?
- ~~**A key for one more**~~ (done 12 Dec 2026, the user's pick): Ctrl+↑↓ move without changing the selection, Ctrl+Shift+Space adds or removes the row, in the outline, the palette's tree and its list.
- Moves past the ends of a **loose task** (under "No project") don't go into a project: the top level only reorders. And the outline shows loose tasks last while the top-level order is the array's, so a loose task's Alt+Up/Down can look like it does nothing.
- ~~Nest / un-nest for several~~ (done 12 Dec 2026, `indentWorkSet` / `outdentWorkSet`: siblings together, in order) and ~~the palette's list mode~~ (Alt+Shift+↑↓, Shift+click, Ctrl+click, the keys above). Rename stays one task.
- ~~Shift+Up / Shift+Down in an outline name or the tree's search box no longer selected text~~ (the user's choice, 11 Dec 2026: they select text in a text box again; selecting more tasks from one is Alt+Shift+Up / Down, next to Alt+Shift+Left / Right for nest / un-nest).

## Command palette: what's left (built 9 Dec 2026)

The task browser is also the command palette (palette-rows.tsx, commands.ts, core/palette.ts): commands, projects and events mixed in with tasks, `>` for commands and schedule lines, `/` for everything but commands, Tab for a task's, project's or event's actions, commands that take an argument, jumps to the sidebar's sections.
- **Try it in the app:** the jump's scroll and flash in the folded sidebar and on the phone.
- **Shortcut hints** in the UI revamp read from the keymap.

## Tests for the app: what's left (built 10 Dec 2026)

Built: vitest has two projects, `core` (src/**/*.test.ts on Node) and `ui` (src/**/*.test.tsx in jsdom with Testing Library; src/test/setup-dom.ts). Component tests cover useDraftText, the keymap, the task tree, the palette's keys, the task panel, the slot bar, Work during it's popover and a Projects row's re-renders; the `ui` project runs the React Compiler (vitest.config.ts) as `next build` does. Playwright E2E (`npm run e2e`, after `npm run build`; e2e/, playwright.config.ts) runs the built app with the date pinned: saving across a reload, undo/redo, the palette (search box stays put, `>` commands, tree mode, adding a task), Today's time range, phone width. Locally it uses the installed Chrome; CI installs Playwright's Chromium. CI runs lint, typecheck, both test projects, `perf:check`, the build and the E2E, and uploads the report on failure.
Left:
- **E2E:** import/export of a `.shed.json`; the bottom sheets at phone width; a fixture copy of a real plan (big) next to the example.
- **Later:** the desktop build in CI on a tag (Tauri's WebDriver tests, and the installers the landing page links); sync against a local Postgres (PGlite or a service container); the app profiler's keystroke and save timings as an E2E check with wide budgets.

## Done: "Peek today" in the desktop app (5 Dec 2026)

Ctrl+Alt+T or a left click on the tray icon toggles a small read-only window (`/peek`): the block on now or next (time left, what's left of the task), the rest of today (blocks and events; more than 3 hours away behind "Show more"), reminders due, done of planned. A click on a block opens Today with it lit for 3 s (Focus off); a click on a task's name opens its panel. Opens by the tray (default) or in the middle (Desktop settings). Later: check-in from Peek, if it turns out to be wanted.

## Desktop app: what's left

Built: static export, Tauri shell, plans as files with a watcher, the local MCP server, tray, capture window, notifications and their settings, start at login, native menus, `.shed` files, guarded saves that merge outside edits, the NSIS installer, dev builds apart from the stable one (`com.erb.shed.dev`).
- **The web app keeps the old UI** (user, 17 Dec 2026): the panel-less UI from before the revamp suits phones and regular screens; the panels are the desktop's. Branch `web` (worktree `../shed-web`) starts at `c6e0de7`, the last commit before the panels, and carries over the fixes that don't need them: work during at part capacity, the Routine card shown twice, Browse's Tab on generated tasks, one undo for everything with the plan restored, a finished task's time. Not carried: the app's own pickers and questions (the browser's suit phones), Big 3's removal, drag in Today, the status bar. It ships on Vercel from `web`; `main` isn't pushed, so the panels don't reach the web.
- **Keeping the web up to date, and a phone UI from the panels** (user, 17 Dec 2026): every fix on `main` has to be carried to `web` by hand, and a phone UI of its own may matter. Idea to try: parameters on the desktop UI so it works differently on a phone, instead of a second UI. Panels aren't panels there but controlled popovers: selecting a task in Today opens it in a sheet from the bottom, or full screen until you leave it. Small changes to the panel system (dock.ts, Selection) could give a phone version on `main`, and then `web` could follow `main` again.
- **Windows installer for the portfolio's /shed page** (asked 17 Dec 2026 by the portfolio session; needs the user's go-ahead before building or publishing): build the NSIS installer (shed's own solver included, or WASM-only if CI lacks the HiGHS libs; say which) and publish it as a GitHub Release on rochaenrique/shed, with version, size and the unsigned-build SmartScreen note. Ties to phase 12 (installers built by CI on a tag). Nothing is released yet, and local `main` is ahead of `origin/main`, so the hosted web app is still the 11 Dec build.
- **Shipping:** Tauri's updater; signing (SmartScreen warns on unsigned builds; macOS needs notarization). Unsigned is fine for personal use.
- **App icons** (Tauri's defaults today) and a **content security policy** (`csp: null` today).
- **macOS and Linux:** check WKWebView and WebKitGTK for the solver worker, WebAssembly and the file store.
- **MCP:** whether the server may change the plan without asking in the app first (today it just writes; Undo in the app takes it back).

---

## Planner features

### Reserve days
- **Spec:** weekdays (or dates) marked **reserve**: their hours count as available but cost something to use, so work only lands there when the rest of the week can't absorb it. Optional cap ("at most 2h"). Hatched on the timeline; the explanation says when reserve time was used and why.
- **Plan:** `capacity.reserve: { weekdays, dates?, maxHours? }`; a per-quantum cost on those days, above pace deviation and below shortfall; pace targets skip reserve days; a toggle per weekday in the week editor.
- **Watch:** say in the UI how it differs from `buffer` (buffer = less time every day, reserve = time used only when needed).

### Week profiles and places per date range
Mostly built as routines (phase B, 11 Dec 2026). Left: `where:` on work, and a routine's place as the day's home.
- **Spec:** named alternative typical weeks (`profiles`: "class weeks", "holidays", "Brazil mornings"). A **profile range** applies one over dates; ranges nest and the innermost wins. A trip is a named range with a place: it carries its typical week, its place and its zone together.
- **`where:` on work** (inherited like priority): `home Madrid`, `uni`, `Madrid`, or `anywhere` (default). A day is in a task's window only if the day's place matches. ("Clean the bike" never lands in Rio.) Tasks already have `at:` for a set time's place; this is the filter for planned ones.
- **Plan:** `profiles: [{ id, name, weekday, weekGrid? }]`, `ranges: [{ id, name, profile, from, to, place? }]`; compile takes the innermost range's profile per date, then applies dated changes as today; `where` filters window days, with a warning when it leaves a task no days. A profiles list in Schedule and range bands across the timeline.

### Routines per date range: what's "global" today (user discussion, 11 Dec 2026; part of the virtual infinite horizon)
Built (phase B, 11 Dec 2026): the week, events, place, zone and pauses per routine. Still global: modifiers, series, places / travel / commuteWork, the checklist.
- **The problem:** some settings are global, one value for the whole plan. That works over a few weeks, not over a year or two. The main one is the **typical week**: one work window (`capacity.weekday` / `weekGrid`) and `workCap` for every week, with dated changes (`exceptions`) for the odd day. That fits a year with the same routine and a few changes. With a longer horizon the routine itself changes: next semester's classes and their needs, a different bike routine, work in the afternoons. All of that should be representable.
- **The user's first idea:** make as many routines as you want, and apply each one to a date range. Where two ranges overlap, **the user resolves it** (shed shows the clash and asks which wins, never picks silently). Keep exceptions: they're easy to write and should stay that way. But an exception could become a "mini routine", a routine applied to a short range (one day, a week away). Then one model covers both, and the current exceptions are the small case of it.
- **What a routine would hold:** the work window and work hours per weekday, and maybe also the repeating events and routines that belong to that period (classes, rides, lunch), its places and commutes, and session preferences. Decide what's in a routine and what stays plan-wide (projects, tasks, the log).
- **What's global today, to check one by one:** `capacity.weekday` / `weekGrid` and `workCap` (per weekday); `capacity.stats` (already dated); `modifiers` (buffer, mixing, min session, ramp-up, review); repeating events (they already have `from`/`to`, so classes are partly covered); series (timetables with rules); `places` / `travel` / `commuteWork` (a new flat or job changes them); the checklist; `today` (the Today-plan setting).
- **Relation to other entries:** "Week profiles and places per date range" just above is a version of this (named typical weeks, applied by ranges that nest, the innermost wins). Merge the two. The open choice is nesting with "innermost wins" versus the user resolving overlaps. Nesting suits a trip inside a semester; asking suits two semesters that touch. Possibly: nesting (a short range inside a long one) wins by itself, and only partial overlaps ask.
- **UI ideas:** a list of routines, each with its ranges as bands across the timeline and the calendar; "this week follows: Semester 2 routine" in the week header; editing a day asks "this day only (an exception), or the routine from now on?", like event changes already do. Text: a `# routines` section, each with its week and `from … to …`.
- **Watch:** compile already resolves things per date (dated windows replace the typical day: TODO 30), so per-date routines fit there. The solver doesn't change: it still sees hours per day.

### Window tags and needs (offline, quiet, …)
- **Spec:** windows carry tags (a plane window is `offline`); tasks carry needs (`needs: internet`). A task only gets time from windows that meet its needs.
- **Model:** per day the hours split into pools by tag; per need, `Σ x[b,d] for b needing it ≤ hours of d's windows that meet it`. Skipped when a day has a single pool (the usual case). L2 puts sessions in windows that meet their needs.
- **Watch:** keep tags few and user-defined. Not a rules engine.

### Deadline at a time of day
- **Rough:** `deadline: 2027-01-12 18:00`: on the deadline day the task only uses free time before 18:00 (an exam at 18:00 gets morning study, never evening).
- **Exact:** `deadlineEvent: eventId`, so the date and time follow an exam event when it moves.
- **Due before an event or class (user ask, 10 Dec 2026):** a task you type in, due when an event starts, like `deadlineMarker` but pointing at an event. On a repeating event, one occurrence (that date) or the next one from today. The deadline becomes that day, using only free time before the event starts, and follows a move or a replacement; a cancelled occurrence moves it to the next one, with a warning. Typed as "Essay 3h before Lab", "due next Lab", "before Lab Dec 15" in quick add and the palette; a field in the details panel; the explanation says "due before Lab, Tue 14:00". Today the closest are `generates` with `until` (only for work the class creates), "by 14:00" on the day (a typed time that doesn't follow the event) and `finish early: 1d`. Needs the rough version above (a time on the deadline day) first.

### Smaller model items
- **Event variants, chosen by hand** (outdoor ride 2h + buffers vs indoor 1h15): a default variant, a date-range rule ("Dec–Feb: indoor"), a per-day switch. Never chosen by the solver.
- **Arrive at / leave at** on a date (landing at 14:00): the day's free time starts or ends then, and events outside it are cancelled.
- **"Drop first" day** for weekly totals: a lower straying cost on that day, so it's the one that gives way.
- **Time zones on events:** a flight leaves at 19:30 Rio time and lands at 10:15 Madrid time. An event carries its own `tz` (and an end `tz`); compile converts it to the date's zone; ICS export writes `TZID`. The engine stays on calendar days.
- **ICS import:** `VEVENT` → events, with weekly `RRULE`s, `TZID` and all-day events (all-day → date-only, never 24h busy). Use `ical.js`. Preview, one new version, re-import matched by source id. Also feeds the timetable paste and holiday calendars.
- **Log entries by path on import:** when an imported log entry names an unknown task id, match it by the task's path and report what couldn't be placed.

## Timetables and the calendar

- **Merging generated tasks** when counts grow (per subject per week, or weekly totals far out); measure with a full semester (78 tasks solve in ~0.3 s today).
- **One-off kind changes** on a single occurrence (this Friday is theory); the sequence and dated kind changes are text-only today, so they need UI.
- **Holiday calendars** (national, university) by import, cancelling the class category.
- **Exam markers linked to a course**, so rules can say "flashcards until 2 days before the exam"; a replaced class as a "test" kind so "test: study 3h within 5 days before" applies.
- **Periods** (term, exam season) with their own week; one-day room changes (`place` on event changes).
- **Alternate schedules for days (user feedback):** setting a holiday isn't good enough, and changing the schedule *within* a holiday is hard. A day (or a range) should get its own schedule in one place: which classes happen and when, how much work time and when. A holiday is one case of it. Likely shape: a "day plan" opened from a day in Schedule → Dates, showing that day's timeline like the Week grid (free time to paint, classes to move, cancel or add), saved as the existing pieces or as a dated override of the week.
- **Calendar phase 4:** decide which sidebar boxes the calendar and the Week tab make redundant (typical-week bars, the calendar dialog, the events and markers lists).

## Quick capture

- **Autocomplete in the line:** after `before`, `after` or `#`, suggest task and project names; Tab accepts.
- **Edit chips in place:** click a chip to change it or × to remove it, including values from the text (rewrite the text to match).
- **Keyboard:** a shortcut to focus capture in the app (the desktop app has Ctrl+Alt+Space for its capture window), arrow keys through the option buttons, Ctrl+Enter to add and keep the panel open.
- **More phrases, English and Spanish:** "in 2 days", "next week", "this evening", "tonight", "for 3 days", "about 1h-2h", "after class".
- **Show the consequence before adding:** where it would land today ("14:15–15:15, moves Reading to 16:00"), and a warning when it doesn't fit before its deadline.
- **Templates:** recent and frequent tasks as one-click suggestions.
- **Phone:** bigger option buttons, a sheet above the keyboard.
- **Undo toast** after adding ("Added Outline · Undo").

## Found by testing the built steps on screen (22 Dec 2026)

Every step of "Current focus" was gone through in the built app; what broke was fixed (branch `t3/test-planner-features`). Left:

- **Decided and built (user, 22 Dec 2026):**
  - Plan text always loads back: twins and unnamed things carry their id, a name that reads as something else is quoted (`"# Buy"`), a holiday with no category says `no nothing`.
  - A re-planned day doesn't run past its work hours: the piece goes to the nearest day of its window with room, else counts as short (core/overrun.ts).
  - Loading another plan's text matches tasks by name (or id), never by position; one renamed line still keeps its task.
  - Tasks: Enter opens the task, Shift+Enter adds one below, Esc on a new unnamed task removes it.
  - Palette: `$` (or `>$`, Ctrl+.) is the current task: `$p2`, `$due fri`, `$2h`.
  - Today: one block is marked, not every block of its task; Shift+click makes a time range.
  - Not on the phone version yet.
- **To decide:**
  - "exams after the trip" used the marker "Return home", not the trip's own dates.
- **Small:** the Tasks panel cuts names at its default width; after dragging a new time in Weekly routine the keys stay on the grid; cancelling a flight from its second day names that day, not its start; date fields don't read "next friday"; "exam in 2028" shows an empty list with no message; deleting a colour rule loses the focus.
- **Not tested:** the desktop-only parts (Peek and capture windows, native menus, notifications, plan files on disk, the native solver); dragging a flight to another day (one try did nothing).
- **Flaky e2e under load:** "Ctrl+K: the search box stays put" (it measures before the opening animation ends).

## Follow-ups on built features

- **Places and travel:** going home between classes when the gap is long; tasks with a place, or done on the way; another start-of-day place; commutes in the calendar export; choosing the commute rule; commutes for tasks planned at a place without a set time.
- **Manual commute / place overrides (user, 17 Dec 2026):** keep automatic commutes before and after away events as the default, but let the user set an explicit place-change / commute override on a day (e.g. fixing "going to uni at HH:MM" or when returning home), so the commute happens at the chosen time and place-restricted tasks (such as uni-only work after class) are scheduled within the resulting stay at that place.
- **Set times:** a set time on a repeating task's occurrence still uses its own pin.
- **Pick a time:** re-picking from the card after it's fixed (today: drag it in the calendar); a "how long" per pick.
- ~~**A repeating task that stops**~~ (done 22 Dec 2026, `core/repeat-stop.ts`): after N times, N more, at the one on a day, N after it, the one before it. Not on the phone version yet; repeating events still end by their `to` date only.
- **Reminders:** "repeat from when it was ticked" (the next aligner change 10 days after the real one).
- **Routines that follow others:** follow a planned task (a ride planned as work), not only events.
- **Branches:** compare any two versions; merge several tasks at once; take a whole project.
- **Check on a real phone:** offline use and installing; whether re-importing the .ics into Google Calendar updates by UID and keeps the alarms.

---

## Skip or defer

- **Time zones in the engine.** They break "a date is a calendar day", travel days have odd lengths, and daylight saving is where bugs hide. Only events carry a zone (above).
- **Solver-chosen routine variants.** Hand-picked only.
- **Notion API** and **Google Calendar API sync.** Tokens, a server, batch limits. The CSV import and the .ics export cover them.
- **Two-way calendar sync, multi-user or sharing, a rules engine for tags.**
