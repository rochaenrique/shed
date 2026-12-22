# TODO

Only open work. What was built, and why, is in DESIGN.md and the git history. The records of finished rounds, measurements included, were here until 22 Dec 2026: `git show 074aed0:TODO.md`.

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Where things stand (22 Dec 2026)

### Built, waiting for the user's test
Tick what works; what doesn't goes to "Small and clear".

- [ ] **Task states and Skip.** Skip the block on now: something else takes its place, Today says when it comes back, with Undo. Skip a block you had fixed. A task past its deadline shows the same in Catch up, the status bar and the search "overdue". Today's line about the inbox.
- [ ] **The small fixes of 22 Dec:** Undo beside "Added …" in Ctrl+K; Partly… on a block that is over takes more minutes than planned and then counts it as done; "due next friday" and "in 2 days"; "exam in 2028"; deleting a colour rule keeps the keys there; cancelling a flight from its second day names the day it leaves.
- [ ] **The 20 Dec bugs:** no slow-plan notice; no stray box on the routine calendar; renaming an event doesn't re-plan; the graph stays put; layouts switch at once. Left: a chain whose parts share one open window still shows a plainer notice, since turning it into dates would change the plan.
- [ ] **Plan and the tree:** the tree stays as you left it; the full path of a task; Show done (off by default); the graph follows the selection; which events the routine calendar shows; marker events.
- [ ] **Dates from other things and time maths** (DESIGN §3.8): "the day before Exam", `30m * 5`, `20 30` for 20:30.
- [ ] **Pages** (DESIGN §8.1): events, markers, routines and the plan text as views of their own; Review from the status bar; Find in this view; Weekly routine apart from the Calendar.
- [ ] **Keyboard-first views** (DESIGN §8.2): the selected task as the reference in Plan and Today; one detail view per kind; Ctrl+1–4 for tabs; F2 renames; one button per row in Tasks.
- [ ] **Week and colours:** the Week's new look; back-to-back blocks as one; task colours from their project; a few minutes' grace around now.
- [ ] **Events across days** (a night flight). A desktop build from before 22 Dec drops versions that have one: update every device first.

### Next, in this order (proposed; the first three wait for the answers below)
1. An exam and its work, with the honest free time (questions 1 and 2).
2. A block and its task as two groups in Selection (question 3).
3. A deadline at a time of day (question 4).
4. Review as insight (question 5), then capacity by planning stage.
5. Archiving finished work (question 6).
6. Pomodoro.
7. The app layer apart from the UI, then the native UI experiments.
8. A first installer on GitHub, then the landing page.

---

## Questions for the user

Each has a recommended answer, so "1. yes, 2. b" is enough. Checked in the code on 22 Dec 2026.

