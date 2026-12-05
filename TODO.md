# TODO

Feature requests from a real planning test run (30 Nov 2026 – 20 Jan 2027): a student with class weeks, near-daily bike training, a side project, a 2.5-week trip to Brazil (UTC-3) over Christmas, and January exams. They came in four rounds: the first 7 requests, 6 more from planning weeks 1–3 (marked *round 2*), findings from the first real run of shed on that plan (*round 3*, items 14–24), and a change of direction: shed as the user's daily planner (*round 4*, which now sets the order for everything). **Not implemented unless marked done.** Section numbers refer to DESIGN.md.

## The rule these were judged by

shed answers **how many hours go to which work on each day**. The solver (L1) sees whole days and amounts of time; clock times only matter when building capacity (the typical-week grid) and when placing sessions within a day (L2). A feature that lives in those two places fits. A feature that makes the solver take new kinds of decisions needs a strong reason.

By that rule most requests fit. **Habit patterns** (as first asked) and **time zones** don't, so they're redesigned or deferred below. Round 2 mostly fits too: range estimates and weekly habit totals reuse the shortfall machinery, and work generated from the timetable is an expansion done in compile. Direct Google Calendar sync doesn't fit "everything stays in the browser", so export goes through an ICS file.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

Round 4 widens what shed *is* (a calendar and task manager around the planner) but keeps the rule for the solver: new solver terms are listed in R4.6, and everything else is data, compile or UI.

## What exists today

- Availability is hours per day: `capacity.weekday` (7 numbers), optionally from `capacity.weekGrid` (7 × 48 half-hour cells, typical week only), then dated `exceptions` (`set` / `add` / `mul` hours over a date range), then approximate `stats`, then `buffer`. There are **no clock times on specific dates**.
- L1 is a MILP on whole days in 15-min quanta. L2 (`layout.ts`) places sessions on an **abstract** day; clock-time placement is an open item (§10).
- Work has `start` / `deadline` as **dates**, `finishEarly`, `priority`, `minSession`, `maxPerDay`, `mixing`, demand kinds `fixed | derived | rate | share | fill`, parts (`parent`) and links (`after`, `inOrder`).
- `locks` / `actuals` pin hours of a work item to a date (no time of day). Shortfall and pace deviation already have costs in the objective.
- Import/export: only the app's own JSON. Dates are UTC calendar days with no time zones (`dates.ts`).
- Storage: one IndexedDB version tree per plan (`history.ts`); every edit to `PlanInput`, including `actuals`, is a version. Schema v2.

---

## Round 4: shed as a daily planner

**Direction (approved by the user):** shed becomes the one place for tasks and fixed time. The planner stays the core: shed still decides how many hours go to which task on which day. Around it come a calendar (events, markers, clock times) and a task manager (status, check-ins, quick capture). Notion becomes a one-time import. Google Calendar becomes a read-only display, fed by a one-way ICS export.

**Constraints that keep it from blowing up:**
- **Local-first:** no server and no accounts.
- **One JSON file per plan:** export and import.
- **A small solver model:** most of round 4 is data that compile turns into hours, or UI around the results.
- **New solver terms are listed in "Solver budget":** everything else must fit the rule above.

**Not doing:**
- Two-way calendar sync.
- Push notifications from a server.
- Multi-user or sharing.
- A Notion API.
- Subtasks other than the existing parents.
- Recurring tasks outside routines.
- A rules engine for tags.

### R4.1 Item types

One model with six kinds of item. Each reuses something that exists or is already specced above.

| Kind | What it is | Solver sees | Built on |
|---|---|---|---|
| **Task** | Today's work item, plus a status and a log | hours per day, as now | `work` |
| **Event** | Fixed timed block that takes time off capacity | less capacity | events (4, 4b, 5) |
| **Marker** | Dated reminder with no duration, never scheduled | nothing (or a deadline) | new, tiny |
| **Reminder** | Offsets on a marker or deadline that make dated nudges | nothing | new, tiny |
| **Routine** | A recurrence that generates tasks or events | the generated items | habits (11, 18), generated work (8, 12) |
| **Checklist habit** | A tiny daily tick, never planned as time | a small capacity cut | tiny habits (21) |

**Task** = `work` plus these fields:
- **`status`:** `inbox | backlog | next | today | done | dropped`.
  - `next` is today's behaviour: the solver plans it.
  - `inbox` and `backlog` are kept but not planned. Inbox means "not triaged yet"; backlog means "someday".
  - `today` is the "Big 3": the item must get time today. Compile adds a lock-like floor for today and warns past 3. It returns to `next` at the end of the day.
  - `done` sets the remaining demand to 0, whatever the estimate said. Finishing early is normal.
  - `dropped` is kept for the record and never planned.
  - In short: the solver only sees `next`, `today` and the done parts.
- **`area`:** one category (SO, RC, Marengos, Career, Chores).
  - **Recommendation:** area is the **top-level parent group**, not a new field. Lists and the weekly review group by it.
  - A separate field would make a second hierarchy that drifts from the first. Add one only if the user's Notion areas don't match the groups.
- **Estimate:** a single value or a range (1b, built for `fixed`; per unit for `derived` is still open).
- **Actual hours:** summed from check-ins in the log (R4.4), per day. They replace hand-written `actuals`.
- **`doneAt`:** set by the done check-in, in the log.
- **`notes`** and **`link`:** optional, shown in the details panel and on the Today card.
- **`essential`:** 17, done.
- **`where`** and **`needs`:** 22 and 24.
- **A task that runs over its estimate:** it stays `next`. The check-in asks "how much is left?" and stores the answer as a new estimate (a setup edit). It never silently plans more.

**Event:** the specs in 4, 4b and 5, with these additions:
- `prep`/`after` buffers;
- a place or zone (22, and event time zones in Later);
- one-off replacement (an exam in a class slot).

**Marker:** `markers: [{ id, date, time?, title, kind: deadline | holiday | exam | other, linksTo?: taskId | eventId }]`.
- Shown in the day header, the Week view and Today. Never scheduled.
- A task's deadline may point at a marker: `deadline: @prac-agiles-due`. Moving the marker moves the deadline.
- This fixes a mistake from the run: items like Pregame/Sprint/Plan Globales were planned as work. In Notion they were dates to remember.

**Reminder:** `reminders: [{ on: markerId | taskId, offsets: ["14d", "2d", "0d"] }]`.
- Each offset makes a dated nudge: "Prac Ágiles due in 2 days". It sits in Today's checklist until ticked.
- Ticks go to the log. Nudges are generated, not stored, with ids `on@offset`.
- Replaces the Notion "2w EP2" and "Remeinder Taller" items.

**Routine:** one concept for everything that repeats. The old specs become its two shapes:
- **Generates tasks:** a weekly total with day preferences ("bike 13h/week", "Marengos 14–16h/week": the habits redesign, 11 and 18), or one task per event occurrence ("prep 15m, the evening before" and "flashcards 45m within 2 days after" each class: work generated from events, 8). Also "cook Sunday for Tue/Wed" (12) and "clean Sunday".
- **Generates events:** fixed-time repeats such as rides at 18:00 or a weekly meeting. This is an event with a repeat; it's listed here so the UI has one "Routines" list.
- **Wait:** add a weekday-pattern task routine that isn't a weekly total only if a real case needs it. The weekly total covers the run.

**Checklist habit:** `checklist: [{ id, title, minutes, days, from?, to? }]`. This is 21 renamed: "Contar calorías 5m", "aligner".
- Its minutes come off capacity per day. It's never in the solver.
- Ticks go to the log, and the weekly review shows streaks.

### R4.2 Daily loop (the core feature)

- **Today screen:**
  - A timeline of events and planned blocks at clock times, which needs L2 clock times (15).
  - A checklist of markers due, reminder nudges and checklist habits.
  - A "Big 3" strip at the top (`status: today`).
  - The first screen on the phone.
- **Check-in** on each planned block: **done**, **partial** (minutes, default half), **skipped**, or **moved** (pick a time, which makes a timed pin, 23).
  - It writes a log entry. Actuals per day are the sum.
  - "Task done" is a separate button on the task, since a block done doesn't mean the task is done.
- **Re-plan from now:**
  1. **Past days** are fixed to actuals: `replanFrom`, as today.
  2. **Today:** the part before *now* is fixed to today's check-ins. Remaining capacity is the free clock time after now.
  3. **Accepted blocks are sticky.** The last plan the user accepted (see R4.4) is stored. The solver pays a small linear cost per quantum it moves away from that plan, below pace deviation and far below shortfall. So a re-plan only moves what it has to. L2 keeps a block's clock time when its day's hours for that item didn't change.
  4. **Explicit pins** (locks, timed pins) still win outright.
  5. **The result is shown as a diff:** "moved 2 blocks, Wed review 1h → Thu". The user accepts or discards it. Accepting makes the new plan the accepted one.
  - In the run, a re-solve reshuffled today's blocks after they were already in the calendar, so they had to be pinned by hand. Steps 3 and 5 make that unnecessary.
- **Quick capture:** a single line, parsed by a small grammar on top of the work text parser (durations and day names already parse).
  - `Ir al super 1h15 Wed 20:00` makes a task with a timed pin Wed 20:00.
  - `Ir al super 1h15 Wed` makes a task with a deadline Wed.
  - `Ir al super` alone goes to the inbox.
  - `!` marks it essential, `#area` sets the parent, and `@marker` sets the deadline.
  - The parse is previewed under the input before saving.
- **Weekly review:** a screen for Sunday evening.
  - Per area: estimated vs actual hours.
  - Overdue tasks and the inbox to triage.
  - Checklist streaks.
  - The coming week's markers.
  - The overcommit summary (16), if the next week doesn't fit.
  - It ends with "Re-plan the week", which becomes the accepted plan.

### R4.3 Views

- **Today:** R4.2. Phone first.
- **Week:** a calendar with clock times. It shows events, planned blocks (in a lighter style), markers in the day header, and checklist dots.
  - Dragging a planned block makes a timed pin (23). That's the only drag at first.
  - Events are edited in their own editor, not by dragging (see 4, "Watch").
- **Lists:** by area, overdue, inbox, backlog, done this week. Filters, not separate data.
- **Plan:** today's timeline, results and explanation, kept as the "planner" view for the whole horizon.
- **Graph:** exists.

### R4.4 Storage

Three stores per plan, one export file:

| Store | Contents | Versioned? | Notes |
|---|---|---|---|
| **setup** | tasks, events, markers, reminders, routines, checklist, capacity, locks | yes, as now | the whole-plan text (19) is its human-editable form |
| **log** | check-ins, done marks, ticks, accepted plans | no: append-only | a tick never makes a history node |
| **derived** | the schedule, generated items | no | a cache, rebuilt from setup + log; never exported |

