# TODO

Only work that isn't done yet. What was built, and why, is in DESIGN.md and the git history (this file held the full record of rounds 1–5 until 5 Dec 2026; see the commit before "TODO: only open work").

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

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

## Next: hosting and sync (decision pending)

Today a plan lives on one device (IndexedDB in a browser, a file in the desktop app), and phone ↔ laptop means exporting and importing a file. The goal: work locally and offline on any device, with changes reaching the others without moving files by hand.

**What makes this easy:** the plan is already made of pieces that merge without a server deciding anything. Versions are immutable nodes with ids, and log entries are append-only with ids. Syncing is "send the pieces the other side lacks, fetch the ones I lack". The only conflict is two devices moving the plan's current version, and the handoff rule already handles it (newer wins, the other becomes a branch).

**1. Hosting (needed by every option):** a static deploy of the web app over HTTPS (Vercel, Netlify or Cloudflare Pages); the static export (`npm run build:desktop`'s `out/`) already works. This is what makes the phone install and offline cache work.

**2. Sync, options:**

| Option | How it works | Pros | Cons | Who does this |
|---|---|---|---|---|
| A. Minimal sync server (recommended) | A small endpoint stores the plan's pieces by id: push new ones, pull since a cursor. No merge logic on the server. Optional end-to-end encryption, so the server only sees ciphertext. | ~100–200 lines (a Cloudflare Worker + D1/R2, or Node + SQLite on a small VPS, or self-hosted). Works in the browser and in native apps. Offline-first stays: every device keeps a full copy. | One thing to run and secure; a login or token per user. | Actual Budget, Obsidian Sync, Things Cloud, Standard Notes |
| B. The user's own cloud folder | The plan file in iCloud Drive / Dropbox / Google Drive / Syncthing; each app reads and merges it. | No server of ours. The desktop app already watches its folder and merges outside edits. | Browsers on phones can't watch a folder; works well only for native apps. Sync timing is up to the cloud client. | Obsidian, Logseq, KeePass |
| C. The user's Google Drive app folder | The app stores the plan in a hidden Drive folder via the Drive API, from web and native. | No server of ours; the user's own storage. | OAuth in the browser, Google's app verification, tied to Google. | Many small PWAs, password managers |
| D. A sync engine or backend service | PouchDB/CouchDB, Automerge or Yjs, Replicache/Zero, ElectricSQL, PowerSync, Firestore. | Battle-tested offline replication. | A big dependency for data that's already mergeable; vendor lock-in for hosted ones. | Many collaborative apps |

**3. Phone app, later:** Capacitor around the same web code for real local notifications on the phone (the desktop app has them; the phone's web app only notifies while open, and Google ignores .ics alarms).

**Recommendation:** host the web app, then option A with end-to-end encryption; the desktop app and the phone are two devices of the same sync. Decisions for the user first: who runs the server (managed or self-hosted), whether end-to-end encryption is wanted (a passphrase to remember), single-user token vs accounts.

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
