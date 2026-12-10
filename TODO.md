# TODO

Only work that isn't done yet. What was built, and why, is in DESIGN.md and the git history (this file held the full record of rounds 1–5 until 5 Dec 2026; see the commit before "TODO: only open work").

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Work plan (agreed 10 Dec 2026)

The order, and why: each phase makes the next cheaper or safer. Sections below hold the detail.
1. ~~**Daily-use fixes**~~ (done 10 Dec 2026): the palette and Move to… anchored near the top; going to a repeating event opens it in Schedule → Routine; reminders open their panel on click in Today and Peek; Peek as an ordered timeline with a day bar; Esc in the palette's actions goes back to the search you had.
2. ~~**Tests and CI**~~ (done 10 Dec 2026): component tests, Playwright E2E, `perf:check` and E2E in CI; what's left is below.
3. ~~**Keyboard first**~~ (first round done 10 Dec 2026): one selected task across views, commands on it with keys, F2 Rename, single letters, Ctrl+Shift+P; what's left is in "Keyboard first: what's left" below.
4. **Today's plan holds up** (replanned 10 Dec 2026, after the bug found that day; it costs time every day, so it goes first):
   1. The bug: keep the accepted day's blocks only if that isn't worse (lay it out both ways, keep the one with less outside free time; ties keep the day). The test is Thu 10 Dec's case.
   2. Work past midnight shows as after midnight with its real length, or as "doesn't fit today", not "24:00–24:00".
   3. The setting "When can today's plan change" (default: when it's better and outside work time), and Today's prompt "Re-plan today to fit this?" with what moves.
   4. Tests left that touch this: the E2E for Today's time range → sidebar → Apply, and slot bar selection.
   Same layer as 5 (L2 and Today), so it's done first and 5 builds on it.
5. **"Work during it" at part capacity:** an event gives back a share or a length of its time (compile); a small popover on the button, and typed in quick add and the palette. Decisions are in the feature dump.
6. **Before the revamp, the small ones:**
   - keyboard first's leftovers (block actions on the current block, status and "deadline in a week" as commands);
   - the palette's (actions on events with Tab, commands with an argument);
   - the `WorkRow` re-render test;
   - the date panel's "Cancel this class" should say what the event is.
   They add commands and keys, so the revamp's key hints cover them.
7. **UI revamp:** its steps below. Tests catch what breaks; keyboard first means the key hints are designed in.
8. **How the pages fit together** (with the user: map the flows, decide the pages), then **the landing page** (needs the new look and installers built by CI on a tag; with it, the desktop build in CI and the import/export and big-plan E2E).

Later, as they come up: sync's plan switcher and devices list (emails wait for a sending domain); desktop icons and CSP (signing and updater only when shipping to others); planner features (reserve days, deadline at a time of day and ICS import first); quick capture's undo toast and "where it would land".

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

## Sync: what's left (built 5 Dec 2026; DESIGN §5.3)

Hosted at https://shed-snowy.vercel.app (Vercel + Neon), accounts with Better Auth, end-to-end encrypted sync in the web app and the desktop app, review mode. Left:
- **Emails** (Resend or similar; needs an account and a sending domain): verify the address, reset a forgotten password. Until then a forgotten password means a new account (plans stay on the devices).
- **The phone:** check installing the hosted web app (Add to Home Screen) and syncing on a real phone; Capacitor later for real notifications.
- **Plan switcher:** the app shows one plan; opening another from the account replaces it on that device (the old one stays stored, unreachable without Import). A list of this device's plans to switch between.
- **Devices list** in Sync settings (from the refs pieces: name, last seen) and removing one.
- **Big first uploads:** a 25 MB plan sends thousands of versions; check the time and the size on the server, and consider trimming old versions (history pruning) before or after.
- **Sign in with Google / GitHub** (Better Auth social providers) if people ask.
- **A custom domain** instead of `shed-snowy.vercel.app` (change `HOSTED` in `lib/sync-api.ts` and `BETTER_AUTH_URL`).
- **Vercel's Hobby plan** is non-commercial: Pro before charging anyone.
- **Pushes to GitHub `main` deploy production** (the project is connected to the repo).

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

## Next: rethink how the pages fit together (user feedback, 5 Dec 2026)

Each view is useful on its own, but moving between them is confusing for someone new, and it doesn't follow the flow of using shed.
- **Today works:** one purpose (the day), Focus for a simpler version, and it ties into what's shared across the app: the search bar (task browser) and the task side panel.
- **Planning is split three ways:** the Week tab (routines, classes, free time), Schedule (dates: holidays, one-off changes) and the Plan sidebar's task list (Projects). Three places to "plan things", each with its own way of working.
- **The Plan sidebar is the odd one:** when you use the task list you use it fully, and don't look at the resulting plan next to it, so the side-by-side layout doesn't help.
- **To do:** map the user's flows (set up the term, add and adjust tasks, plan the week, run the day, review), then decide which pages they need and in what order; likely one place to plan (tasks and calendar together, with the result visible as you change things) next to Today and Review. Do it together with, or right after, the UI revamp (which keeps the layout for now).

## Command palette: what's left (built 9 Dec 2026)

The task browser is also the command palette (palette-rows.tsx, commands.ts, core/palette.ts): commands, projects and events mixed in with tasks, `>` for commands and schedule lines, `/` for everything but commands, Tab for a task's or project's actions, jumps to the sidebar's sections.
- **Try it in the app:** the jump's scroll and flash in the folded sidebar and on the phone.
- **Commands with an argument:** "Change today's hours", "Go to project …", "Hours on Fri: 3h".
- **Shortcut hints** in the UI revamp read from the keymap.
- **Actions on events** (Tab on an event: cancel this one, move it, change its hours), as Schedule's class panel does.

## Next: user feature dump (10 Dec 2026)

- **"Work during it" at part capacity.** Working through class or lunch rarely gives the full hour. Let the user say how much: a share ("work during lunch at 50%": 1h of lunch gives 30m of work), a length ("work 30m during lunch"), or either one, whichever they type. It must stay small in the UI: e.g. the "Work during it" button takes an optional amount (a small popover with 25/50/75% and a duration field, or typed in the palette and quick add). Where it lands: the hours the event gives back in compile (an event's own capacity), so the solver just sees fewer hours; L2 places the work across the whole event.
  **Decided (user, 10 Dec 2026):** the amount defaults to a percentage; the last choice per event is remembered as a quick path, not as the default ("press for 50% during Lunch", the last one used, next to the usual choices); the event then reads e.g. "Lunch · working 30m" in Today and the calendar.
- **Keyboard first: what's left** (first round built 10 Dec 2026: selection.ts holds one selected task, set by Plan → Projects, any task panel and the palette's row; commands on it in commands.ts, `task-*`, each with keys in Keyboard shortcuts: Rename F2, open O, done D, Big 3 B, essential E, show in Projects F, open its project P, delete (Delete; a task with parts asks first), the moves; single letters fire only outside text boxes, F-keys also inside; Ctrl+Shift+P opens into commands). Left:
  - Block actions on the current block (part done, skip, fix time) as commands.
  - Status (planned, inbox, backlog, dropped) and "deadline in a week" as commands, as the palette's Tab menu has them.
- **Keep the accepted day only if it isn't worse (bug, found 10 Dec 2026).** When a day is laid out again (L2, `layoutDay` in core/layout.ts), the accepted plan's blocks go first as soft pins: a task whose hours that day didn't change keeps its clock time (`dayPins` in core/schedule.ts), so a re-plan doesn't reshuffle the day. But those blocks are kept even when keeping them makes the day worse, and nothing checks whether they are what pushes other work outside free time.
  - **What happened:** Thu 10 Dec, free time 15:00–15:30 and 19:00–23:00 ("Shorter ride (2h)"), with Dinner 20:00–20:45. The accepted plan had a 45m task at 19:00, a 30m task at 20:45 and SD · Exams prep 1h at 21:30. The first two weren't in the day any more; SD's hours were the same (2h15), so its 21:30 block was kept. Alone in the middle of 20:45–23:00, it left holes of 60m (19:00–20:00), 45m (20:45–21:30) and 30m (22:30–23:00). What was left, RC · Evaluacion Practicas prep 1h15 and SD 1h15 (both with their own 1h minimum session, so neither could be split), fit no hole and went after 23:00 as "outside free time": 2h30 outside with 2h15 of the evening empty. Laid out without the kept block: SD 19:00–20:00, RC 20:45–22:00, SD 22:00–23:00, 15m over (the 15:15–15:30 sliver counts as free time but nothing fits in it).
  - **Fix:** when the layout with the accepted blocks kept puts anything outside free time (or leaves more of it unused), lay the day out again with them free to move, and keep whichever puts less outside. Ties keep the accepted blocks, so a day that already fits never moves. Test with this day's case. Same thing for Today's "Accept changes": it shouldn't offer a layout worse than the one it replaces.
  - **Also seen:** work pushed past midnight shows in Today (and `shed_today`) as "24:00–24:00": the row is clipped at the end of the day. Show it as after midnight with its real length, or as "doesn't fit today".
- **When may shed change the current day? (user wish, 10 Dec 2026)** Re-planning today is a choice people make differently, so make it a setting instead of one fixed rule:
  - **"When can today's plan change"**, with choices such as: never on its own (only Re-plan from now / Accept changes); when the result is better than the current plan (the fix above); when the change happens outside work time; always.
  - **Default:** on both "when it's better" and "outside work time". Example: the user changed things around midnight; nothing of the day had started, so they don't mind if the whole day is reshuffled to fit better. Others may want their day to stay as they last saw it, hence the setting. "Outside work time" means the change is made before the day's first block / free window (or after the last one of yesterday), so nothing they may be looking at moves under them.
  - **Ask after a change:** besides Today's "Accept changes" button, after a change that would lay the day out differently, offer a whole re-plan of the day (a small prompt in Today: "Re-plan today to fit this? [Re-plan] [Keep my day]"), with the difference shown (what moves, how much less is outside free time). The setting decides whether it asks, does it on its own, or stays quiet.
  - Where it lands: L2 (which blocks are soft pins, and when they are dropped) and Today's UI; the solver doesn't change.

## Tests for the app: what's left (built 10 Dec 2026)

Built: vitest has two projects, `core` (src/**/*.test.ts on Node) and `ui` (src/**/*.test.tsx in jsdom with Testing Library; src/test/setup-dom.ts). Component tests cover useDraftText, the keymap, the task tree, the palette's keys and the task panel. Playwright E2E (`npm run e2e`, after `npm run build`; e2e/, playwright.config.ts) runs the built app with the date pinned: saving across a reload, undo/redo, the palette (search box stays put, `>` commands, tree mode, adding a task), phone width. Locally it uses the installed Chrome; CI installs Playwright's Chromium. CI runs lint, typecheck, both test projects, `perf:check`, the build and the E2E, and uploads the report on failure.
Left:
- **Component tests:** `WorkRow` re-renders when its task changes and not when a sibling does; slot bar selection (grow, shrink, clear).
- **E2E:** Today's time range → sidebar → Apply; import/export of a `.shed.json`; the bottom sheets at phone width; a fixture copy of a real plan (big) next to the example.
- **Later:** the desktop build in CI on a tag (Tauri's WebDriver tests, and the installers the landing page links); sync against a local Postgres (PGlite or a service container); the app profiler's keystroke and save timings as an E2E check with wide budgets.

## Done: "Peek today" in the desktop app (5 Dec 2026)

Ctrl+Alt+T or a left click on the tray icon toggles a small read-only window (`/peek`): the block on now or next (time left, what's left of the task), the rest of today (blocks and events; more than 3 hours away behind "Show more"), reminders due, done of planned. A click on a block opens Today with it lit for 3 s (Focus off); a click on a task's name opens its panel. Opens by the tray (default) or in the middle (Desktop settings). Later: check-in from Peek, if it turns out to be wanted.

## Desktop app: what's left

Built: static export, Tauri shell, plans as files with a watcher, the local MCP server, tray, capture window, notifications and their settings, start at login, native menus, `.shed` files, guarded saves that merge outside edits, the NSIS installer, dev builds apart from the stable one (`com.erb.shed.dev`).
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
- **Spec:** named alternative typical weeks (`profiles`: "class weeks", "holidays", "Brazil mornings"). A **profile range** applies one over dates; ranges nest and the innermost wins. A trip is a named range with a place: it carries its typical week, its place and its zone together.
- **`where:` on work** (inherited like priority): `home Madrid`, `uni`, `Madrid`, or `anywhere` (default). A day is in a task's window only if the day's place matches. ("Clean the bike" never lands in Rio.) Tasks already have `at:` for a set time's place; this is the filter for planned ones.
- **Plan:** `profiles: [{ id, name, weekday, weekGrid? }]`, `ranges: [{ id, name, profile, from, to, place? }]`; compile takes the innermost range's profile per date, then applies dated changes as today; `where` filters window days, with a warning when it leaves a task no days. A profiles list in Schedule and range bands across the timeline.

### Window tags and needs (offline, quiet, …)
- **Spec:** windows carry tags (a plane window is `offline`); tasks carry needs (`needs: internet`). A task only gets time from windows that meet its needs.
- **Model:** per day the hours split into pools by tag; per need, `Σ x[b,d] for b needing it ≤ hours of d's windows that meet it`. Skipped when a day has a single pool (the usual case). L2 puts sessions in windows that meet their needs.
- **Watch:** keep tags few and user-defined. Not a rules engine.

### Deadline at a time of day
- **Rough:** `deadline: 2027-01-12 18:00`: on the deadline day the task only uses free time before 18:00 (an exam at 18:00 gets morning study, never evening).
- **Exact:** `deadlineEvent: eventId`, so the date and time follow an exam event when it moves.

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

## Follow-ups on built features

- **Places and travel:** going home between classes when the gap is long; tasks with a place, or done on the way; another start-of-day place; commutes in the calendar export; choosing the commute rule; commutes for tasks planned at a place without a set time.
- **Set times:** a set time on a repeating task's occurrence still uses its own pin.
- **Pick a time:** re-picking from the card after it's fixed (today: drag it in the calendar); a "how long" per pick.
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