- **Log entries** are `{ id, at, kind, ... }` with random ids, so two copies of a log **merge by union**. This matters for the phone (R4.5).
- **`actuals` move out of setup** into the log. The migration turns each existing actual into a check-in entry dated that day.
- **The accepted plan** is a log entry: per item per day the hours and blocks, plus the time it was accepted. Only the latest one matters to the solver. Older ones give the weekly review its "planned vs done".
- **Undo:** undoing a setup edit doesn't undo ticks. A wrong tick is undone by a tick-removal entry.
- **Schema v3 migration:** v2 → v3 adds the empty lists and moves `actuals` into the log. One migration for all of round 4, done in P0, so later phases only add optional fields.
- **Size:** a busy day is about 20 log entries, so a year is under 10k small entries. Fine for IndexedDB and a JSON file. Compact older accepted plans to per-day totals if needed.

### R4.5 Edges

- **Phone:** daily tracking happens on the phone. Without it the user goes back to Notion.
  - **Responsive layout:** Today, the check-in and quick capture work at 375px.
  - **Installable PWA:** a manifest, an icon and an offline cache of the app shell, the solver worker and the HiGHS wasm. Check the Next 16 docs in `node_modules/next/dist/docs/` for the current PWA guidance first.
  - **Measure** solve time on a mid-range phone with the run's plan. If it's much over 5s, re-plan on the phone covers the next 7 days only, and the full horizon re-plans on the laptop.
- **Phone ↔ laptop. Decided: file handoff for now** (the user, 30 Nov 2026). IndexedDB is per device, so the phone and the laptop don't see each other's data.
  - **Export:** "Send to phone" / "Send to laptop" exports the plan's JSON file (share sheet or download).
  - **Import merges** instead of replacing:
    - **Log:** union by entry id. Entries already present are skipped, so importing the same file twice changes nothing. A tick and its removal both arrive, so undone ticks stay undone.
    - **Setup:** if only one side changed since the last handoff, take it. If both did, keep the newer version and warn, naming the items that differ. Both versions stay in the history tree, so undo recovers the other one.
  - Each export records its time, so the next import knows what "since the last handoff" means.
  - **Later alternatives**, not planned now:
    - **Phone only:** plan on the phone too. No sync, but planning on a small screen.
    - **Opt-in sync:** the user brings a storage location (a synced folder, WebDAV, or a Drive file). It's outside "no server", so opt-in only. The same merge rules apply.
- **Notifications:** browser notifications only fire while the app is open.
  - So the reliable path to the phone is the phone's calendar: **ICS export** of events, accepted planned blocks and markers into a dedicated calendar, with `VALARM` reminders.
  - **Check before relying on it:** Google Calendar reportedly ignores `VALARM` in imported or subscribed .ics files. If so, the alarms come from the dedicated calendar's default notification instead (set once by the user), and the export says so.
  - A subscription URL needs hosting, so it's out under local-first. Export is a file the user re-imports, and stable `UID`s avoid duplicates. Verify how Google handles re-imported UIDs.
- **Notion import:** one-time, from CSV.
  - A column mapper for title, status, area, date and estimate (6). The mapping is remembered.
  - **Duration is never inferred from dates.** Rows without an estimate are flagged.
  - **Marker heuristic:** a row whose name matches `plan|planear|2w|remind|replan|entrega|due` or that has no estimate is proposed as a marker, or a reminder when it names an offset. The user confirms each one in the preview before anything is created.

### R4.6 Solver budget

What round 4 adds to the MILP. Each item stays linear, and none adds a binary per occurrence.

| Term | From | Size |
|---|---|---|
| Stability: deviation from the accepted plan | R4.2 | 2 continuous per (item, day) with accepted hours. Typical: ~200 |
| Weekly totals and day preferences | routines (11, 18) | 1 row per habit per week, plus 2 continuous per preferred day |
| Few days per item | fragmentation (14) | uses the existing `y`; a cost only |
| Tag pools | 24 (later) | 1 row per (day, need) where a day mixes pools |
| `today` floor | R4.1 | a bound, not a row |

Everything else happens in compile or the UI:
- status filtering;
- markers and reminders;
- the checklist;
- events, buffers and changes;
- generated work;
- places;
- quick capture;
- import and export.

**Benchmark:** the run's plan must still solve in about a second on the laptop after each phase. Use an anonymised copy of `planning/shed/` as the fixture. The folder holds real names and is excluded from git, so it must be anonymised before it goes in `src/core/fixtures/`.

### R4.7 Phases

Sizes are rough:
- **S:** a day or less.
- **M:** 2–4 days.
- **L:** 1–2 weeks.

Each phase ships on its own and leaves the app usable.

**P0. Foundations (M): done.**
- **Builds:** the storage split and the v3 migration (R4.4), the whole-plan text (19), the anonymised run fixture with a solve-time benchmark, and the overcommit summary (16, S, independent and already next).
- **Unblocks:** every later phase writes to the right store; agents and scripts can drive shed by text; tight weeks have a readable summary.

**P1. Events and clock time (L): done**, except hand-picked variants (5) and "arrive at / leave at" (4b), which wait until a real plan needs them.
- **Builds:**
  - events (4), one-off changes and holidays (4b), buffers and hand-picked variants (5);
  - the per-date clock grid;
  - L2 in real clock times, with time-of-day preferences (`when: evening`) and timed pins (23);
  - the in-day part of fragmentation (14): sittings, whole pieces, no sandwiches. The L2 rewrite is the place for it.
  - The Week view, read-only apart from dragging blocks to pin them.
- **Unblocks:** Today's timeline, ICS export, generated work, exact deadline times.

**P2. Daily loop (L): done.** Status, Big 3 (`today` date, a floor that day), done marks in the log, Today screen with check-ins, re-plan from now, stability toward the accepted plan (weight 2 per quantum, above pace deviation, only for items the accepted plan included), quick capture, file handoff merge, PWA shell (manifest, icons, service worker in production). Not yet: notes/link editing in the details panel (text keys only).
- **Builds:**
  - task status, Big 3, the Today screen, check-ins writing the log;
  - re-plan from now with the stability cost and the accept/discard diff;
  - quick capture, moved up from the suggested P5: it's how tasks get in day to day;
  - the responsive layout and an installable PWA shell, moved up from P6: the loop is used on the phone;
  - the file handoff phone ↔ laptop (R4.5, decided), with union merge of the log by entry id.
- **Unblocks:** daily use. After P2 the user can stop using Notion for day-to-day tasks.

**P3. Markers, reminders, checklist (M): done.** Markers (`deadline: @Marker` on a task), reminders with day/week offsets that stay in Today until ticked, the daily checklist (minutes off each day, ticks and streaks), markers in the Calendar header, and a Review mode with planned vs done per area, overdue, inbox triage, backlog, done this week, streaks and next week's markers.
- **Builds:** markers with deadline links; reminder offsets with nudges in Today; checklist habits (21) with ticks and streaks; the weekly review screen.
- **Unblocks:** the Notion import's marker mapping, and the last daily-use items Notion still covers.

**P4. Routines (L): done.** Weekly totals (`13h/week each week`, ranges `12h-14h/week each week`) with one demand row per calendar week, `prefer: Mon 3h, Sat 5h, Sun off` shaping the pace, work generated from events (`makes prep 15m day before evening`), the ideal pace grouped into ~1h30 sittings plus a small per-day cost so tasks land on fewer days (the class-weeks essay went from 14–16 days to 8), and ranges per unit (`10 topics x 1h-2h`). Not built: a "drop first" day for habits.
- **Builds:**
  - weekly totals with ranges and day preferences (11, 18);
  - per-occurrence generated work from events (8, 12), with cancelled occurrences generating nothing;
  - the few-days-per-item cost (14, L1 part);
  - range estimates per unit for `derived`.
- **Unblocks:** rides, Marengos, class prep and cooking stop being written by hand every week.

**P5. Import and export (M): done.** Header → Send to calendar (.ics: events per occurrence, accepted or planned blocks, markers as all-day events, reminders and a chosen lead time as alarms, stable UIDs, floating times) and Import from Notion (CSV with a column mapper remembered per export, Notion date formats and ranges, estimates never inferred from dates, the marker heuristic, done rows skipped, a per-row preview). `examples/notion-sample.csv` to try it. Still to verify on a real phone: whether re-importing the .ics into Google Calendar updates by UID and whether it keeps the alarms.
- **Builds:** ICS export with stable UIDs and alarms (after checking the Google behaviour in R4.5), and the Notion CSV import with the column mapper and marker heuristic.
- **Unblocks:** Notion and Google Calendar become optional: an import once, a display after.

**P6. Phone polish (S–M): done**, except checking offline use and installing on a real phone: the browser pane used for testing can't run service workers. Added an install prompt (Install button where the browser offers it, the Share → Add to Home Screen hint on iOS), finger-sized check-in buttons, a Calendar that scrolls sideways on narrow screens and drags by touch, and a faster, slightly looser solve on phones (4s limit, 3% gap).
- **Builds:** offline editing checks, the install prompt, touch-sized controls in Week, and the phone solve-time fallback (R4.5).
- **Unblocks:** a phone that's comfortable for planning, not just daily use.

**Then, in this order:**
1. week profiles with places, `where:` and zones (3, 22);
2. window tags and `needs:` (24);
3. reserve days (2);
4. rough deadline time, then the exact one (6);
5. ICS import;
6. event time zones.

**Changes from the suggested phases:**
- **P0 added:** the storage split and the whole-plan text touch every later phase, so they go first.
- **Quick capture moved to P2:** it's part of the daily loop, not an import.
- **The phone basics moved to P2:** a daily loop that only runs on the laptop gets abandoned.
- **Fragmentation split:** the in-day part joins the L2 rewrite (P1) and the days-per-item part joins routines (P4). Leaving it to the end would mean rewriting L2 twice.
- **The overcommit summary moved to P0:** it's small and helps every phase's testing.

### Lessons from the real run to bake in

| Lesson | Where it's handled |
|---|---|
| One task spread over 6 days; days with 14 blocks | 14 in P1 (in-day) and P4 (days per item) |
| 10-minute tasks cut first | 20, fixed |
| Essential items cut first | 17, done |
| Sessions that must stay whole (SO tutoring 1h30, supermarket 1h15) | sittings (14) in P1: `sitting: 1h30` = min = max |
| Order inside a day (talk to the student before preparing) | `after` links already order days; P1's L2 also respects `after` within a day |
| Don't clean the bike in Rio | places (22), after P6 |
| The plane needs offline work | tags (24), after P6 |
| Calendar API failures on batches of 10 | ICS file export (P5), no API |
| Notion reminders planned as work | markers and reminders (P3) and the import heuristic (P5) |
| Re-solve reshuffled blocks already in the calendar | stability cost and accept/discard diff (P2) |

---

## Do: fits the model

### 1. Finish N days before (`finishEarly`): done

- **Spec:** `finishEarly?: days`. The plan targets a deadline N days before the real one; the days between stay available for review and other work. Shown as the real deadline marker plus a lighter "planned finish" marker.
- **Plan:** compile moves `to` back by N days (inherited by parts like `deadline`). Text key `finish early: 2d`; a field in the details panel. Tests: the plan is done by the earlier date, and the real deadline still shows.

### 1b. Range estimates with a planned value (round 2): done

Built for `fixed` demand (not yet ranges per unit in `derived`). Above planned nothing is planned; `max` only keeps locked or logged hours up to it from counting as overshoot. A prerequisite counts as done once its min is in.


