# Plan: List days

Written 24 Dec 2026, from the code at `a6270c6`. **Approved** by the user the same day. The decisions are the user's, from three rounds of questions that day. What was chosen while writing is under "Chosen here, and agreed".

**The goal:** use shed without a routine. You say about how many hours you'll work, and get an ordered list of tasks with how long to spend on each, and no clock times. **The rule:** a plan with no List day plans, looks and behaves as it does now, except that the log keeps real minutes.

**Who it's for:** someone on holiday who works "about 3 hours a day"; someone with a job of "8 hours, a bit more or less", who has priorities and dependencies but few lengths; someone with a routine who has one odd day (a cookout: "3 hours, whenever").

## Words

- **Timeline day:** a day as now, with clock times. **List day:** hours and an order. These two names are used everywhere (user, 24 Dec 2026).
- **Stretch:** the time from Start to Stop. It can hold several tasks.
- **Day's hours:** what a List day has for work. **Worked:** the time really spent that day, each minute counted once.

## What the user gets

### 1. The kind of day
- Each day is a List day or a Timeline day. The plan has a usual kind, a routine or a range of dates can have its own (a holiday is one switch), and any day can be switched at any moment. The closest one wins: the day, the range's routine, the plan.
- **From where:** the day's title in Today, the days selected in the Calendar (one or several), the day's panel, a routine's settings, the palette.
- **The hours** offered are what the day would have had for work, after events and limits. Several days each keep their own unless a number is typed for all.
- **Today, already begun:** the number is what's left from now. "3h" after 2h of work shows "2h done, 3h left".
- **Back to a Timeline day:** the rest of today is planned from now. What was logged stays, and so do the day's list hours, for switching again.
- **A new plan** can be started by answering only "how many hours a day?" Every routine view stays where it is.

### 2. The list
- Today shows, from the top: done and left; Start, "I have…", Add to today; the tasks with their time for today; what waits, and for what; the day's events, reminders and what was done.
- **Sort:** best next, priority, deadline. Dragging (Alt+Up / Alt+Down) changes that day's order only. A task can't go above one it waits for that is on the list too.
- **A tick** on a part of a task: that part is done, with "whole task finished" beside it. On the last part, or with one part, it finishes the task.
- **"Did…"** on a row: buttons (15m, 30m, the planned time), a slider and a box to type in. What you usually log on this task or project is offered first.
- **Any task can be worked on** if it isn't waiting, on the list or not.
- **Less than planned** goes to later days, with no complaint. **All done:** "Done for today", then the next tasks as extra.
- **Other days** (Calendar, One week, Plan): a List day is a list with its hours, no clock times.

### 3. "I have…"
Type or press a length (15m, 30m, 1h). One suggestion with its reason, and up to two others; Enter starts the timer on it.

Best next, in this order (each only breaks a tie of the ones before):
1. Work that must be done today for its deadline to be met.
2. What you dragged up today, in your order.
3. What can be finished in the time you have (without a time given: in what the day gives it).
4. Priority; must-do tasks first among equals.
5. The earlier deadline; then what more tasks wait for; then the plan's order.

A longer task is offered for the time you have if it can be split that short (its minimum session). You can still pick a longer one yourself. On a Timeline day, the length offered is the time until the next event.