1. **How does study get its deadline from the exam without a second step?** Today a deadline can follow an exam, but you pick it by hand on each task. **Recommended:** (a) type it, "Flashcards 3h before Exam", plus one press "Due before Exam · Jan 14" when the task's project has one. It is due the day before; categories exam, test and final, and markers of those kinds, offer it. Other ways: (b) start from the exam, "Add work for this"; (c) a project setting that dates its tasks by itself. Detail: "An exam and the work for it".
2. **What should "free" in the status bar mean?** Today it adds all unused hours to the plan's end, the ones after your exam too. **Recommended:** (a) name the tightest date first, "3h free before Jan 14", when there is less than 5h before it or under 10% of the time until then; else as today. Later, (b) a table per deadline in Review.
3. **How do you see whether you are changing a block or its task?** Today Selection mixes both in one group of buttons, and "Current block: …" ignores the block you picked for Done, Partly and Skip. **Recommended:** (a) two labelled groups, "This block" and "The task"; "Current block" means the one you picked, else the one on now; `$ block 1h30` for the block's length. Other way: (b) a palette prefix for blocks too.
4. **When a task is due on the day of an 18:00 exam, does it stop at 18:00?** Today a deadline is a whole day. **Recommended:** (a) yes: following an event uses its start, and "due Fri 18:00" can be typed. Other ways: (b) typed times only; (c) don't build it, the day before is enough.
5. **Which Review questions first?** **Recommended:** (a) where my time goes, how much of the plan was kept, room before deadlines, and the short summary. Other ways: (b) all eight; (c) only the summary.
6. **When does finished work leave the plan?** Today it stays in search and in planning for good. **Recommended:** (a) finished work archives by itself after 30 days, kept for Review, with a list to restore from; nothing unfinished moves. The "going stale" list can follow.
7. **Should shed ask you to look through the backlog now and then?** **Recommended:** a line in Review, "12 in the backlog, last looked at 5 weeks ago", not a notification.
8. **Three choices made while building the task states, to confirm.** A task in the backlog isn't overdue, even past its deadline. A task with all its estimated hours logged isn't overdue, though not marked done (Today asks "Finished, or how much is left?"). The words: a block is Done / Partly / Skip, a task is Finish the task, a day's result is Did it / Didn't do it, a shared event is Leave out here. **Recommended:** keep all three.
9. **Where a new task lands: say it before or after adding?** **Recommended:** just after, beside the Undo: "Added Outline · today 14:15–15:15", and a warning when it doesn't fit before its deadline. Before adding would need a solve while you type.
10. **"Exams after the trip" used the marker "Return home", not the trip's dates.** **Recommended:** "the trip" means the away period; "I return" means the marker, when there is one.
11. **Reminders counted from when you ticked them?** Today ticking late doesn't move the next one. **Recommended:** a choice on each reminder, "every 10 days, from when it's done"; a bill stays on its date.
12. **Moving a task with its own place or time into a project at another place: ask first?** **Recommended:** no; say it in a note with Undo.
13. **Alt+Up/Down on a loose task can look like it does nothing,** since projects sit between loose tasks in the order. **Recommended:** step over the projects, so each press is a move you see.
14. **A day with its own schedule** (the holiday that wasn't good enough). Routines on a date range and the day panel came after this was asked. **Recommended:** try them on one real holiday; if it still hurts, "copy this day's routine and change it" from the day panel.
15. **The phone: its own UI, or the panels adapted?** **Recommended:** keep the separate one, porting what matters, until the app layer is apart from the UI.
16. **A first installer on GitHub?** Nothing is released yet. **Recommended:** one by hand, built on this machine with shed's own solver and marked "unsigned, preview". It needs your go-ahead.
17. **May the MCP server change the plan without asking?** Today it does, and Undo takes it back. **Recommended:** keep that, plus a read-only switch, off by default.
18. **What "next friday" means, to confirm.** Built as the Friday of next week, even when this week's is still to come ("fri" alone is the coming one). "Due next week" is that week's Sunday, also on the deadline field's "Next week" button (it was Monday). **Recommended:** keep both.

---

## Small and clear

- **Browse… and names in the date fields of markers, events and one-off changes** (`events-section.tsx`, plain `DateField`s without `refs`). A pick or "day before Exam" fills in the date, and the field says it won't follow. Done when: a component test picks one on an event's date.
- **A room change for one day.** A place change applies to every such weekday from a date on. An optional `place` on an event change, "this day only / from now on" as for times, read for commutes and kept in the text. The phone version must keep the field.
- **Quick capture:** × on values read from the text (rewrite the text to match); add several in a row without leaving add mode; a list of recent tasks to press; "this evening", "for 3 days", "about 1h-2h", "after class"; bigger buttons on the phone.
- **Pick a time:** a "how long" for each pick (Time… can set it afterwards).
- **E2E:** export a plan and import it again; the bottom sheets at 390 px.
- **Tour:** a step for the list views (events, markers, routines).
- **Tasks** cuts names at its default width.
- **Weekly routine:** after dragging a new time, the keys stay on the grid.
- **Schedule lines** (`>no class next friday`) have their own date reader, which doesn't know "next friday" or "in 3 days". Spanish weekdays in quick add ("para el viernes") aren't read either.
- **To look into:** dragging a flight to another day did nothing, once.

---

## An exam and the work for it (user, 22 Dec 2026; questions 1 and 2)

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

**Fits with:** a deadline at a time of day; Review's room before deadlines is the same number, so work it out once in core.

**First cut:** ideas 1 and 3, then room before a date in the status bar. The graph after that.

## A block and its task are different things (user, 22 Dec 2026; question 3)

**The ask:** make it clear whether you are acting on a block (this hour, today) or on the task (all of it). It came up with `$ 1h30`: the task's length, or the block's?

**Today:**
- `$` is the current task, and its fields (length, deadline, priority) are the task's; "Current block: …" commands act on the block on now, whatever is selected.
- Selecting a block selects its task. Selection then lists both kinds together: Done, Partly…, Skip and Time… are the block's; Finish the task and Delete the task are the task's.

## A deadline at a time of day (user, 10 and 16 Dec 2026; question 4)

A deadline can follow an event, marker or task already, by date (DESIGN §3.8). What is missing is the time.
- **Typed:** `deadline: 2027-01-12 18:00`: on the deadline day the task only uses free time before 18:00 (an exam at 18:00 gets morning study, never evening).
- **Following an event:** its start is the time, and it moves with the event. On a repeating event, one occurrence or the next one from today; a cancelled one moves it to the next, with a warning. "Essay 3h before Lab", "due next Lab" in quick add and the palette; the explanation says "due before Lab, Tue 14:00".
- **Touches:** the day's free time in compile, the day layout, the text format. The solver still sees hours per day.

## Review as insight, not only lists (user wish, 14 Dec 2026; question 5)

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

**Capacity by planning stage** (user, 16 Dec 2026), after the first four: the hours available at successive planning stages: routine capacity; after events and one-off restrictions; after fixed tasks/blocks; then after deadline constraints and the full plan. Show bottleneck days or deadlines alongside later free capacity, so an overdue/shortfall total does not hide hours available after the bottleneck. First verify which intermediate totals the compiler already exposes and what can be computed without changing solver decisions.

## Archiving old work (user, 18 Dec 2026; question 6)

With a rolling horizon the plan never ends, so done work piles up forever.
- **Archive:** done (or dropped) work that finished long ago leaves the plan: hidden from every view, search and the palette, out of compile. Kept for Review, stats and the log (and restorable), or cleared for good. A whole project can be archived too.
- **"Going stale" list:** a task untouched for 15 days (no edit, no logged time, not done) goes to a reminder list: "Archive", "Keep" (resets the clock), or "Done". The 15 days a setting. Done work could archive by itself after N days.
- **Watch:** archived tasks are still referenced by the log, accepted plans and `after` links; compile must treat an archived prerequisite as done. Sync and the version tree keep them (archive is a field, not a delete), unless cleared.

## Pomodoro (user wish, 14 Dec 2026)

A feature on top of the app first, with very little integration; ways to use it across the app come later.

- **"Use pomodoro for this":** from the current context (the time left in the block on now, or the next task's block), work out the best focus/rest split from now to the block's end. A 45m task might be 20 work · 5 rest · 20 work, or all of it in one go and finish early. Short blocks get no break.
- **A Pomodoro panel** (a view in the dock), easily set from where you are: Focus, Today's current block, a task's Selection, a palette command ("Pomodoro for this"), with the time left on the task or the time until the next one filled in.
- **The look:** a nice UI with good graphics: the focus and rest periods ticking, where you are in the cycle, what comes after.
- **Later ideas:** a "tire factor" (breaks get longer as the day goes on); logging the focus periods as the block's check-in; sounds or desktop notifications at each switch; breaks that line up with events.
- **To decide when building:** whether finished focus periods check the block in.

## Separate the app logic, the engine and the UI (user wish, 12 Dec 2026)

The file counts are from 12 Dec; count again when it starts.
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

## Native UI experiments (user wish, 12 Dec 2026)

A native desktop UI instead of the webview, to see whether it is faster, denser and closer to raddbg, File Pilot and Blick. Two passes are done in `shed-native`, its own repository (raddbg's layers, GPUI, Clay; the numbers are in its README). The next one waits for the app layer. Rules: outside the app, one view at a time with real plan data, and the cost of a second UI is part of the verdict. SDL isn't approved for download yet.
- **Left:** moving blocks; the Dates and Routine editors; text fields beyond the palette (IME, accessibility); a real protocol in place of the MCP functions.

---

## Planner features

### Reserve days
- **Spec:** weekdays (or dates) marked **reserve**: their hours count as available but cost something to use, so work only lands there when the rest of the week can't absorb it. Optional cap ("at most 2h"). Hatched on the timeline; the explanation says when reserve time was used and why.
- **Plan:** `capacity.reserve: { weekdays, dates?, maxHours? }`; a per-quantum cost on those days, above pace deviation and below shortfall; pace targets skip reserve days; a toggle per weekday in the week editor.
- **Watch:** say in the UI how it differs from `buffer` (buffer = less time every day, reserve = time used only when needed).

### Smaller model items
- **Event variants, chosen by hand** (outdoor ride 2h + buffers vs indoor 1h15): a default variant, a date-range rule ("Dec–Feb: indoor"), a per-day switch. Never chosen by the solver.
- **Arrive at / leave at** on a date (landing at 14:00): the day's free time starts or ends then, and events outside it are cancelled.
- **Events:** repeating across days (a night shift every week); a time zone of their own (a flight leaves at 19:30 Rio time and lands at 10:15 Madrid time; compile converts it, ICS writes `TZID`).
- **ICS import:** `VEVENT` → events, with weekly `RRULE`s, `TZID` and all-day events (all-day → date-only, never 24h busy). Use `ical.js`. Preview, one new version, re-import matched by source id. Also feeds the timetable paste and holiday calendars (national, university) that cancel classes.
- **One-off kind change** on a single class (this Friday is theory): text-only today. With it, a replaced class as a "test" kind, and rules that say "flashcards until 2 days before the exam".
- **Places and travel:** going home between classes when the gap is long; tasks with a place, or done on the way; another start-of-day place; commutes in the calendar export; choosing the commute rule; commutes for tasks planned at a place without a set time.
- **Manual commute / place overrides (user, 17 Dec 2026):** keep automatic commutes before and after away events as the default, but let the user set an explicit place-change / commute override on a day (e.g. fixing "going to uni at HH:MM" or when returning home), so the commute happens at the chosen time and place-restricted tasks (such as uni-only work after class) are scheduled within the resulting stay at that place.
- **Set times:** a set time on a repeating task's occurrence still uses its own pin.
- **Routines that follow others:** follow a planned task (a ride planned as work), not only events.
- **Branches:** compare any two versions; merge several tasks at once; take a whole project.

### Long plans: what's left
- A summed far repeat with parts uses the template's settings, not each part's; summed far tasks have no pull toward the accepted plan.
- Instant plan: its last quarter hours, so fewer plans are swapped; a shorter wait after an edit.
- The accept log grows (about 2 MB a month at 62 days when measured on 11 Dec, before accepts were capped to six months): measure again before doing anything.
- A task due far out loses hours to near work: not seen so far; look at it only when a real case shows up.

---

## Sync, phone and desktop

Hosted at https://shed-snowy.vercel.app (Vercel + Neon). `main` is the desktop version and can be pushed; the phone version ships from `web`, where a push goes live (`vercel.json` on `main` keeps it so).

- **Emails** (Resend or similar; needs an account and a sending domain): verify the address, reset a forgotten password. Until then a forgotten password means a new account (plans stay on the devices).
- **Plan switcher:** the app shows one plan; opening another from the account replaces it on that device (the old one stays stored, unreachable without Import). A list of this device's plans to switch between.
- **Devices list** in Sync settings (from the refs pieces: name, last seen) and removing one.
- **Big first uploads:** a 25 MB plan sends thousands of versions; check the time and the size on the server, and consider trimming old versions (history pruning) before or after.
- **The phone version lacks** what was built on 22 Dec: plan text that always loads back, days that don't run past their hours, `$`, repeating tasks that stop, Skip's new meaning. Port what matters.
- **A phone UI from the panels** (user, 17 Dec 2026; question 15): the desktop UI with parameters, its panels as sheets from the bottom, so `web` could follow `main` again.
- **App icons** (Tauri's defaults today; needs a design) and a **content security policy** (`csp: null` today; needs a try in the real desktop app).
- **Shipping:** installers built by CI on a tag (the native solver needs the HiGHS libs there; without them the build is WASM only); Tauri's updater; signing.
- **Tests later:** the desktop app by WebDriver; sync against a local Postgres; the profiler's timings as a check with wide budgets.

## A landing page (user wish, 5 Dec 2026)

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

---

## Only the user can do

- Turn "Occurrences overlap" on for the two repeating groups in your plan.
- On a real phone: install the web app, sync, use it offline; import the .ics again into Google Calendar (does it update, and keep the alarms?).
- On the desktop: the Peek and capture windows, native menus, notifications, plan files on disk, and the native solvers with far days by week, a rolling end and Instant plan. None of these can be tested in a browser.

---

## Parked: only when a real need shows up

Sorted out on 22 Dec 2026; each is one line on purpose.

- **A binary plan file** (SHB1): opening takes 17 ms; not before that or the 3 MB write is felt. The design is in the old file.
- **Our own simplex, presolve piece two, racing settings on several cores.** Far days by week took away the need.
- **Batch create with a tiny scripting language.** Plan text and repeats cover most of it.
- **Window tags and needs** (offline, quiet). `where:` and `at:` cover the usual cases, and it adds rows to the solver.
- **A day that gives way first** for weekly totals. `prefer` can say most of it.
- **Per-routine modifiers, series, places and checklist.** They stay plan-wide.
- **Log entries matched by path on import.** Plans travel with their ids.
- **Google / GitHub sign-in, a custom domain, Vercel Pro.** Only if others use it.
- **macOS and Linux.** No machine to test on.
- **Vim's `ciw`, `%`, macros and `:`;** Emacs' Ctrl+X Ctrl+X works in the desktop app only.

**Dropped:** the solver on the GPU (tried 17 Dec: no gain, `planning/native/gpu/README.md`); a sans font for the window's chrome (against the 5 Dec decision: monospace everywhere).

## Skip or defer

- **Time zones in the engine.** They break "a date is a calendar day", travel days have odd lengths, and daylight saving is where bugs hide. Only events carry a zone (above).
- **Solver-chosen routine variants.** Hand-picked only.
- **Notion API** and **Google Calendar API sync.** Tokens, a server, batch limits. The CSV import and the .ics export cover them.
- **Two-way calendar sync, multi-user or sharing, a rules engine for tags.**