- **Today:** `fixed` and `derived` demand are one number. Under pressure the solver can only fall short, which shows as an error; there's no "this can shrink to 30m if the week is tight".
- **Spec:** time as a range with a planned value: `time: 30m-2h, plan 1h` (or `30m-2h`, planned = the middle).
  - The **min** is required like today's fixed demand: falling below it is an error.
  - Between min and planned the item is wanted at a lower cost, so it gives way to other work's minimums first.
  - Above planned, up to max, it only takes spare time, like a share.
  - Results show where each item landed and the **slack** per week: how much could still be cut before something is short ("this week: 3h15 of slack, all from reviews").
- **Plan:**
  1. Schema: `fixed` gets optional `min` / `max` (`hours` stays the planned value), so old plans are unchanged. Derived items can carry ranges per unit (`10 topics x 1h-2h`).
  2. Model: three tiers with different shortfall costs (below min: today's cost; min → planned: a cost below every other item's min; planned → max: elastic). All linear, so no new binaries.
  3. Text format and a range control in the details panel; a slack figure in the weekly view and the explanation.
  4. Ideal-pace targets use the planned value.
- **Why:** the most general fix for "a tight week turns red". It also gives habits and generated reviews (below) their ranges.

### 2. Reserve days

- **Spec:** weekdays (or dates) marked **reserve**: their hours count as available but cost something to use, so work only lands there when the rest of the week can't absorb it. Optional cap ("at most 2h"). Hatched on the timeline; the explanation says when reserve time was used and why.
- **Plan:**
  1. Schema: `capacity.reserve: { weekdays: number[], dates?: ISODate[], maxHours?: number }`.
  2. Model: a per-quantum cost on hours placed on reserve days, above pace deviation and below shortfall.
  3. Pace targets (`simulatePace` / ideal pace) skip reserve days, so the solver doesn't count itself behind every Sunday.
  4. UI: a toggle per weekday in the week editor; hatching in the timeline.
- **Watch:** it overlaps with `buffer`; say in the UI how they differ (buffer = less time every day, reserve = time used only when needed).

### 3. Week profiles (the useful half of "trips")

- **Spec:** named alternative typical weeks (`profiles`: "class weeks", "holidays", "Brazil mornings"), each a weekday-hours list or a week grid. A **profile range** applies one over dates; ranges can nest, and the innermost wins (a trip with a 4-day beach sub-range at 0h). A "trip" is just a named range; no separate concept.
- **Plan:**
  1. Schema: `profiles: [{ id, name, weekday, weekGrid? }]` and `ranges: [{ id, name, profile, from, to }]`.
  2. Compile: for each date, take the innermost covering range's profile instead of the home week, then apply exceptions as today.
  3. UI: a profiles list in Schedule, and range bands across the top of the timeline (nested for sub-ranges).
  4. Text format for ranges, like exceptions.

### 4. Timed events, first version: hours taken off a date

- **Spec:** `events: [{ id, title, category, when, start: "HH:MM", end: "HH:MM" }]` where `when` is a date, or weekdays within a date range (`Mon, Wed from 2026-12-01 to 2026-12-18`). Categories (class, meeting, travel, exam, …) have a colour. In this version an event **subtracts its duration** from that date's hours (using the week grid when there is one, so a class during already-unavailable time doesn't count twice). Shown on the timeline under capacity, in the day detail and in the explanation ("Tue: 4h of classes, 2h left"). The solver still sees only hours.
- **Plan:**
  1. Schema v3 with `events`, plus a v2 → v3 migration (adds an empty list).
  2. Compile subtracts events after the profile and before exceptions.
  3. An events editor with a text view, like the other sections: `Mon, Wed 09:00-10:30 Class: Calculus II (2026-12-01..2026-12-18)`.
  4. Timeline and day detail show events as labelled blocks.
- **Watch:** this is where shed starts to look like a calendar. Don't add dragging events around or conflict detection unless users ask for them. Changing single occurrences has now been asked for: see 4b.

### 4b. One-off changes to a repeating event (round 2)

