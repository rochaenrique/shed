# TODO

Feature requests from a real planning test run (30 Nov 2026 – 20 Jan 2027): a student with class weeks, near-daily bike training, a side project, a 2.5-week trip to Brazil (UTC-3) over Christmas, and January exams. **Not implemented yet.** Section numbers refer to DESIGN.md.

## The rule these were judged by

shed answers **how many hours go to which work on each day**. The solver (L1) sees whole days and amounts of time; clock times only matter when building capacity (the typical-week grid) and when placing sessions within a day (L2). A feature that lives in those two places fits. A feature that makes the solver take new kinds of decisions needs a strong reason.

By that rule most requests fit. **Habit patterns** (as first asked) and **time zones** don't, so they're redesigned or deferred below.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

## What exists today

- Availability is hours per day: `capacity.weekday` (7 numbers), optionally from `capacity.weekGrid` (7 × 48 half-hour cells, typical week only), then dated `exceptions` (`set` / `add` / `mul` hours over a date range), then approximate `stats`, then `buffer`. There are **no clock times on specific dates**.
- L1 is a MILP on whole days in 15-min quanta. L2 (`layout.ts`) places sessions on an **abstract** day; clock-time placement is an open item (§10).
- Work has `start` / `deadline` as **dates**, `priority`, `minSession`, `maxPerDay`, `mixing`, demand kinds `fixed | derived | rate | share | fill`, parts (`parent`) and links (`after`, `inOrder`).
- `locks` / `actuals` pin hours of a work item to a date (no time of day). Shortfall and pace deviation already have costs in the objective.
- Import/export: only the app's own JSON. Dates are UTC calendar days with no time zones (`dates.ts`).

---

## Do: fits the model

### 1. Finish N days before (`finishEarly`)

- **Spec:** `finishEarly?: days`. The plan targets a deadline N days before the real one; the days between stay available for review and other work. Shown as the real deadline marker plus a lighter "planned finish" marker.
- **Plan:** compile moves `to` back by N days (inherited by parts like `deadline`). Text key `finish early: 2d`; a field in the details panel. Tests: the plan is done by the earlier date, and the real deadline still shows.
- **Why first:** small, independent, immediately useful.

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
- **Watch:** this is where shed starts to look like a calendar. Don't add dragging events around, conflict detection or editing single occurrences of a repeat unless users ask for them.

### 5. Simple buffers on events

- **Spec:** `before?` / `after?` minutes with a label ("commute", "prep"). Buffers block time like the event and are drawn lighter. "Commute 1h before and after class days" is a buffer on the class events.
- **Plan:** extend the event schema; compile adds buffers to the subtracted time. Until the per-date grid exists, back-to-back events each subtract their own buffers (slight overcount, said in the UI).
- **Variants** (outdoor ride 2h + buffers vs indoor 1h15): **chosen by hand only**: a default variant, a date-range rule ("Dec–Feb: indoor"), and a per-day switch in the day detail. Never chosen by the solver, since that's a new kind of decision to price and explain.

### 6. Deadline at a time of day, rough version

- **Spec:** `deadlineTime?: "HH:MM"`. On the deadline day the item may only use time before then: an exam at 18:00 can get morning study, never evening.
- **Plan:** cap the item on that day at the share of the day's hours before that time in the week grid (or the profile's grid). Text key `deadline: 2027-01-12 18:00`.

---

## Redesign: habits as soft locks per day

**As asked** (a `pattern` demand kind with kept/moved/dropped on/off choices per occurrence, a drop order and moves) it breaks the model: work items are "this much by then", and per-occurrence decisions plus a new objective term would have to be priced against exam shortfall, which is hard to tune and to explain. A ride is also partly an event (time, buffers), so there'd be two ways to model the same thing.

- **Spec:** a habit is a work item whose time is a **pattern per weekday**: `Mon 3h, Thu 2h-2h30, Sat 5h-5h30, Sun off`. Compile turns it into a **soft lock** on each matching date: a target the solver may shorten (down to the range's min) or skip, at a cost. **Drop order** (`drop first: Fri`) is just a lower cost for that weekday. Results per week: which occurrences were kept, shortened or dropped, and why ("Fri ride dropped: exam week").
- **Plan:**
  1. Schema: `demand.kind = "pattern"` with `days: { [weekday]: { ideal, min?, max? } }` and `dropOrder?: weekday[]`.
  2. Model: reuse the lock/shortfall machinery: per date a target with a shortfall cost, weighted by the habit's priority and the drop rank, priced below exam shortfall by default.
  3. Text format: `time: pattern Mon 3h, Thu 2h-2h30, Sat 5h-5h30` and `drop first: Fri`.
  4. Weekly view: kept, shortened and dropped markers per occurrence.
- **Left out at first:** move rules (Sat → Sun). They're the hardest part to add (choices across days) and the least needed; revisit if dropping alone proves too blunt. A habit with a fixed time and buffers is an event (4, 5) instead.

---

## Later: needs real clock times

- **Per-date clock-time grid:** a 48-cell grid per date in compile (profile grid, minus events and buffers, then exceptions). Daily capacity becomes the free cells; nothing changes for the solver. This is the foundation for everything below.
- **L2 placement in real times:** sessions placed in the free cells around events (delivers the "clock-time day windows" open item, §10).
- **Merging buffers** of back-to-back events.
- **Exact deadline time:** the free cells before the time, and `deadlineEvent: eventId` so the date and time follow an exam event.
- **ICS import:** `VEVENT` → events, including weekly `RRULE` recurrences, `TZID` and all-day events (all-day → date-only, never 24h busy). Use a library (`ical.js`) rather than parsing `RRULE` by hand. Preview before import, one new version (undo-able), re-import matched by `source: { kind, id }`.
- **Notion CSV import:** database rows → work items; project relations become parents; date → deadline (range → start..deadline); `Done` → logged or skipped. **Duration is never inferred from the date**: a mapping step picks the estimate column (or a default per project), and items without one are flagged "needs an estimate". The mapping is remembered per source.
- **ICS export:** sessions as events, once L2 has clock times.

## Skip or defer

- **Time zones.** They break "a date is a UTC calendar day", travel days have odd lengths, and daylight saving and events stored in other zones are where bugs hide. The solver gains nothing from them: for one trip a year, "the flight blocks 14h on the 20th" is enough. Revisit only if display in local time turns out to matter.
- **Solver-chosen routine variants.** Hand-picked only (see 5).
- **Notion API.** Needs a token and a server route, which clashes with "everything stays in the browser". The CSV covers the need.

## Order

1. Finish N days before.
2. Reserve days.
3. Week profiles.
4. Events (hours taken off a date), then simple buffers and hand-picked variants.
5. Rough deadline time.
6. Habits as soft locks.
7. Later: per-date grid → L2 clock times → exact deadline time and buffer merging → ICS import → Notion CSV → ICS export.