### 4. The timer
- **Start** on a task, or on none ("Not sure yet"). **Switch** by pressing another task: the time goes there from then on. **Shift** adds a task to those on.
- **Several on:** *Share the time* (the default: divided equally, can be changed) or *Both get all of it* (each gets the whole time; the day counts it once).
- **Finishing** a task doesn't stop the clock: any others still on go on; with none left, the next on the list starts. One key changes it.
- **Ticking a task that isn't on** while the time is "Not sure yet" gives it the time since the last tick or switch. While another task has the time, it's only finished, and its time can be set at Stop.
- **Stop** shows where the time went, one bar per task, adding up to the stretch. Change it, add a task, leave some "not sure" (it counts for the day, for no task), and Enter logs it. Nothing is logged before that.
- **Forgotten:** after 2h without a press it asks "still working?"; on coming back, when you stopped.
- **One timer, two styles:** open-ended, or focus and rest (today's Pomodoro). Switching tasks works in both; rests never count.
- It is in Today, and a strip on the other views while it runs.
- **On Timeline days, to try out:** a switch, off by default. A stretch then checks in the block it overlaps, else logs time at the clock time it had, as Pomodoro does now.

### 5. Tasks without a length
- **No length:** planned as 1h, shown as "~1h, no length". It stays until ticked: when its time is used up, another hour is planned. What depends on such guesses is marked "≈".
- **"2 full work days":** the hours of two of your days (the average of the days with work before its deadline), and it follows them when they change.
- **"Keep it for 5 days":** on the list each of those days, then it ends by itself. It reserves no time; time can be logged on it.
- **From what's done:** "40% done" with 2h logged leaves 3h. "Same pace", "a bit slower" (+25%: 3h45) or "much slower" (+50%: 4h30); you see the result before it is set.
- Learned lengths are only ever suggested.

### 6. Behind, and too much
- **A deadline at risk** always shows: "Report is due Fri: needs 4h today, you have 3h", with *Make today 4h*, *Move the deadline*, *Leave it*.
- **Keep me to my hours** (a switch, off by default): "this week 18h of 24h, 6h behind", counted over the week's List days up to yesterday, plus what today has beyond its hours. It never adds hours to a day.
- **Adding a task to a full day** replaces what can best wait, and says what moved where. *Keep them today too* undoes the moving: the day stays 3h and says "1h over". Hours only change when you change them.

### 7. Events
- An event is shown with its time and **takes what of it is in the day's work hours**, as on a Timeline day (user, 31 Dec 2026; it took nothing before). Not from hours you typed, nor in a plan of only so many hours a day.
- **What it takes, said on the event:** its part in your work hours (usual), a set time (its own length or "30m", wherever it is in the day), or nothing. For the whole series, or one day.
- **A task at a set time** stays in the list with its time and counts towards the hours.

## Where it goes in the code

### What is stored
Checked by running it: a build from before this **refuses the whole plan** over a new kind of length, and the whole plan file over a new kind of log entry. It **ignores** new fields. So everything here is an optional field, and `SCHEMA_VERSION` stays 3.

| What | Where |
|---|---|
| The plan's usual kind | `dayKind?: "list" \| "timeline"` (unset: timeline) |
| A routine's | `Routine.dayKind?` |
| Days switched by hand | `dayKinds?: { id, from, to, kind, hours?, over? }[]`, the last one covering a day wins. `hours`: the day's total; `over`: hours kept beyond it |
| A day's own order | `dayOrders?: { date, ids }[]`; no plan is made again for it, as for a rename |
| No length | `Work.noLength?: true` beside `demand: 1h`: an older build reads 1h |
| Full work days | `Work.workDays?: number` beside the `demand` it last gave |
| Keep it for N days | a reminder with a start and a deadline, and `reminder.ends?: true`; an older build shows a reminder that stays |
| What an event takes | `Event.takes?: "all" \| minutes`, `Event.takesNothing?: true`; on `EventChange`, `takes` with `"none"` too |
| Keep me to my hours | `keepHours?: true` |
| A stretch's check-ins | ordinary `checkin` entries, `block: "s:<stretch>"`, `from?: "HH:MM"` for when it began, and `also?: hours`: the part that another task on at the same time already counts |
| Time with no task | a `checkin` on the reserved id `?unsure`; names, reviews and the plan know it |

Added tasks are pins without a time (`locks`), which exist and already push other work to later days.

**Older builds drop the fields they don't know when they change a plan.** Every desktop app is to be updated before the first List day. The phone version is such a build: until the fields are ported to `web`, an edit there turns List days back. That port is small, but a push to `web` goes live, so it is parked (user, 24 Dec 2026).

### Planning
- **The solver doesn't change:** a List day is a number of hours, as every day is to it. No new kind of decision, no binary per occurrence.
- **Compile:** a List day's capacity is its hours, less what events take, then reminders' minutes and the buffer. Since 31 Dec 2026 the painted week, the work window and commutes count there, unless the hours were typed.
- **Today:** left = the day's hours − worked, whatever the time. Now it is cut by the clock: "3h", planned again at 18:00, gives 0h. The capacity handed on is what's left plus every task's logged hours, so time counted for two tasks, time over and time "not sure" all come out right.
- **No length:** the amount is what was logged plus another hour until it is ticked. Now a task past its estimate gets no more time.
- **Order in a day** (`core/list-day.ts`, pure): the day's sessions in an order, no clock. "I have…" uses the same function.
- **No false times.** About 28 files read a day's `sessions` or `windows`, which are clock times. The schedule marks its List days, their sessions have no start in the types, and each reader is made to choose. This is the largest risk of the work, so it is a step of its own.
- `when: morning`, "skip until", time ranges and "before 14:00" need the clock: on a List day `when` and time ranges do nothing, Skip puts the task at the end of the list, and a deadline with a time goes on top until then and is overdue after.

### The rest
- The timer is `core/timer.ts`: what was pressed and when, never a count, as `core/pomodoro.ts` is now, kept on the device. Pomodoro becomes a style of it; a run stored by an older version is read.
- `logic/list-day.ts`: the rows and their actions. `logic/timer.ts`: the commands. The views only draw.
- **The plan's text:** a `days:` part: `2026-12-24 list 3h`, `2026-12-24..2027-01-06 list`, `usually list 8h`; tasks: `no length`, `2 work days`, `keep 5 days`; events: `takes time`, `takes 30m`.
- **The desktop:** the tray says "2h left · next: Fix login bug"; no "starts now" notifications on a List day.
- **The .ics export** leaves out a List day's work, since it has no time; events and set times stay.
- **Review:** worked hours count each minute once; "kept to the plan" compares hours per task on a List day, never times.
- **MCP:** the tools say "list day, 3h" and give no times. The "what now?" tool comes later.

### Keys
`S` start / stop · `H` I have… · `1`–`9` switch while the timer runs, with `Shift` to add one, `0` not sure · `D` finish the task (as now) · `Alt+Up` / `Alt+Down` move in the list (as now). All are free today where they are new. Every one is a palette command, with: Make it a List day / a Timeline day; Hours for the day…; Add to today…; Sort the list by…; Timer: pause, share the time, both get all of it.

## Edge cases

| Case | What happens |
|---|---|
| 0h, or a day off | A List day with 0h plans nothing; the list offers extra |
| Hours lowered below what's worked | "2h done, 1h over"; nothing is planned |
| The whole list waits for something | It says for what, and "I have…" offers tasks from later days that are ready |
| Nothing fits the time you have | The shortest ready task, with "needs 45m" |
| Past midnight | A stretch belongs to the day it began, and today's list becomes the new day's |
| The computer sleeps, the app closes | The timer goes by the clock and asks when you stopped |
| A task on the timer is deleted, or finished elsewhere | Its time stays and can be given to another at Stop |
| Two tasks share a name | Everything goes by id |
| Two devices both with a timer | Each is its own; both log. No attempt to join them |
| A day switched while the timer runs | The timer goes on |
| Undo after Stop | The stretch's entries go together, and the sharing screen is offered again |
| Set times add up to more than the hours | The day says "1h over", as when you keep everything |
| Work tied to a place or a class | "After class" shows once the class is over; places don't matter on a List day |
| Far days planned by week | List days count with their hours, as any other day |
| A log of 5 or 7 minutes | Kept exactly. What's left is planned in quarter hours, rounded up |

## The steps

Each ends with all the checks in `AGENTS.md`, a commit of its own, and the app working. Tests come first in each.

0. (Done, 24 Dec 2026.) **Real minutes in the log,** on every day. The quarter-hour roundings go (`blocks.ts`, `today-checkins.ts`, `pomodoro.ts`), planning stays in quarters. *Done when:* a 5m check-in reads 5m everywhere, and the solver tests pass with odd minutes.
1. (Done, 24 Dec 2026.) **List days in the engine:** the fields, compile, today's hours, `takes`, over, the text format. *Done when:* 3h at 18:00 gives 3h; 1h worked leaves 2h; a plan mixing both kinds loads back from its text; every example without one gives the same schedule as before, byte for byte.
2. (Done, 24 Dec 2026.) **No false times:** the marked days and every reader of them. *Done when:* a test runs every view, text, export and tool over a List day and finds no clock time but those of events and set times.
3. (Done, 24 Dec 2026.) **The list in Today,** switching days from everywhere, sorting, dragging, ticks, "Did…", adding and keeping. The first version worth using, and **an installer to try**.
4. (Done, 24 Dec 2026.) **"I have…"** and best next. *Done when:* each rule of the order has a test, and so does each tie.
5. (Done, 24 Dec 2026.) **The timer,** Pomodoro moved onto it, the strip, Stop's sharing. *Done when:* a morning of switches, two on both ways, a finish, a sleep and a reload adds up to the minute; Pomodoro's own tests pass. **An installer to try.**
6. (Done, 24 Dec 2026.) **Lengths:** none, work days, keep for N days, from a percentage, suggestions.
7. (Done, 24 Dec 2026.) **Behind and hours:** deadlines at risk with their buttons, Keep me to my hours, Review.
8. (Done, 24 Dec 2026.) **The rest:** Calendar and One week, starting a plan with only hours, an example plan ("Holiday"), the tour, the tray, `DESIGN.md`.
9. **To try out:** the timer on Timeline days. (Done, 24 Dec 2026.)

**All of it is done when:** a new user gets a list from tasks and one number, never seeing a routine; a routine user switches one day and back in one step each, losing nothing; a morning in `npm run day` runs on a List day; no plan without one changed.

## Chosen here, and agreed (user, 24 Dec 2026)

1. A day switched by hand wins over a routine's or range's kind.
2. The buffer still applies: with a 10% buffer, "3h" plans 2h30 (2h42, in quarter hours). The list says so. The buffer itself is to be thought again (`TODO.md`).
3. Skip on a List day puts the task at the end of today's list, not on another day.
4. Work on List days is left out of the .ics export.
5. "Keep me to my hours" counts List days only.
6. Real minutes come first, since the timer needs them and they help today's app too.

## Later

Tools for agents ("what now?"); the port to the phone; the timer stopping by itself from what the computer sees (sleep, the focused app); small teams (2 or 3 people: who can pick up what) and Linear. For teams, nothing here is in the way: hours per day would become hours per person per day.
