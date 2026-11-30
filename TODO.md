# TODO

Feature requests from a real planning test run (30 Nov 2026 – 20 Jan 2027): a student with class weeks, near-daily bike training, a side project, a 2.5-week trip to Brazil (UTC-3) over Christmas, and January exams. They came in two rounds: the first 7 requests, then 6 more from planning weeks 1–3 (marked *round 2*). **Not implemented unless marked done.** Section numbers refer to DESIGN.md.

## The rule these were judged by

shed answers **how many hours go to which work on each day**. The solver (L1) sees whole days and amounts of time; clock times only matter when building capacity (the typical-week grid) and when placing sessions within a day (L2). A feature that lives in those two places fits. A feature that makes the solver take new kinds of decisions needs a strong reason.

By that rule most requests fit. **Habit patterns** (as first asked) and **time zones** don't, so they're redesigned or deferred below. Round 2 mostly fits too: range estimates and weekly habit totals reuse the shortfall machinery, and work generated from the timetable is an expansion done in compile. Direct Google Calendar sync doesn't fit "everything stays in the browser", so export goes through an ICS file.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

## What exists today

- Availability is hours per day: `capacity.weekday` (7 numbers), optionally from `capacity.weekGrid` (7 × 48 half-hour cells, typical week only), then dated `exceptions` (`set` / `add` / `mul` hours over a date range), then approximate `stats`, then `buffer`. There are **no clock times on specific dates**.
- L1 is a MILP on whole days in 15-min quanta. L2 (`layout.ts`) places sessions on an **abstract** day; clock-time placement is an open item (§10).
- Work has `start` / `deadline` as **dates**, `finishEarly`, `priority`, `minSession`, `maxPerDay`, `mixing`, demand kinds `fixed | derived | rate | share | fill`, parts (`parent`) and links (`after`, `inOrder`).
- `locks` / `actuals` pin hours of a work item to a date (no time of day). Shortfall and pace deviation already have costs in the objective.
- Import/export: only the app's own JSON. Dates are UTC calendar days with no time zones (`dates.ts`).

---

## Do: fits the model

### 1. Finish N days before (`finishEarly`): done

- **Spec:** `finishEarly?: days`. The plan targets a deadline N days before the real one; the days between stay available for review and other work. Shown as the real deadline marker plus a lighter "planned finish" marker.
- **Plan:** compile moves `to` back by N days (inherited by parts like `deadline`). Text key `finish early: 2d`; a field in the details panel. Tests: the plan is done by the earlier date, and the real deadline still shows.

### 1b. Range estimates with a planned value (round 2)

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
  3. UI: a profiles list in Availability, and range bands across the top of the timeline (nested for sub-ranges).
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

## Later: needs real clock times

- **Per-date clock-time grid:** a 48-cell grid per date in compile (profile grid, minus events and buffers, then exceptions). Daily capacity becomes the free cells; nothing changes for the solver. This is the foundation for everything below.
- **L2 placement in real times:** sessions placed in the free cells around events (delivers the "clock-time day windows" open item, §10).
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

1. ~~Finish N days before.~~ Done.
2. Range estimates (1b): only changes the model, helps every tight week, and habits and generated work build on it.
3. Habits as weekly totals: one constraint per week; uses 2.
4. Reserve days.
5. Week profiles.
6. Events (hours taken off a date), one-off changes and holidays (4b), then simple buffers and hand-picked variants.
7. Work generated from events: needs 6.
8. Rough deadline time.
9. Later: per-date grid → L2 clock times → exact deadline time and buffer merging → ICS import → event time zones → calendar export (ICS) → Notion CSV.
