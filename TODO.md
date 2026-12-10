# TODO

Only work that isn't done yet. What was built, and why, is in DESIGN.md and the git history (this file held the full record of rounds 1–5 until 5 Dec 2026; see the commit before "TODO: only open work").

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Work plan (agreed 10 Dec 2026)

The order, and why: each phase makes the next cheaper or safer. Sections below hold the detail.
1. **Daily-use fixes** (from the feature dump): the palette's search box stays put; going to an event opens Schedule → Routine; reminders open their panel on click in Today; Peek as a small timeline (now first, then in order; reminders clickable); Esc in the palette's actions list goes back.
2. **Tests and CI:** component tests, Playwright E2E, `perf:check` and an e2e job in CI. Before the revamp, because the revamp touches every view.
3. **Keyboard first:** one "selected task" across views; commands on it with keys (Rename on F2, done, part done, skip, pin, essential, delete, move, open its project); Ctrl+Shift+P; actions on events; commands with an argument.
4. **"Work during it" at part capacity:** an event gives back a share or a length of its time (compile); a small popover on the button, and typed in quick add and the palette.
5. **UI revamp:** its steps below. Tests catch what breaks; keyboard first means the key hints are designed in.
6. **How the pages fit together** (with the user: map the flows, decide the pages), then **the landing page** (needs the new look and installers built by CI on a tag).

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
- **Try it in the app:** Esc in the actions list should go back, not close the browser (the dialog may see the key first); the jump's scroll and flash in the folded sidebar and on the phone.
- **Commands with an argument:** "Change today's hours", "Go to project …", "Hours on Fri: 3h".
- **Ctrl+Shift+P** to open straight into commands; shortcut hints in the UI revamp read from `COMMANDS`.
- **Actions on events** (Tab on an event: cancel this one, move it, change its hours), as Schedule's class panel does.

## Next: user feature dump (10 Dec 2026)

- **"Work during it" at part capacity.** Working through class or lunch rarely gives the full hour. Let the user say how much: a share ("work during lunch at 50%": 1h of lunch gives 30m of work), a length ("work 30m during lunch"), or either one, whichever they type. It must stay small in the UI: e.g. the "Work during it" button takes an optional amount (a small popover with 25/50/75% and a duration field, or typed in the palette and quick add). Where it lands: the hours the event gives back in compile (an event's own capacity), so the solver just sees fewer hours; L2 places the work across the whole event.
- **Going to an event from the palette and search** should open its definition in Schedule → Routine (the class, meal or exercise), not Schedule → Dates. Dates stays for a single date's change.
- **Palette: the search box stays put.** Today the dialog grows with its results and stays centered, so the input moves up and down as the results are filtered. Pin it: a fixed height (centered), or anchored near the top. Pick one and use it for the tree mode and Move to… as well.
- **Peek (desktop quick view) shows the whole picture.** With Shower on now (20:00–20:15) and "Finish (test w/ iPad)" next, Peek leads with the task in a big card, so a quick look says "just do Finish" and the shower before it is easy to miss. Show it as a small timeline instead: what's on now (event or task) first, then what comes next, in order, as on Today's day bar.
- **Reminders open on click** in Peek and in Today: the reminder's panel on the side, as a task's does.
- **Keyboard first: an action for everything on the selected task.** Where a task is selected (the palette's list and tree, the task panel, Plan → Projects): Rename on a key (F2 by default) as a first step, then every other action on a task (done, part done, skip, pin, essential, delete, move, open its project) as a command with keys, set in Keyboard shortcuts. The model is the RAD Debugger's config, where every action can take a key binding. The keymap already gives every palette command a key (keymap.ts, `cmd:*`); what's missing is commands that act on "the selected task" and a single notion of which task is selected across views.

## Next: tests for the app itself, and CI for them (user wish, 9 Dec 2026)

Today only `src/core` is tested (vitest, Node, ~476 tests). No test renders a component or drives the app, so UI regressions (a memoised row that stops updating, a field that loses what was typed, Esc closing the wrong thing) are found by hand. Three sessions testing the same build by hand on 9 Dec showed the cost.
- **Component tests (React):** vitest with `jsdom` (or happy-dom) + Testing Library, as a second project in `vitest.config.mts` for `src/components/**/*.test.tsx`, so core tests stay on Node and fast. Start with what broke or nearly broke:
  - `useDraftText`: commits after the pause, on blur and on unmount, never an empty name, and shows undo at once;
  - `WorkRow`: re-renders when its task changes and not when a sibling does;
  - task browser and palette keys: Tab into actions; Esc, Shift+Tab and Backspace go back;
  - slot bar selection: grow, shrink, clear;
  - task editor: "Done once it's over" checkbox.
  The engine is mocked (a stub `createEngine`), so these don't need HiGHS or a worker.
- **End-to-end tests:** Playwright against `next build && next start`, Chromium first. A seeded plan:
  - the example plan and a fixture copy of a real one, put into IndexedDB before load, as `scripts/profile-app.mjs` does;
  - the date pinned (`page.clock`), so "today" flows (Get ahead, Overdue, done once it's over) don't depend on the day.
  Flows:
  - type a task name, wait, reload: it's saved (v3 storage);
  - undo/redo;
  - Ctrl+K commands and `>` schedule lines;
  - Today's time range → sidebar → Apply;
  - import/export of a `.shed.json`;
  - phone width for the bottom sheets.
  Later: the desktop build (Tauri's WebDriver) and sync against a local Postgres (PGlite or a service container).
- **Performance in tests:** `npm run perf:check` (scripts/perf-budget.ts) as a CI step. Its budgets are ~3× today's, so a CI runner passes and a quadratic loop doesn't. Later: the app profiler's keystroke and save timings, as an E2E check with wide budgets.
- **CI:** `.github/workflows/ci.yml` already runs lint, typecheck, unit tests and build. Add:
  - the component tests (same job);
  - `perf:check`;
  - an `e2e` job after the build: Playwright with its browsers cached, the built app started, traces and screenshots uploaded on failure;
  - later, the desktop build on a tag (also needed for the landing page's installers).
  Keep PR runs under ~10 min; E2E on every PR to main, desktop only on tags.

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