- **Today:** a repeat is all-or-nothing; one-off differences have to be hour exceptions.
- **Spec:** changes to single occurrences of a repeating event:
  - **cancel** (a cancelled class);
  - **change time** (a class shorter on exam days);
  - **replace** with another event in the same slot (an in-class exam replaces the class: the slot stays taken, the label and category change, and it can be an exam's deadline).
  - **Holidays:** a date range that cancels chosen categories (class, commute), rather than one change per class.
  - **Arrive at / leave at** on a date (landing at 14:00): the day's availability starts or ends then, and events outside it are cancelled.
- **Plan:**
  1. Schema: `eventChanges: [{ eventId, date, cancel? | start/end? | replaceWith? }]` and `holidays: [{ from, to, categories, label }]`; dated like exceptions.
  2. Compile expands repeats into occurrences, then applies holidays and changes, before subtracting.
  3. UI: click an occurrence in the day detail → cancel / change time / replace. Text format: `2026-12-15 Calculus II: replace with Exam: Calculus II`.
  4. "Arrive at" is rough (a cap on the day's hours) until per-date grids exist, then exact.
- **Why it fits:** all of it is data that compile turns into hours; the solver doesn't change. It's also what makes generated work (below) disappear on holidays and cancelled days.

### 5. Simple buffers on events

- **Spec:** `before?` / `after?` minutes with a label ("commute", "prep"). Buffers block time like the event and are drawn lighter. "Commute 1h before and after class days" is a buffer on the class events.
- **Plan:** extend the event schema; compile adds buffers to the subtracted time. Until the per-date grid exists, back-to-back events each subtract their own buffers (slight overcount, said in the UI).
- **Variants** (outdoor ride 2h + buffers vs indoor 1h15): **chosen by hand only**: a default variant, a date-range rule ("Dec–Feb: indoor"), and a per-day switch in the day detail. Never chosen by the solver, since that's a new kind of decision to price and explain.

### 6. Deadline at a time of day, rough version

- **Spec:** `deadlineTime?: "HH:MM"`. On the deadline day the item may only use time before then: an exam at 18:00 can get morning study, never evening.
- **Plan:** cap the item on that day at the share of the day's hours before that time in the week grid (or the profile's grid). Text key `deadline: 2027-01-12 18:00`.

---

## Redesign: habits as weekly totals with day preferences

**As first asked** (a `pattern` demand kind with kept/moved/dropped on/off choices per occurrence, a drop order and moves) it breaks the model: work items are "this much by then", and per-occurrence decisions plus a new objective term would have to be priced against exam shortfall, which is hard to tune and to explain. A ride is also partly an event (time, buffers), so there'd be two ways to model the same thing.

Round 2 (request 11) points at a better shape. What the user actually holds to is a **weekly total** ("bike ~13h/week, any mix of days", "Marengos 14–16h/week"). On holidays they ride more days and drop a weekday ride, which a weekly total allows for free. So the weekly total is the core, and the per-weekday pattern becomes a soft preference on top.

- **Today:** `rate` (5h/week) spreads hours over the whole window. Nothing holds each calendar week to its own total, and nothing says which days are preferred.
- **Spec:**
  - `time: 13h/week each week`, or a range `14h-16h/week each week` (ranges as in 1b). Each calendar week is its own target; partial weeks at the plan's ends are prorated.
  - Optional **day preferences**: `prefer Mon 3h, Thu 2h-2h30, Sat 5h-5h30, Sun off`. A small cost for straying from them, far below the weekly total's cost, so the total holds and days trade time when needed. Moving a ride to another day needs no rule of its own.
  - Optional **drop first: Fri**: a lower straying cost on that day, so it's the one that gives way.
  - Results per week: total vs target, and which preferred days were kept, shortened or dropped, with the reason ("Fri ride dropped: exam week").
- **Plan:**
  1. Schema: `rate` gets `each?: true` (per calendar week) and optional `min` / `max`; a habit gets a `prefer` list and `dropFirst` weekdays.
  2. Model: per habit per week, one sum constraint with shortfall tiers (as 1b); per preferred day, a linear deviation with a small cost. No per-occurrence binaries.
  3. Text format as above; markers in the weekly view.
- **Left out:** explicit move rules (Sat → Sun), since the weekly total covers them. A habit with a fixed time and buffers is an event (4, 5) instead.

## Work generated from events (round 2)

Requests 8 (prep and review around each class) and 12 (cook on Sunday for Tue/Wed at uni) are the same thing: **work whose window is set relative to an event**, repeated for each occurrence. It's a dependency on a date, which shed already has as a deadline; what's new is generating it.

- **Today:** each prep or review has to be written out by hand (the user does it with Notion "Monday buttons"); a lead task is a work item with a hand-set deadline.
- **Spec:**
  - On a repeating event (or a category): `generates: [{ name, time, window }]`, e.g. `prep 15m, the day before`, `review 30m-2h plan 1h, within 2 days after`, `cook 1h30, 1-3 days before, prefer Sun`.
  - Each occurrence gets its own small item with that window. **Cancelled or replaced occurrences generate nothing**, so holidays clean up on their own (needs 4b).
  - Items appear under one parent per event ("Calculus II reviews"), so they roll up, link and show in the graph like any other work.
- **Plan:**
  1. Schema: `generates` on events. The items are not stored; compile creates them, with ids like `eventId@date#n` so locks and logged hours stick to an occurrence.
  2. Compile: expand after occurrences and changes, before flattening work.
  3. Solver size: 3 classes a week × 7 weeks × 2 is about 40 small items, fine for the MILP. Merge items with identical windows if it grows.
  4. "The evening before" means "the day before" until L2 has clock times.
- **Depends on:** events (4) and one-off changes (4b); ranges (1b) for "30m-2h".

---

## Round 3: findings from the first real run (1–19 Dec)

The planning session ran its real inputs (`planning/shed/`: about 75 items, 98h of capacity against 116h45 of demand) through the text parsers and `schedule()` with the Node solver: Optimal in 1.4 s. The engine held up; what hurt was how it reports an overloaded plan, how it splits work within a day, and small items. These go ahead of the remaining round 1 and 2 work (see Order).

### 20. Bug: items under 15 minutes get cut first: fixed

- **Diagnosis (reproduced):** a lone `time: 10m` item *is* scheduled when there's room. The solver rounds it up to one session. But when the plan is overcommitted it's the first thing cut: its smallest possible block (the 30m min session) buys only 10m of demand, so per hour of capacity it's the worst deal, and the 100-per-quantum overshoot cost makes the round-up look worse still. With 4h/day, a 40h item and a 10m item, the 10m item gets 0h. In the real run that hit "Charge front light", "TSO Enviar material" and "Agendar tutoria". A `35m/week` habit fails the same way and also loses its daily shape (see 21).
- **Fix:** in compile, round a fixed demand up to whole quanta (10m → 15m, said in the details panel) and cap its min session at that amount (`min(minSession, demand)`). Then its time costs the same per hour as anything else, and priority decides as it should. Tests: a 10m item survives an overcommitted week at equal priority.

### 17. Essential work: never cut first without saying so: done

- **Today:** priority is the only lever, and it's inherited. Meal prep and chores got priority 1 from "Life and admin", sat at the same level as studying, and were cut first in a tight run. The only sign was one line among 20 errors.
- **Spec:** `essential: yes` on an item or a group (inherited like priority). Its shortfall costs a tier above every non-essential item, whatever the priorities. If an essential item is still short, or any fixed item gets 0h, a warning says so at the top ("Meal prep got no time this week").
- **Plan:** schema flag; the model multiplies shortfall for essential buckets (`WEIGHTS.shortfall × 10`), with priority still ordering among essentials; text key `essential: yes`; a switch in the details panel; the 0h warning in `schedule.ts`.

### 16. Overcommit summary with suggested fixes: done

- **Today:** each short item is its own error, so an overloaded plan is a wall of red with no total and no next step.
- **Spec:** when anything is short, one summary at the top of the issues:
  - the total short ("18h45 more than you have"), and by when (the earliest deadline where demand passes capacity, from the EDF check);
  - the cuts grouped by top-level parent, largest first, with what each child lost;
  - up to three **suggested fixes**, each with what it would recover:
    - add hours on given days ("+2h on Sat 13 and Sun 14 covers the Dec 15 deadline");
    - lower a weekly rate or a range's planned value ("Marengos 15h → 12h/week saves 9h");
    - move a deadline past the plan end, or drop the item.
  - The per-item errors fold under the summary.
- **Plan:**
  1. `overcommitSummary(plan, sched)` in `schedule.ts`: totals and grouping need only the results.
  2. Suggestions from simple arithmetic first (EDF gaps, rate × weeks). Optionally re-solve the top two in the worker to confirm (about 1 s each); a suggestion's button applies it as a new version, so undo works.
  3. UI: a summary card replacing the top of the issues list.

### 14. Fragmentation: keep a sitting together

- **Today:** L1 decides hours per item per day, and its mixing term *rewards* more items per day when mixing is above 0.5. L2 then chops each item into 1–2h pieces and interleaves them, with nothing above the 30m minimum to stop small pieces. A 3h review came out as 30m + 30m + 1h + 1h15 over 3 days, and SD prep as 1h15 + 45m on one evening around a 30m gap.
- **Spec:**
  - An optional **sitting** length per item (`sitting: 1h-3h`, inherited): L2 never splits a day's hours for an item below the sitting min, and only splits above the sitting max.
  - Without one, a day's hours for an item stay in **one piece** unless mixing is high.
  - **Few days per item:** a small cost per day an item is touched, so a 3h review lands on one or two days rather than three, when the days have room. This replaces the per-session reward, which only applies within a day.
- **Plan:**
  1. L2 (`layoutDay`): split only above the sitting max; interleave whole pieces; never leave a gap of the same item around a different one shorter than its sitting min.
  2. L1: cost per day used for fixed items (on the `y` binaries), independent of mixing. Min session per item becomes `max(minSession, sitting min)` capped by its demand (see 20).
  3. Measure on `planning/shed/`: pieces per item and days per item before and after; solve time must stay around a second.

### 19. A whole-plan text format: done

- **Today:** week, changes, approximate rules and work each have a text view and a parser, but there's no single text for a whole plan. The planning session had to assemble `PlanInput` by hand around three parsers.
- **Spec:** one text with sections, each parsed by the existing parser:
  ```
  # plan
  from 2026-12-01 to 2027-01-20
  buffer 10%, min session 30m, mixing 0.5
  # week
  …
  # changes
  …
  # approximate
  …
  # work
  …
  ```
  - Header menu: **Copy plan as text** and **Paste plan**. Paste shows a preview with errors by line, and loads as one new version.
  - The same function backs a small Node script (`scripts/plan.ts plan.txt`) that prints the schedule and issues, for agents and quick checks.
- **Plan:** `planToText` / `parsePlanText` in `text-format.ts` (horizon and modifiers lines are new; the rest delegates). Round-trip tests on both examples and on `planning/shed/`.

### 18. Elastic weekly work ("Marengos 14–16h a week")

Already covered by **habits as weekly totals** with ranges (below): each week is a min–max range, so a landing day in week 1 shrinks that week toward 14h instead of making it 3.5h short. The real run makes it the next model feature after the fixes above.

### 21. Tiny daily habits ("5m/day")

- **Today:** `35m/week` for a daily 5-minute habit gets merged into 30m sessions every few days (min session), loses its daily shape, and suffers from 20.
- **Spec:** `time: 5m/day`. Habits under one quantum a day don't go through the solver: each day in their window reserves that time off capacity, and the day detail lists them as a checklist ("Contar calorias 5m"). Weekly results count them.
- **Plan:** compile subtracts per-day tiny habits from capacity (like events will) and records them per day; the day detail shows them. `Xm/day` at or above a quantum becomes a weekly-total habit with a daily preference.

### 22. Places: work that can only happen somewhere

- **Today:** nothing knows where you are. A 2h30 window added in Rio (09:00–11:30 Rio time, before the airport) got "Clean bike", but the bike is in Madrid. The workaround is a start date on every item tied to a place.
- **Spec:**
  - **Places** with a time zone: `Madrid (Europe/Madrid)`, `Rio (America/Sao_Paulo)`, plus sub-places that share a zone (`home Madrid`, `uni`).
  - A **place per date range**: Rio until 30 Nov, Madrid 1–19 Dec, Brazil 20 Dec–6 Jan. This is the date range of a week profile (3) with a `place` attached, so a trip carries its typical week, its place and its zone together.
  - **`where:` on work** (inherited like priority): `home Madrid`, `uni`, `Madrid` (any sub-place), or `anywhere` (the default). A day is in an item's window only if the day's place matches.
  - **Clock windows read in the day's zone:** "09:00–11:30" on a Rio day means Rio time. Display shows the zone when it differs from home.
- **Why it fits:** `where:` is one more filter on an item's window days in compile, like start and deadline, so the solver doesn't change. The zone only affects how clock times are read and shown, as in "Time zones on events only" (Later). The engine still works on calendar days.
- **Plan:**
  1. Schema: `places: [{ id, name, tz, parent? }]`; profile ranges (3) get `place?`; work gets `where?`. No ranges means one home place and nothing changes.
  2. Compile: per date, the innermost range's place; drop window days whose place isn't `where` or inside it. A warning if that leaves an item no days ("Clean bike: no Madrid days before its deadline").
  3. Text: `where: home Madrid` in work; `Brazil 2026-12-20..2027-01-06: Brazil mornings, place Rio` in ranges.
  4. With per-date grids and L2 clock times: windows and events are read in the day's zone, and the export writes `TZID`.
  5. Later, finer: sub-places within a day (uni in the morning, home in the evening) need clock times and travel buffers (5); until then a day has one place. Item 24 is the general form.

### 23. Pins at a time of day

- **Today:** a lock (pin) is `{ workId, date, hours }`. Two flashcard tasks pinned to a 01:00–02:30 plane window on 1 Dec were laid out in the afternoon, because the day layout doesn't know when a pin is meant to happen. The planning session's own placement step works around it by placing pinned work first.
- **Spec:** a pin may carry `at: "01:00"` (and so an end, from its hours). The day layout puts timed pins at their time and fits everything else around them. Pins without a time behave as now.
- **Plan:**
  1. Schema: `locks[].start?: "HH:MM"`, read in the day's zone (22).
  2. Before clock-time L2: `layoutDay` puts timed pins first, in time order, so at least the order is right, and the day detail shows their time.
  3. With per-date grids and L2 clock times: a timed pin blocks its cells first. A pin outside every window of that day gets a warning ("pinned at 01:00 but you're not available then").
  4. UI: an optional time field when pinning in the day detail. Text: `2026-12-01 01:00 Flashcards IPS 45m`.
- **Fits:** pins are already fixed in L1; the time only matters to L2.

### 24. Window tags and work requirements (offline, place, …)

- **Today:** all of a day's hours are interchangeable. On the plane only offline work fits (writing flashcards from downloaded slides), not Marengos or anything that needs internet.
- **Spec:** the same mechanism as `where:` (22), made general:
  - **Windows carry tags:** a plane window is `offline`; a uni window could be `uni`. Untagged windows have the defaults (online, at the day's place).
  - **Work carries requirements:** `needs: internet` (or `offline ok`), `where: home Madrid`. Inherited like priority.
  - An item only gets time from windows that meet its requirements.
- **Model:** this needs one new kind of row, still linear and with no new binaries. Per day, the hours are split into pools by tag (from the per-date grid, or from dated changes until then). For each requirement, the items that need it may use at most the hours of that day's windows that meet it: `Σ x[b,d] for b needing internet ≤ online hours of d`. The day's total row stays as it is. A whole day at one place is the simple case and stays a compile-time filter (22).
- **Plan:**
  1. Schema: `tags?: string[]` on week-grid blocks, dated windows and events' free time; `needs?: string[]` on work.
  2. Compile: per day, hours per tag set; skip the extra rows when a day has a single pool (the usual case, so model size barely grows).
  3. Model: one row per (day, requirement) where the day mixes pools.
  4. L2: sessions go into windows that meet their item's requirements.
  5. Text: `needs: internet` on work; `01:00-02:30 offline` on a dated window.
- **Watch:** keep tags few and user-defined (internet, a place, maybe "quiet"). It's tempting to grow this into a rules engine; it shouldn't.

---

## Round 5: projects as the organizing unit (spec only)

From the planning run. The user finds "work" vs "projects" confusing and organises everything by project, as in their Notion: SO, IRM, RC, IPS, SD, ALP, MNT (tutoring), Marengos (UAP). "Write flashcards Tue 1 Dec (SO, IRM)" is one task in SO and one in IRM. The planning session restructured `planning/shed` so every project is a top-level group and every task sits in its project, with no more cross-cutting groups like "Class keep-up" or "Overdue (Notion)". Already built: projects are top-level groups (`core/projects.ts`), Split by project, `#SO #IRM` in capture and in generated work, project labels in Today and the task browser.

### 25. Projects as an explicit concept in the UI and the docs: done (Plan sidebar is Projects, No project, + Project / + Task, Project picker)
- **Today:** a project is "a top-level group with children"; the Work panel says "exams, projects and tasks", and "work" and "project" are used loosely.
- **Spec:**
  - The outline is **Projects → tasks**, with optional sub-groups inside a project.
  - The words are consistent everywhere: a **project** is a top-level group, a **task** is anything inside one, and "work" stays an internal word.
  - A top-level item with no children is a **loose task**, shown in a built-in **"No project"** bucket at the end of the outline. Making it a project is one click ("Make this a project").
  - New tasks from capture without `#Project` go to No project (inbox rules unchanged).
  - The Work tab becomes **Projects**; "Add" asks for a project or a task in the selected project.
- **Plan:** naming pass over the UI, DESIGN.md and the tutorial; a No project group in the outline (virtual, not stored); "Make this a project" / "Move to project…" actions.

### 26. Every message names the project: done (`taskLabel`, `ScheduleBucket.label`)
- **Today:** issues, explanations, the overcommit summary and exports print only the task name. With per-project tasks this gives duplicates: "Prep Thu 3 Dec" twice, IRM's and IPS's.
- **Spec:**
  - Wherever a task is named, it reads **"IRM · Prep Thu 3 Dec"**: in text (issues, explanations, overcommit summary, ICS summaries, `npm run plan` output) and as the project's colour chip plus the name in the UI.
  - The prefix is left out when the name is already unique and the context is a single project.
- **Plan:** one helper `taskLabel(work, id)` in core used by `schedule.ts` (issues, explanation), `overcommit.ts`, `ics.ts` and the scripts; UI lists already have chips (Today, browser) and get them where missing (Plan sidebar issues, Weekly bars, Days, Graph tooltips).

### 27. Class routines make per-project tasks by default: done for events (`#SO` on the event line); course blocks wait for the timetable design
- **Today:** `generates` supports `#SO #IRM`, but by default a class's generated tasks sit under an "(from events)" group, and the user's routine (prep 15m the day before, flashcards 45m within 2 days, per class) is easy to end up writing as combined tasks ("Prep Wed 9 Dec (RC, IPS, SD)").
- **Spec:**
  - An event that belongs to a project (`project: SO` on the event, or a course block from the timetable brainstorm) generates its tasks **in that project** by default.
  - The routine is described once per project or once for all classes ("every class: prep 15m day before, flashcards 45m within 2 days"), never as a combined task.
  - The "(from events)" group is only for events with no project.
- **Plan:** `project?` on events (text: `class: SO …` category or `#SO` on the event line); `generatedWork` parents to it. Folds into the timetables brainstorm (ideas A–C) and should land with it.

### 28. Splitting a task that already has logged hours, pins or accepted blocks: done (`planSplit`)
- **Today:** `splitByProjects` gives the first copy the original id, so all logged hours, pins and accepted blocks stay with the first project, and the others start from zero.
- **Spec (what the planning session did, which kept the calendar still):**
  - Each project's copy gets its own length (prep 15m each, flashcards 45m each, or the original split evenly when not given).
  - Logged hours, pins and accepted blocks of the combined task are **handed out in order**: fill the first copy up to its length, then the next, by date and block start. So the blocks already in the calendar don't move, and each project shows what was done for it.
  - What can't be split cleanly (a block longer than a copy's length) is cut at the boundary, rounded to 15 minutes.
  - The split shows a preview: "SO gets 15m logged + the 10:00 pin; IRM gets the 10:15 pin".
- **Plan:** `splitByProjects` returns a mapping old block → new id; the UI writes log entries that move check-ins (a remove plus new check-ins on the new ids, so the log stays append-only and merges); locks and the accepted plan are rewritten in the same setup edit.

### 29. Stable task references in the text format and the log: done (path ids, `id:` key, orphaned-log warning; matching log entries by path on import is not built)
- **Today:** a plan built from text gets ids by position (w1, w2…) when there's no base plan. Removing one task shifts every id, and log check-ins then point at the wrong task. The planning session works around it by keeping its log by task name.
- **Spec:**
  - The work text keeps an **id per item**: an optional `id: so-prep-0312` key, printed only when it differs from what would be derived.
  - Without one, the id is **derived from the path** ("SO/Prep Thu 3 Dec" → a slug), stable across reorders and deletions; renames keep the old id via the existing matching (same parent and position).
  - Log entries stay by id; an import that can't find an id falls back to matching by path, and lists what it couldn't place.
- **Plan:** `id:` key in `parseWorkText` / `workToText`; slug ids for new items in `parsePlanText` when there's no base; a repair step on import (`log` entries with unknown ids → by path) with a report.

### 30. Clock windows and a time zone per date: done (`op: "windows"`, `tz`)
- **Today:** dated changes only set hours per day. "Mon 30 Nov, 21:00–23:00 Rio time" (a plane) can't be said, so the day layout puts the plane tasks in the afternoon and the user couldn't find them. (Offered before: per-date grid, Later.)
- **Spec:**
  - A dated change can give **windows** instead of hours: `2026-11-30 = 10:00-11:00, 21:00-23:00 @America/Sao_Paulo` (zone optional).
  - The day's hours are those windows, and the day layout places sessions in them, shown in that zone with a note when it differs from home ("21:00 Rio = 01:00 Madrid").
  - A `tags` part (`offline`) can come later (24).
- **Plan:**
  - `exceptions[].windows?: string[]` and `tz?: string`; compile uses them as the date's free windows (before events), and `freeWindows` takes them instead of the week grid.
  - Display converts to the home zone only for labels.
  - Calendar export writes `TZID`.
  - This is the per-date grid from Later, in its smallest form.

**Suggested order:** 26 (names, small, fixes real confusion now) → 29 (stable ids, prevents wrong check-ins) → 30 (windows per date, a real need on trips) → 25 (naming and No project) → 28 (splitting with history) → 27 with the timetables work.

## Next: timetables, courses and class routines (brainstorm): built F, D, A, B, C, E

Built in that order: one tap Cancelled / Moved / Replaced on an event in Today (F); Paste timetable in Schedule → Recurring (D); occurrence labels (kind, position in week, topic) and rules per kind with windows ending at the next occurrence (A, B); a class block per project in text (C, also `# recurring` in the whole-plan text); the term's sequence (E). Renamed generic (Recurring, `each:`, `category:`), plus a temporary Timetable editor (weekly grid + rule rows per project); replace it with a proper editor once the rule model settles (sequence and dated kind changes are text-only for now). Still open: G (merging when task counts grow; the semester example's 78 tasks solve in ~0.3 s), one-off kind changes on a single occurrence, rooms as places with travel buffers, holiday calendars by import, exam markers linked to a course.

**The problem.** shed can already tell most of a semester's story, but describing it takes too much manual work and has holes. A class timetable is easy to say out loud and should be just as easy to give shed. The rules around it should follow from that one description: prep before a class, review before the next one, labs to finish, holidays, a cancelled class.

**Example timetable** (the user's, IWM32 / TIT41 are rooms):

| | Mon | Tue | Wed | Thu | Fri |
|---|---|---|---|---|---|
| 09–11 | | SO | RC | IRM | SO |
| 11–13 | | IRM | IPS | IPS | RC |
| 13–15 | | | ALP | | |
| 17–19 | | | SD | | |
| 19–21 | | SD | | | |

**What should be easy to say:**
- **Basic:**
  - For every class, prep the day before; review and write flashcards before the next class of that subject.
  - No class on a given day (a holiday).
  - The professor isn't coming today: the class time is free, so plan something in it.
- **Advanced:**
  - SO's first class of the week is theory and the second is lab. Only theory needs prep; keep up with the content until the next theory class.
  - A lab needs about 1h more after it, due by the next lab.
  - After a given date there are no more labs, and every slot is theory.
- **Fine-tuned:** paste the semester's theory / lab plan as a list (week by week, maybe with topics).

**What exists today** (`events`, `eventChanges`, `holidays`, `generates`):
- Weekly events with a date range.
- One-off cancel / move / replace.
- Holidays by category.
- Work generated per occurrence, with windows in days relative to it (`day before`, `within 2 days after`) and per project (`#SO #IRM`).

**The holes:**
1. **No kinds of occurrence.** Theory vs lab needs two separate events today, and "first of the week vs second" can't be said at all.
2. **Windows only count days.** "Before the next class of this subject" or "by the next lab" depend on when that next one is, which can't be expressed.
3. **Changing the pattern from a date means splitting events by hand** (labs end, theory takes over).
4. **No semester plan:** there's no way to give the sequence of sessions (and their topics) for the term.
5. **Entering the timetable** means typing one event line per subject per slot; it should be a paste.
6. **A cancelled class works** (cancel frees the time, re-plan fills it), but takes several clicks instead of one in Today.
7. **Size:** six subjects × two classes × 15 weeks × two or three generated tasks is several hundred small tasks. The solver needs them merged or limited.

### Ideas

**A. One generic mechanism: tagged occurrences + rules with selectors** *(recommended core)*
- Every occurrence carries **tags**: its subject (`SO`), its kind (`theory` / `lab`, default from the series), its place, its week number, its position in the week (`1st`, `2nd`), and a topic if one was given.
- A **rule** matches occurrences by tags and generates tasks, e.g. `SO.theory`, `*.lab`, `SO 2nd of week`, or `RC from 2026-12-10`.
- Kinds and topics can be set by:
  - the series default;
  - a **position rule** ("1st of week = theory, 2nd = lab");
  - a **date range** ("from Dec 10: all theory");
  - a **semester list** (below);
  - a one-off change (exists).
- No new solver concept: compile expands occurrences, gives them tags, applies rules, and adds tasks, as generated work does today.

**B. Windows anchored on occurrences, not just days**
- Window ends (and starts) can be: an offset in days (exists); **the next occurrence matching a selector** (`next SO.theory`, `next lab`, `next class`); the end of this occurrence (`after`); a time of day (`the evening before`, needs `when:` which exists).
- Examples:
  - prep `day before evening → this class`;
  - review `after → next SO.theory`;
  - lab report `after → next SO.lab`;
  - flashcards `after → 2 days before the exam marker`.
- When there's no next one (end of term, a holiday gap), fall back to the plan end, or to a stated maximum ("within 7 days").

**C. A course block in text** (sugar over A and B), editable like the other text views:
```
course SO #SO
  Tue 09:00-11:00 theory, room IWM32
  Fri 09:00-11:00 lab, room IWM32
  from 2026-12-10: Fri theory
  theory: prep 30m day before evening; review 1h until next theory
  lab: finish 1h after, due next lab
  holidays: 2026-12-08, 2026-12-22..2027-01-07
```
- Expands to events, tags, rules and holidays. The same block printed back is the round trip.
- Spanish keywords too (`teoría`, `práctica`, `hasta la próxima`).

**D. Paste the timetable**
- Paste a table copied from the university site or a spreadsheet (tab-separated, like the screenshot) or a short text (`Martes 9-11 SO (IWM32)`).
- shed merges consecutive hours of the same subject into one class, reads the room in brackets as a place, and asks for the term's start and end dates.
- A preview shows the classes per weekday before adding them as course blocks (C), with no rules yet. A second step offers the common rules: prep day before, review until next class.
- **ICS import** from the university calendar (already in Later) feeds the same path.

**E. Semester plan as a list**
- Per course, a list of sessions in order: `1 theory: Intro · 2 lab: L1 Processes · 3 theory: Scheduling · …`, or a table by week.
- It fills kinds and topics onto occurrences in order, skipping holidays and cancelled ones. Topics name the generated tasks ("Review: Scheduling").
- Pasting a syllabus works the same way.

**F. One tap in Today for "class cancelled"**
- On an event in Today: **Cancelled** (also "professor not coming") does three things:
  1. cancels that occurrence;
  2. drops or moves its generated prep / review as its rules say;
  3. re-plans from now, so the freed slot fills with the most urgent work.
- **Moved** (another time) and **Replaced** (an exam in the slot) are next to it.

**G. Keeping the model small**
- **Merge** generated tasks per subject per week ("SO review, week 3"), or per subject per gap between two classes. They're one bucket for the solver, while Today still shows them per class.
- Fine-grained tasks only for the next 2–3 weeks; further out they're **weekly totals** per subject (habits machinery, P4). They become fine-grained as the weeks come close.
- Benchmark with the real timetable: 6 subjects, 15 weeks.

**H. Smaller pieces that help either way**
- **Holiday calendars** (national, university) as an ICS or a list, cancelling the `class` category.
- **Rooms as places** (TODO 22), so travel buffers between rooms or campuses can come later.
- **Exam markers linked to a course**, so its rules can say "flashcards until 2 days before the exam".

### Decisions (from the user)
- **Generic, not course-specific:** a course is a project with events ("classes"). The mechanism (tagged occurrences, rules with selectors, anchored windows) must work for anything that repeats: meetings, rides, tutoring sessions, shifts.
- **One task per occurrence:** each class gets its own tasks, so they can be scheduled separately; views group them (per project, per week, per event) to keep it readable. The solver may still merge where size demands it (G), invisibly.
- **No fixed look-ahead:** detail shouldn't depend on a horizon setting; it should be easy to change things as you go (re-plan, edit a rule, cancel one class).
- **A simple text form** describes the structure with enough detail: the course block (C) is the main way in, with the paste-a-timetable importer (D) producing it.

### Questions to settle before building (answered above; kept for the record)
- Is "course" a word in the UI, or just a project with events (A + C as plain text)?
- Do generated tasks show one per class (exact, many) or merged per week (fewer, coarser)? Probably merged for the solver, per class in Today.
- How far ahead are rules expanded in detail?
- Where do topics come from most often: typed, pasted syllabus, or the university's ICS?

**Suggested order:** F (one tap, small) → D (paste timetable) → A + B (tags, selectors, anchored windows) → C (course block) → E (semester list) → G as the numbers require.

## Next: one place to find and create tasks (user feedback): done (shared TaskList and QuickCapture; create from search with a pre-fill from the closest task; Big 3, before / after and project pickers use the same lists; + Task in Plan opens Add a task)

- **Create from the search bar:** searching for a task that isn't there should offer "Create ‘…’" right in the task browser, with the same understood-values panel as quick capture (length, day, due, before / after, project, essential), pre-filled from the search text and the selected project's usual settings (a similar task's length and attributes).
- **Collapse the ways to do things:** quick capture (Today), the task browser, Big 3 picker and + Task in Plan should become one component used everywhere, so there's one way to find, create and edit a task. Fewer UI modules overall; review each screen for duplicates.
- **The project picker** in a task's details is awkward (a native dropdown); use the same lister (search by project, with counts) as the browser.

## Next: quick capture as good as it can be

Adding a task from Today should be quicker than adding it in Plan, for two kinds of people: someone who types fast and wants shortcuts, and someone who mostly clicks and types little.

**Built (first pass):** the line understands a length (`45m`), a day (`tomorrow`, `Fri`, a date), a pinned time (`Wed 20:00`), a time it's due by (`by 19:00`, which re-plans the rest of today), `before <task>` / `after <task>`, `#Project` (several make one task each) and `!` (essential). While typing, a panel shows what was understood as chips, with buttons for length, today / tomorrow / a date, done by, pinned at, before / after a task, project and essential. Enter adds, Esc clears.

**To do:**
- **Done:** before / after uses the shared task list; "Due" is its own field and `due Fri` / `by tomorrow` work in text.
- ~~**Before / after a task with a real picker**~~ (user feedback): the dropdown is hard to use. Use a searchable lister like the Big 3 dialog and the task browser (by project, with due dates and time left), opened from the capture panel.
- **A plain deadline date, clearly:** "due" should be its own field with a date picker (and `by Fri`, `due 12 Dec` in the text), separate from "do it on this day" and from links to other tasks. Today the Day buttons set the due date, which isn't obvious.
- **Autocomplete in the line:** after `before`, `after` or `#`, suggest task and project names as you type; Tab accepts.
- **Edit chips in place:** click a chip to change it (a time picker, a task list) or × to remove it, including values that came from the text (rewrite the text to match).
- **Keyboard:** a global shortcut to focus capture (e.g. `n` or Ctrl+K), arrow keys through the option buttons, Ctrl+Enter to add and keep the panel open for the next one.
- **More phrases, English and Spanish:** "in 2 days", "next week", "this evening", "tonight", "every Mon" (a routine), "for 3 days" (a range), "about 1h-2h" (a range estimate), "after class" (relative to an event).
- **Show the consequence before adding:** where it would land today ("14:15–15:15, moves Reading to 16:00"), and warn when it doesn't fit before its deadline.
- **Templates:** recent and frequent tasks as one-click suggestions (same name, length and project).
- **Phone:** bigger option buttons, a sheet that opens above the keyboard, voice input via the system keyboard.
- **Undo toast** after adding ("Added Outline · Undo").

## Next: one calendar for dates (researched; phases 1 and 2 built)

Researched how others do it (Google Calendar's "this / following / all" exceptions, Calendly and Reclaim's weekly hours with date overrides, My Study Life's holidays that hide regular classes but keep one-offs, time off as an event, "skip occurrence" in task apps). Chosen mix: one calendar as the screen, one "date change" shape for everything dated, and a command box.

- Built (phases 1, 2): the Schedule view (click a class, a day, drag a range, type a command; preview of tasks and hours before applying).
- Built (phase 3): the Week tab: one weekly grid for free time (paint / erase), events and recurring classes with their rules, and the daily checklist; replaced the Timetable dialog. Simple row editors for events, markers, reminders and the checklist in the sidebar, and every sidebar list folds.
- Then (phase 4): decide which sidebar boxes the calendar and the week make redundant (the typical-week bars and calendar dialog, the events and markers lists are fallbacks for now); keep the whole-plan text as the text form.
- Ideas: a replaced class as a "test" kind so rules like "test: study 3h within 5 days before" apply; periods (term, exam season) with their own week; one-day room changes (needs `place` on event changes).
- **Alternate schedules for days (user feedback).** Setting a holiday isn't good enough yet, and changing the schedule *within* a holiday is hard or impossible. You should be able to give a day (or a range) its own alternate schedule: edit which classes happen and at what times, how much work time there is and when (clock windows), and so on, all in one place. A holiday would be one case of this (or something like it), instead of separate pieces (holiday categories, a known change for the hours, one-off changes per class). Likely shape: a "day plan" opened from a day in Schedule → Dates, showing that day's timeline like the Week grid (free time to paint, the classes to move, cancel or add), saved as the existing pieces or as a new dated override of the week.

## Done: "pick a day" reminders for repeating things

For repeating things whose day is decided each time (the mentoring session): an option on a repeating task or part, "remind me to pick the day", that makes a small generated task each time ("Pick the day for Session, week of Dec 14"), shown in Today or Review a few days ahead; picking a day and time pins that occurrence (a timed lock on `session@date`), and the prep and planning parts plan around it. Built: repeating tasks, repeating groups (in order), and the pick-the-day option with its card in Today and Review. Later: re-picking from the card after pinning (today: drag it in the calendar), and a "how long" per pick.

## Places and travel times: phases 1 and 2 built (fixed events and routines). Later: going home between classes when the gap is long, tasks with a place or done on the way, another start-of-day place, commutes in the calendar export, choosing the commute rule

Events get a place (uni, home, gym, office) and the plan knows travel times between places, set once ("uni ↔ home 1h"). Between two events at different places, shed adds the commute itself (instead of typing `after 1h` on each event), and a routine "at home" (lunch, dinner) waits for it. Example: tutoring at uni 13:00-15:00, lunch at home preferred at 14:00 → commute 15:00-16:00, lunch 16:00. Today this is done by hand with buffers (`after 1h`) and flexible events (`flex +3h`). Also: rooms as places, a default place per day ("home" unless an event says otherwise), and travel shown in Today and the calendar.

## Done: reminders as tasks (4 Dec 2026)

A reminder is a task marked "never planned": everything tasks have (repeat every N days or on weekdays, start, until, waits for, project, search) with optional minutes that come off its days. Shown and ticked in Today. The daily checklist merged into it. Add one in a line: `Change aligners every 10 days reminder`. Later: "repeat from when it was ticked" (the next aligner change 10 days after the real one).

## Done: routines that follow others ("a shower after every bike ride")

`follows: { match, gap?, only? }` and `prefersAfter` on an event: after each event that day matching it (title contains / category is), right after; on other days its own time and flex, moved to right after the day's last "prefer after" match when that's within its flex; `only` (written with a length: "daily 20m Shower, follows bike") means nothing on other days. Later: follow a planned task (a ride planned as work), not only events.

## Idea: routines that follow another ("dinner after the bike ride")

A flexible event could say it comes after another event that day: `Dinner, flex +2h, after Bike ride`. On days with the ride, dinner starts no earlier than the ride's end (plus its buffer, e.g. a shower); on days without it (or when it's cancelled) dinner keeps its own time. Placement would go in "after" order. Today a dinner that may only move later (`flex +2h`) gets close, but if the ride moves past dinner's usual time, dinner can end up before it.

## Done: show when an event was moved or replaced (Today, One week, Plan calendar; the month view already did)

In Today, the calendars and the Routine grid, mark an occurrence whose time was changed (a one-off move, or a routine shifted to fit) or that was replaced by something else, e.g. a small "moved" / "replaced" tag with what it was ("usually 19:45", "instead of Zwift"), so a changed day is visible at a glance.

## Done: set times, pick later, places on tasks, one task editor (user feedback, 3 Dec 2026)

Tasks are still planned by shed by default; these are opt-in (core/set-time.ts):
- **A time you set no longer shows "outside free time"**: it adds its hours to the day instead of taking work time, and shows "overlaps <event>" when it lands on one. Only overflow says "no room left today".
- **At a set time** (`set time: 2026-12-09 14:00`): a meeting that is work; held there for its length, essential unless said otherwise. Quick capture: `Get the package 1h at 3` (today, re-plans the rest of today), `3pm`, `a las 5`.
- **I'll pick the time later** (`set time: later, remind 3d`, or a known day only): planned in its window meanwhile; the Today / Review card is now "Pick a time" (day, time and place). Capture: `time later`.
- **Places on tasks** (`at: home or office`): with a set time the day gets the commutes; undecided ones reserve the longest round trip until picked.
- **Edit task panel** from Today, the task browser (click a task), Projects (pencil) and the calendar (click a block): name, length, when, at, deadline, essential, notes, more settings folded.
- **Where it ended up**: next blocks in the editor (each opens that day in the calendar, highlighted), a chip on each Projects row, "next …" in task lists.

Still open: a set time on a repeating task's occurrence still uses its own pin; commutes for tasks without a set time (planned at a place).

## Done: consistency review (3 Dec 2026)

- **One "fixed block"** (core/fixed.ts) behind calendar drag, Move in Today, Do now and the editor: fixing or moving one block keeps the task's other hours that day (Move used to lose them). A change to today re-plans the rest of today everywhere. The editor lists a task's fixed blocks (✕ to unfix, "Fix a block" to add) for every task without a set time, not only repeat occurrences; 0h holds aren't shown. Wording: "fixed", not pinned / locked.
- **No more browser prompts**: Move, Partly done, event time, Replace, Time of day (renamed from When), Split by project and New branch use the app's own dialog (ask.tsx).
- **One "ask me ahead"**: a repeating task's When is "Plan each one for me" / "I'll pick each one's time, remind N days before" (still `pickDay` underneath); the separate "Pick the day" setting is gone.
- **Places**: a task at a set time with no place is where its project's events are. Not for other tasks: homework isn't done at the class.
- **Time ranges** (were "slots", which also meant an event's time): focus, split, clear, free & refill. Swap and Another time are gone (drag blocks instead). A task at a set time is never put in a range or suggested for one; clear warns about set times and fixed blocks inside and leaves them. A cleared range shows as "No work" on the timeline, and blocks fixed in it say they overlap it. The editor shows which fixed blocks come from a range.
- **Overdue includes generated tasks** (a repeat's occurrence, a task an event makes): Catch up and Review list them with Done / Remove (stored tasks: Done / +1 week / Backlog); fully logged ones aren't overdue; missed time that's overdue isn't also listed as "back in the plan". The task panel says it's overdue and that a fixed block still gets it done (a block after the deadline is honoured). Get ahead marks overdue items instead of "due" a past date.
- **Names open the task panel** in Catch up, Get ahead, Pick a time (Today and Review) and Review's lists.
- **One Catch up panel** (Get ahead folded in): its header says whether there's free time right now ("30m free now · until Dinner at 20:00", hideable) or not; then Overdue (with "Do now" when there's free time), Missed on earlier days, and Get ahead (only with free time, never overdue work).
- **More settings no longer repeats the panel**: in the task panel it leaves out When, At, Deadline, Essential, fixed blocks and fixed hours (Projects' own details still show them).
- **A meeting on a known day, time later** reads from quick capture in more ways: "Meeting with Ana 1h on Dec 9 time later", "… on Tuesday, time tbd", "… 15 ene 1h, tbd" (two-word dates, "on", commas).
- **Mixing at its minimum is kept** (user report: Scrum Work, 1h15, mixing 0, planned 30m+15m+15m+15m on four days): a task with mixing 0 and a sitting (1h30) or less left is one session. Longer ones keep blocks as a preference (making each of their days a whole sitting made plans like the real-run fixture hit the 8s solver limit). The day layout splits a task by its own mixing, not the day's average.
- **Tasks look the same everywhere** (task-name.tsx): color dot, project chip (hidden when it only repeats the name), name, ↻ date chip for generated ones; a part of a generated group gets the group's date. Used by the agenda, Completed, Big 3, Catch up, Pick a time, Review's lists; the task browser shows the ↻ chip too.
- Small things: Essential says "on because it has a set time" when that's why; removed dates of a series can be brought back from the series in the task browser; delete buttons say how to undo.

## Next: hosting and sync (decision pending)

Today a plan lives in one browser's storage, and phone ↔ laptop means exporting and importing a file. The goal: work locally and offline on any device, with changes reaching the other devices without moving files by hand.

**What makes this easy:** the plan is already made of pieces that merge without a server deciding anything (R4.4). Versions are immutable nodes with ids, and log entries are append-only with ids. Syncing is "send the pieces the other side lacks, fetch the ones I lack". The only conflict is two devices moving the plan's current version, and the handoff rule already handles it (newer wins, the other becomes the branch "other device").

**1. Hosting (needed by every option):** a static deploy of the web app over HTTPS (Vercel, Netlify or Cloudflare Pages). This is what makes the phone install and offline cache work.

**2. Sync, options:**

| Option | How it works | Pros | Cons | Who does this |
|---|---|---|---|---|
| A. Minimal sync server (recommended) | A small endpoint stores the plan's pieces by id: push new ones, pull since a cursor. No merge logic on the server. Optional end-to-end encryption, so the server only sees ciphertext. | ~100–200 lines (a Cloudflare Worker + D1/R2, or Node + SQLite on a small VPS, or self-hosted). Works in the browser and in native apps. Offline-first stays: every device keeps a full copy. | One thing to run and secure; a login or token per user. | Actual Budget (optional self-hosted sync server, E2E), Obsidian Sync, Things Cloud, Standard Notes |
| B. The user's own cloud folder | The plan file (or one file per piece) in iCloud Drive / Dropbox / Google Drive / Syncthing; each app reads and merges it. | No server of ours. | Browsers on phones can't watch a folder; works well only for native apps. Sync timing is up to the cloud client. | Obsidian (vault in iCloud/Dropbox), Logseq, KeePass |
| C. The user's Google Drive app folder | The app stores the plan in a hidden Drive folder via the Drive API, from web and native. | No server of ours; the user's own storage. | OAuth in the browser, Google's app verification, tied to Google. | Many small PWAs, password managers |
| D. A sync engine or backend service | PouchDB/CouchDB replication, Automerge or Yjs with a sync server, Replicache/Zero, ElectricSQL, PowerSync, Firebase/Firestore offline persistence. | Battle-tested offline replication. | A big dependency for data that's already mergeable; vendor lock-in for hosted ones. | Many collaborative apps (Linear, Figma-style tools use their own engines) |

**3. Native apps, options** (all reuse the current web code and the HiGHS wasm solver):
- **Capacitor** wraps the web app for iOS and Android. The big win: real **local notifications** for blocks and reminders, which fixes the "browser alarms only while open" and "Google ignores .ics alarms" problems. Also background sync and file access.
- **Tauri** for desktop (small, uses the system web view), and it also targets mobile.
- **Electron** for desktop: simplest, but heavy.
- The browser version stays: same code, same sync. It keeps working offline once installed.

**Recommendation:** host the web app, then option A with end-to-end encryption, then Capacitor on the phone for notifications. Decisions for the user first: who runs the server (a managed service or self-hosted), whether end-to-end encryption is wanted (it means a passphrase to remember), and single-user token vs accounts.

## Next: desktop app (Option B: Tauri around the same UI; phone stays the web app)

Decided 4 Dec 2026 over a handmade C port: a C port means rewriting ~14k lines of planning logic and ~13k of UI on three platforms, and the phone would still need the web app (two planners to keep in step). Option B keeps one codebase and gets the native benefits that matter: data in a real file, a local MCP server for Claude Code (no network), tray, global hotkey, notifications. If the UI ever feels slow, rewrite the hot parts natively later.

**What makes it easy:** there is no server logic (no API routes, no server actions); the planner runs in the page (HiGHS as WebAssembly, in a worker); storage is two functions (`loadLastPlan`, `savePlan` in `src/lib/db.ts`); the planning core already runs in Node (`solver-node.ts`, the tests).

**Phases**
1. **Static build.** `output: "export"` so the app is plain files. Check first: Cache Components and Partial Prefetching (`next.config.ts`) with a static export (read `node_modules/next/dist/docs/`); `headers()` for `/sw.js` doesn't apply to an export (the desktop app doesn't need the service worker; static hosting sets that header itself).
2. **Tauri shell (Windows, Linux, macOS).** Loads the static build; `next dev` during development. One window, remembers size and place, single instance. WebView2 on Windows (Chromium); check WKWebView (macOS) and WebKitGTK (Linux) for the solver worker, WebAssembly and IndexedDB.
3. **Storage behind an interface.** `PlanStore { load, save, list, watch }`: IndexedDB in the browser, a file in the desktop app (SQLite through the Tauri SQL plugin: trees, log entries and meta as tables; or one JSON file per plan to start). First run imports what the browser had (the existing Import merge in `core/handoff.ts`). `watch` reloads when something else (the MCP server) changed the file.
4. **Local MCP server.** A stdio MCP server in TypeScript that reuses `src/core` and opens the same file: search tasks (the query language), today's agenda and catch up, add a task (quick capture's parser), check in / done, fix a block, move an event this day, explain the day (why is this here, why this gap). Writes go through the same version tree and log, so undo works; the app sees them through `watch`. Started by Claude Code from its config (`command: shed-mcp`), no ports open. Later: the same tools over the app's own process (Tauri sidecar) so they share one writer.
5. **Native features, one at a time:** tray icon with today's next block; a global hotkey for a quick-capture window; notifications for the next block and reminders (real ones, not the browser's while-open alarms); start at login; `.shed.json` opens in the app; native menus (File, Edit with undo / redo).
6. **Phone:** the same build on static hosting (Cloudflare Pages or similar) as an installable web app. Useful once sync exists.
7. **Sync:** "Next: hosting and sync" option A (a small server storing pieces by id, end-to-end encrypted). The desktop app and the phone are just two devices.
8. **Shipping:** Tauri's updater; signing (Windows SmartScreen warns on unsigned builds; macOS needs notarization, an Apple developer account, to open without a warning). Unsigned builds are fine for personal use.

**Order:** 1 → 2 → 3 → 4 (the MCP server is the reason to do this) → 5 as wanted → 6 + 7 together.

**Done 4 Dec 2026: phases 1–3.** Static export (`npm run build:desktop`), the Tauri shell (`npm run desktop:dev` on the :3000 dev server, `npm run desktop:build`), plans as files in `%APPDATA%\com.erb.shed\plans` with a watcher; the first run says how to bring a plan over (Export in the browser, Import in the app). Checked on Windows (WebView2): solver worker, HiGHS, saving, outside edits, restart, single instance. Not yet: the installer (`tauri build` without `--no-bundle` downloads NSIS/WiX), app icons (Tauri's defaults), a content security policy, macOS and Linux. Known gap: an outside edit that lands within 300 ms of an unsaved change in the app is overwritten by the app's save (phase 4's single writer fixes it).

**Done 4 Dec 2026: phase 4.** `src/mcp/` (`npm run mcp`, registered for Claude Code in `.mcp.json`): shed_today, shed_days, shed_explain, shed_search_tasks (the query language), shed_add_task (quick capture), shed_check_in, shed_mark_done, shed_fix_block, shed_schedule (the Schedule command box), shed_undo. Reads the desktop app's plan file (`SHED_PLANS_DIR` to point elsewhere); setup edits are commits (Undo in the app works), check-ins and done marks are log entries; a write re-reads the file and keeps what the app saved meanwhile (refusing only when the app moved to another version during the call). Still open: the single writer (the tools through the app's process when it's running).

**Done 4 Dec 2026: phase 5, first part.** Tray icon (tooltip: today's block on now or next; menu: Open, Add a task…, Start at login, Quit; left click opens); closing the window hides it to the tray; Ctrl+Alt+Space anywhere opens Add a task; notifications when a block starts and once a day from 09:00 for reminders due (`desktop-bridge.tsx`, `lib/desktop-status.ts`); start at login (off until ticked in the tray; starts hidden). 

**Done 4 Dec 2026: phase 5, second part.** A capture window of its own (Ctrl+Alt+Space or the tray: one line, read as Add a task reads it, sent to the main window, which adds it and answers; Esc or clicking away hides it). Native menus (File: Add a task, Import, Export, Settings, Close, Quit; Edit: Undo/Redo and the clipboard; View: Today/Plan/Schedule/Review, Search; Help: Guided tour, About). Settings… (tray and File): block notifications on/off and when (at the start, 5 or 10 min before), reminders on/off and at what time, start at login; kept on this computer. Files: the installer (NSIS, per user: `npm run desktop:build`) makes `.shed` open in shed; the desktop app exports `.shed`; an opened file is imported as Import does (merged if it's the same plan), also while the app runs. The single writer: the app's save refuses to replace a file changed from outside since it last read it (`store_write` with a guard) and merges the two first (`mergeOutside`: a log union; if both changed the plan, the newer stays and the other is the branch "outside edit"); an outside change seen by the watcher is merged in the same way instead of replacing what the app has.
Not yet: the installer hasn't been built here (it downloads NSIS on the first build). Notifications from shed.exe run without installing show as "Windows PowerShell"; installed, they're shed's.
**Open questions:** SQLite or JSON files; one writer (MCP through the app) or two (a shared file with a lock); whether the MCP server may change the plan without asking in the app first.

## Done: branching, first iteration (manage branches and switch between them; built 4 Dec 2026, decisions: shared log, accepts per branch, main moved to the real plan)

**Today:** the version tree has named branches (`core/history.ts`: `createBranch`, `checkout`, `deleteBranch`), the header has a branch picker and New branch. Problems found 4 Dec 2026:
- **Working with no branch.** After an undo past a branch's tip, an import (`other device`), or checking out a version, `currentBranch` is null and the picker says "(unnamed version)". Edits keep going but no branch follows them; picking "main" then jumps back and the unnamed line disappears from the picker (only redo reaches it). The real plan was 190 versions ahead of main this way.
- No rename, no delete in the UI, no way to see what a branch is or how it differs, nothing that says you're not on main.

**v1: one panel to manage branches, and never lose your place**
1. **Always on a branch.** Editing with no branch moves the branch you came from if you were at its tip; otherwise it starts a new branch ("main 2", "from Dec 4") and says so. Opening a plan that is detached (like the real one) asks: move main here, or keep it as a new branch.
2. **Branches panel** (side panel, like the task panel; from the header's branch name). Each branch: name, last edited, versions since it split off, where it split from, and a one-line summary against the current one (tasks added / removed / changed, hours per week). The current one marked.
3. **Actions:** switch; new branch (from here, or from any branch's tip); rename; duplicate; delete (only the pointer: its versions stay, undo brings it back); "make this main" (swap names). The `other device` branch from an import explains itself and offers keep / merge-by-picking / delete.
4. **Switching is safe:** it never loses anything (every tip is a branch); the header shows the branch name, highlighted when it isn't main, so a what-if is never mistaken for the real plan.
5. **Undo / redo stay inside the branch** (as now: the current branch follows HEAD).
6. **Tests:** the detached cases (undo then edit, import conflict, checkout of a version), rename / delete / make-main, switching after each.

**Decisions for the user**
- **The log is shared by every branch** (check-ins, done, ticks: they're what happened, not a plan). Keep it that way? (Recommended.)
- **Accepting a plan on a branch:** today an accept is plan-wide, so accepting on a what-if replaces the accepted plan for main too. Options: accepts belong to the branch they were made on, or accepting is only allowed on main.
- **Detached real plan:** move main to where you are (recommended), or keep main where it was and name the current line.

**v2 (done 4 Dec 2026):** Compare (a branch's plan solved next to yours: hours per week, per task with shortfalls, what's on other days, and tasks set up differently with "Take theirs", one undo step each); History (your line's versions with what each changed, branch from any of them, and lines no branch points at, which can be made branches). Later: compare any two versions, merge several tasks at once, take a whole project.

## Next: UI revamp, a hacker-ish, straightforward look (user wish, 5 Dec 2026)

The app looks like most sites built with shadcn today: rounded cards, soft shadows, muted greys, icon buttons, generous spacing. The user wants something plainer and more direct, closer to a terminal or a tool than to a product page.

**Direction (to settle with the user before building):**
- **Type:** monospace everywhere, or at least for numbers, times and the task lists; one size scale with few steps.
- **Surfaces:** flat. No shadows, no gradients, square or nearly square corners; 1px lines or nothing to separate things instead of cards inside cards.
- **Density:** tighter rows and spacing; more of the plan on screen at once (Today, the task browser, the week).
- **Colour:** a dark base with a few strong colours used for meaning (now, late, done, fixed), not decoration; project colours kept but flatter.
- **Words over icons:** labelled buttons and `[brackets]` / key hints (`u undo`, `/ search`, `a add`) where an icon alone says little today; keyboard first, with the shortcuts visible.
- **Text as UI:** lean on what's already textual (the plan text format, the Schedule command box, Add a task's one line, the search language) and show results as plain aligned text where that reads better than widgets.
- **Motion:** little or none.

**How:** the theme lives in `globals.css` (CSS variables) and the `src/components/ui/` kit (shadcn on Base UI), so most of it is a new set of tokens and restyled primitives, then a pass over each view (Today, Plan, Schedule, Review, the task browser and editor, dialogs, the capture window) for spacing and the icon-only controls. Same build for the web app and the desktop app.

**Decided (user, 5 Dec 2026):**
- Same layout for now: a restyle, not a rethink. Layout changes, if any, come later and separately.
- Dark only: no light theme (drop the light tokens and any theme switch).
- References: wassimulator's Blick, Voidstar's File Pilot, Epic Games' RAD Debugger (raddbg). Handmade-style tools: dense, flat, fast-looking, monospace-friendly, colour used for meaning.
- The phone layout stays as it is (it takes the new look through the shared tokens, nothing phone-specific).

**Steps:**
1. Reference board: screenshots of the three apps side by side; pull out the concrete rules (background and panel colours, line colour, accent colours, font and sizes, row height, how buttons, tabs, inputs and focus look).
2. Tokens: a new dark palette and type scale in `globals.css`; corner radius to 0–2px; shadows off; the font (a monospace for data, and decide whether it's monospace for everything).
3. Primitives: restyle `src/components/ui/` (button, input, select, tabs, toggle, switch, dialog, tooltip, badge, card) flat and compact; check every view at that point, since most of the look comes from here.
4. Views, one at a time: Today, Plan (calendar, Projects, the graph), Schedule, Review, the task browser and editor, the header, dialogs, the capture window. Tighter spacing; labels or key hints where an icon alone says little.
5. Check: contrast (WCAG AA on the new palette), the phone layout, the desktop app.

## Later: needs real clock times

- **Per-date clock-time grid:** a 48-cell grid per date in compile (profile grid, minus events and buffers, then exceptions). Daily capacity becomes the free cells; nothing changes for the solver. This is the foundation for everything below.
- **L2 placement in real times:** sessions placed in the free cells around events, with real start and end times (delivers the "clock-time day windows" open item, §10). The real run needed this badly (round 3, request 15): the planning session wrote its own step to pour sessions into the day's free windows (`planning/shed/windows.json`), which is a prototype to learn from. It also needs a **time-of-day preference** per item: `when: evening` (or `morning`, `afternoon`, `18:00-22:00`), and for generated work, relative to its event ("the evening before"). Class prep belongs the evening before, not at 15:00.
- **Merging buffers** of back-to-back events.
- **Exact deadline time:** the free cells before the time, and `deadlineEvent: eventId` so the date and time follow an exam event.
- **ICS import:** `VEVENT` → events, including weekly `RRULE` recurrences, `TZID` and all-day events (all-day → date-only, never 24h busy). Use a library (`ical.js`) rather than parsing `RRULE` by hand. Preview before import, one new version (undo-able), re-import matched by `source: { kind, id }`.
- **Time zones on events only (round 2):** a flight leaves at 19:30 Rio time and lands at 10:15 Madrid time. An event may carry its own `tz` (and an end `tz`); compile converts it to the date's zone to know which hours it takes, and ICS export writes `TZID`. The engine still works on calendar days. This is the smallest piece of time-zone support that makes trips export right.
- **Calendar export (round 2, request 13):** an **ICS file** of the plan for a dedicated calendar.
  - Google Calendar imports an .ics into a chosen calendar in one go. So there's no API, no OAuth, no server and no batch limit (the user hit failures on large API batches).
  - Events (classes, routines) export as repeating `RRULE` series, with their one-off changes as exceptions. Planned study sessions export one by one, since they differ from week to week.
  - Each exported event has a stable `UID`, so re-importing after a re-plan updates instead of duplicating.
  - Sessions need L2 clock times; events alone can be exported as soon as they exist.
- **Notion CSV import:** database rows → work items; project relations become parents; date → deadline (range → start..deadline); `Done` → logged or skipped. **Duration is never inferred from the date**: a mapping step picks the estimate column (or a default per project), and items without one are flagged "needs an estimate". The mapping is remembered per source.

## Skip or defer

- **Time zones in the engine.** They break "a date is a UTC calendar day", travel days have odd lengths, and daylight saving is where bugs hide. The solver gains nothing from them. Only events carry a zone, for blocking the right hours and for export (see Later).
- **Solver-chosen routine variants.** Hand-picked only (see 5).
- **Notion API.** Needs a token and a server route, which clashes with "everything stays in the browser". The CSV covers the need.
- **Google Calendar API sync.** Same problem (OAuth, a server, batch limits). An ICS file imported into a dedicated calendar covers it.

## Order

**Done:**
- Finish N days before (1).
- Range estimates (1b), for fixed demand.
- The tiny items bug (20).
- Essential work (17).
- P0 Foundations: storage split and v3 migration, whole-plan text (19), the anonymised run fixture and benchmark, the overcommit summary (16).
- P2 Daily loop, P3 markers / reminders / checklist / review, P4 routines, P5 calendar export and Notion import, P6 phone polish (see R4.7 for what each left open).
- P1 Events and clock time: events, one-off changes and holidays, buffers, per-date free windows, L2 at clock times with `when:`, sittings and timed pins (23), the in-day part of 14, the Calendar view with drag-to-pin.

**From here, the round 4 phases set the order** (R4.7). Where each earlier item went:

| Phase | Items |
|---|---|
| P0 Foundations | storage split and v3 migration, whole-plan text (19), run fixture and benchmark, overcommit summary (16) |
| P1 Events and clock time | events (4), one-off changes and holidays (4b), buffers and variants (5), per-date grid, L2 clock times with time-of-day preferences (15), timed pins (23), in-day fragmentation (14) |
| P2 Daily loop | status and Big 3, Today, check-ins, re-plan from now with stability, quick capture, responsive layout and PWA shell, file handoff |
| P3 Markers, reminders, checklist | markers, reminders, checklist habits (21), weekly review |
| P4 Routines | weekly totals with ranges (11, 18), generated work (8, 12), days per item (14), per-unit ranges |
| P5 Import and export | ICS export with alarms (13), Notion CSV import (6) with marker heuristic |
| P6 Phone polish | offline checks, install prompt, touch controls, phone solve fallback |
| Then | week profiles with places and zones (3, 22), tags and needs (24), reserve days (2), deadline time (6), ICS import, event time zones |
