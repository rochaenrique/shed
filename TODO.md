# TODO

Only open work. What was built, and why, is in DESIGN.md and the git history. The records of finished rounds, measurements included, were here until 22 Dec 2026: `git show 074aed0:TODO.md`.

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Where things stand (22 Dec 2026)

### Built, waiting for the user's test
Tick what works; what doesn't goes to "Small and clear".

- [ ] **Start it now, in one press** (31 Dec 2026): a task that waits has "Start it now" in its panel at any time, with how much of the other is done; the panel of the other says who waits for it, with "Let it start now". No percentage to think of; undo makes it wait again. Also in the Task menu, and in the palette: "Start the task now", "Let what waits for the task start now". Taken: when a whole group waits, the button frees the group and names it; parts of a group done in order have no button.
- [ ] **List days follow your weekly routine** (31 Dec 2026): a List day has the same hours as that day would have with clock times: your work hours less the events in them, and it follows when an event is added, moved or cancelled. The number offered when you switch a day is that one; leave it and the day follows, type another and it stays yours. "List day" by the title, "As your week has it", lets a typed number go. On an event: "On List days it takes" its part in your work hours, a set time, or nothing. Taken: days whose number was accepted before this keep it until you press "As your week has it"; a plan with only hours a day and no painted week still loses nothing to events.
- [ ] **Pace** (31 Dec 2026, experimental): once a task has two marks and 30m logged, its panel shows Pace by itself: ahead or behind, how much faster to go, two graphs (press a title to fold it), and a small "Add 1h45". A project says it for its tasks together, in hours, with a list of what each is over. Review has them all, with the project's graph, the furthest behind first. Palette: "Review: pace", "Give the task the time its pace needs". Taken: it goes by day, not by sitting; not on repeating tasks.
- [ ] **The snakes as an arcade machine** (31 Dec 2026): in a task's Checklist, the clock button, then "Make them subtasks…". Fat pixels, each snake with its item's name on it, crumbs and "+35m" as it eats; the points of one drag add up. Taken: a snake too short for its name has a small tag, cut to its first letters when many are packed together (the pointer on it shows the whole name).
- [ ] **Time per item, and the snakes** (31 Dec 2026): in a task's Checklist, the clock button by "New item" shows a time in each item's row (one list, not two); it says "36s each" when that isn't realistic and offers to make the task longer or fit them in. "Make them subtasks…" opens the board: drag a snake's head, type the minutes, Equal parts, Let them fight, or raise "In all". Palette: "Time for each item", "Make its items subtasks". Taken: the snakes start from the items' own times when each has one, else equal; a part of 40m gets 45m in the plan, which the dialog says.
- [ ] **Progress you mark yourself: checklist and bars** (31 Dec 2026): in a task's panel, Checklist: type an item, "Slides 0/40" for a bar, or press the slider button. Drag the bar or type the number. After Done or Stop, a line above the day asks where you are; × puts it away. Rows in Today, Focus, Tasks and the small window: ring for what you marked, tint for the time done, percentages with the pointer on them; the ring button in each view turns both off. Palette: "Mark how far", "Tick the next item", "Add a progress bar". Taken: the line also offers the next items to tick, which is how Done suggests one; the ring and tint are on from the start.

- [ ] **Wait for part of a task** (31 Dec 2026): in a task's panel, More settings → Waits for, press "all" on what it waits for: Half, or type 50%, 2h, 1h03. "Then this goes first" is there too. A new length of the other task: "Still 2h" or "50%: 4h", in the panel and in Issues. "Start it now" at any time. Palette: "Waits for only", "goes first", "Start it now", and the two answers. Plan text: `after: 2h (50%) of Review then first`. Taken: "goes first" is a preference, not a rule; half of a project is planned a moment later than the rest, not instantly. **Success:** after two weeks, a past exam was begun before its review was finished.

- [ ] **Rows with a long name** (DESIGN §8.2): on a List day, and wherever a task shows with its path, the path goes above the name when both don't fit, its colour beside it, and the name has the width. A List day's row has its time over its buttons.
- [ ] **The small window: see-through, and time left first** (DESIGN §8.10), desktop only: the large number is what's left of the task's time today, on List days too; press it for the time worked, and again to go back. The window is see-through (25%): Desktop settings has how much, 0 to 70%, and Ctrl+K "Small window: more see-through" and "less see-through". The colour bar follows the rounded corners, and two fingers on the touchpad shouldn't move it any more. Looked at in a browser only: the see-through, the corners at 100%, 125% and 150%, and the touchpad are untested in the real window. Taken while building, say if it's wrong: only the background fades, the text stays solid; past zero it counts up, "over today"; with no time planned it shows the time worked; a pomodoro keeps its own countdown.
- [ ] **The car moves when you log** (DESIGN §8.11): log work in any view (✓, Done, Did…, Stop on the timer) and its part of the story plays, in Focus if the picture is in sight, else in a corner, where it goes by itself. The sliders on the picture's line set it: “when I log work” or “as I work” (as it was), and the corner on or off. The car is the day's, now on Timeline days too; “Show it in Focus” in a project's panel puts that project's there instead. Taken while building, say if it's wrong: a Timeline day's goal is its work as planned when you log the first of it, so what is planned later is overtime; finishing a task early counts for all of it; classes and meetings don't count; skipping or doing part of a block doesn't finish the day unless its hours are reached; with both Focus's and Pomodoro's picture off, nothing comes up in the corner; with a project picked, logging other work plays nothing.
- [ ] **Pomodoro, your way** (DESIGN §8.6): press the tomato in the status bar, or T, in any view: it starts at once, and the same place pauses and stops it. The Pomodoro view has the lengths: Short, Classic, Long, Deep or your own, and a warning when it's too much rest. On a List day the timer's card turns into the tomato; with 15m on the timer already, "Count the 15m before it" says if they count for the first focus. "Rest now" and "Without rests" are gone from the plain timer. Taken while building, say if it's wrong: turning a pomodoro off lets the timer go on (S stops it); too much rest is over a third of the time.
- [ ] **The small window and "it's over" notifications, desktop only** (DESIGN §8.10): start the timer on a List day, or have a block on now, and hide shed: a small window stays over the others with the task, its time and what's left, with Done, Pause and Stop. Drag it anywhere; it opens there again. A notification comes when a task's time for today is used up, when the day's hours are done, and when a block ends. Both have a switch in Desktop settings and Ctrl+K ("Small window…", "Notify when a task's time…"). Taken while building, say if it's wrong: × puts the window away until something else is on; a block's end names what comes next, and then that block's start isn't told on its own.
- [ ] **The car, a project's progress animation** (DESIGN §8.11): open a project's panel, "Progress animation", Car. It shows there, and with “Show it in Focus” in Pomodoro and big behind Focus, where it dims while you use the card or the list; the car button beside "Focus" turns it off. It moves on with the hours logged. The arrows on its line open it large: drag, scroll, "Walk around" (W A S D), "Play from the start". Mark the project done and the car drives away. Each project's car is in the project's colour, with stripes, rims and a garage of its own (27 Dec 2026): change the colour and both are painted again. Taken while building, say if it's wrong: tasks that repeat or come from events don't count, nor does the backlog; every task of it ticked isn't yet the project done, there's a button for that; with several projects that have a car, the one the timer is on shows, else the one of the next task; none shows while the timer is on a project without one; a finished project stays for the day only when no other has a car. An older desktop build drops the setting when it saves the plan. Untested in the desktop window.
- [ ] **Time events can give** (DESIGN §8.8): in Review, under "What if I take it off?", or Ctrl+K, "Review: if events gave way": how much more could be free by the critical deadline if repeating events were shorter or skipped, event by event. "Configure" says for each one Never, Shorter (at least 30m) or Skipped (at least 2 a week), which gives first, and "Apply to all in …" its category. It is only a number: the plan doesn't change. Taken while building, say if it's wrong: once any event is set to give, the ones not set are listed but leave the total; meetings, commutes and travel start at Never, as classes, trips and exams do; a day you changed by hand is never skipped; when work doesn't fit, it counts up to where it stops fitting, and with no deadline ahead, the next 7 days. An older desktop build drops these settings when it saves the plan: update every device first.
- [ ] **Free time you can really take** (DESIGN §8.7): the status bar says "Today 3h free of 5h · 15h free by Jan 17 (critical)": what you can take off with every deadline and weekly goal still met. "≈" until the solver has checked it. Press it: Review says why that deadline is the critical one, the same for every deadline, and "What if I take it off?" for today, tomorrow and the weekend. Taken while building, say if it's wrong: the hours until a deadline are spread where they fit best, so taking them all at once may not fit; blocks you fixed count as needed; "3h per week" is kept each week, not only in total; the summary says "with no task" for the empty hours of the next 7 days.
- [ ] **Where the hours ahead go** (DESIGN §8.5): in Review, or Ctrl+K, "Review: where the hours ahead go". From the hours you set, through events, what you fixed and deadlines, to what is free; open a line for what took the time. Then where the whole plan runs out of time and what is free after that, and each day with its bar. Taken while building, say if it's wrong: only the days ahead count, today from now after a “Re-plan from now”, else whole; "your routine" has your repeating events taken off; a repeating task counts as work with a deadline (its day); work that only has to be done by the plan's end is "everything else".
- [ ] **Where a new task landed** (DESIGN §8.2): add a task in Ctrl+K: "Added “Outline” · today 14:15–15:15", and a warning when it doesn't fit before its deadline. The desktop's capture window doesn't say it: it closes before the plan is in.
- [ ] **Pomodoro** (DESIGN §8.6): press "Pomodoro for this" in Focus, Selection or Ctrl+K. The time left in the block is filled in and split; the view shows the period on now, the cycle and what comes next. At the end it offers Done, Partly or Don't log it; nothing is logged before that. A desktop notification when focus or rest ends, with a switch. Taken while building, say if it's wrong: no rest under 45m, 1h is 30 · 5 · 25, a rest of 15m after every fourth focus; time logged goes by quarter hours, as other check-ins (40m counts as 45m); Done after 13m of a 4h block ticks it with 15m and plans the rest again (Partly marks it partly done); a second pomodoro waits until the first one's time is logged or dropped. The notifications are untested on the desktop.
- [ ] **Assistants ask first** (DESIGN §9, MCP server): the first time an assistant wants to change the plan, its app asks you; after a yes it goes on without asking. Settings…, Assistants: "Change the plan without asking" and "Read only". Taken while building, say if it's wrong: a yes counts for every assistant on this computer; a no isn't remembered, so the next try asks again; an assistant whose app can't show the question is refused and told where you can allow it. Untested in a real assistant and in the real Settings window.
- [ ] **A task moved to a project at another place** just moves, with a note of what is at odds and Undo: "Moved to Admin. It keeps its own place, Library; Admin is at Home."
- [ ] **Alt+Up/Down on a loose task** goes to the next loose task you see, past projects. To put one above or below a project: drag it, or Move to….
- [ ] **Reminders counted from when they're ticked:** a reminder that repeats every N days or weeks has "From when it's done" and "On its dates" (as before, unless you choose). Quick add: "every 10 days from done". Taken while building, say if it's wrong: until it's ticked it stays due and none pile up; not for weekdays ("every Mon").
- [ ] **"The trip"** means the days away: "after the trip" counts from the last one, "before the trip" from the first, and the date follows when the trip moves; "I return" is the marker, when there is one; "the Lisbon trip" by name. A desktop build from before this keeps the date but drops the link at its next edit.
- [ ] **The backlog in Review:** under the summary, "12 in the backlog, last looked at 5 weeks ago", with "Looked through it". Taken while building, say if it's wrong: going to the backlog's list counts as looking, having Review open doesn't; the date is this device's.
- [ ] **Archiving** (DESIGN §3.14): what was finished 30 days ago or more is gone from the lists, search and planning the first time you open this build. Ctrl+K, "Open Archived": it's there; Enter, then Restore. Plan settings has the number of days, or never. "Archive the task now" does it sooner. Taken while building, say if it's wrong: a finished part waits for the whole top-level project, not only its group; a restored one goes again after another 30 days; a finished repeating task goes only when the repeating task itself is marked finished; Delete in that list removes it for good, with Undo.
- [ ] **A block and its task** (DESIGN §8.2): open a block: Selection has "This block" and "The task", each with its own buttons. Go down Today's rows with Selection open: it follows. Pick a later block and press Shift+D (or "Current block: done"): that one is ticked; again, and a line says it's already done. `$ block 1h30` sets the block's length. Taken while building, say if it's wrong: with only a task selected, its marked block in Today counts as picked; going to another day in Today lets go of the block picked; Focus always acts on its own card; Finish and Delete are still at the panel's foot too.
- [ ] **Search from match to match** (DESIGN §8.2): in Tasks press Ctrl+F (Ctrl+S with the Emacs keys), type, and press it again or Enter for the next match, Shift+Enter (Ctrl+R) for the one before; F3 and Shift+F3 too; the same in every view with Find, and Ctrl+S / Ctrl+R in the palette's tree. Taken while building, say if it's wrong: Esc leaves you at the match, not where you were; typing is already on the first match, so Enter goes to the second; Down puts the keys on the match with the search open; a group opened for a match folds again when you move on; a project's name finds only the project, not every task in it; F3 with the search closed goes on with the last one; Ctrl+R works only in the search box and the tree, so a browser still reloads with it elsewhere; the Week also stops at classes, which can't hold the keys, so Esc there gives them back to where they were.
- [ ] **Review as insight, the first four parts** (DESIGN §8.5): open Review (Alt+4) and pick a range: a summary to copy, where the time went, how much of the plan was kept and how much it changed, and the room before deadlines. Press a number, there or in the summary, for the tasks or days behind it. Each part is a palette command ("Review: where my time went"), and an agent has `shed_insights`. It needs an accepted plan and ticked blocks to say anything. Taken while building, say if it's wrong: Catch up stays right after the summary, above the charts; work done on another day than planned counts as not done on its day; time logged outside the plan is a part of its project's hours, not a slice beside the projects; time in events is said apart from the shares; the status bar's "free" now lands on the room before deadlines.
- [ ] **A deadline at a time of day** (DESIGN §3.8): type "Essay 3h due fri 18:00", or `$due Lab` on a task: on that day it is planned before the time, and the explanation says "due at Lab's start". Move the event and the limit moves. Taken while building, say if it's wrong: a marker with a time counts its time; a time typed on top of a followed event is an error; "by 8:00" when 8:00 has passed is tomorrow's; "finish early" ignores the time; a block you fixed after the time stays, with a warning. A desktop build from before this drops the time when it edits the plan.
- [ ] **Names to pick while typing a deadline or start** (DESIGN §3.8): `$due the day before ` lists what comes next, `$due cal` finds "Calculus exam" by any word. Enter sets it, Tab fills in the name; the date field offers the same. Taken while building: tasks and repeating events come after the dated ones before you type a letter; pressing a name in the date field sets it instead of filling it in; a picked row of a repeating event is that one occurrence, `Lab` typed whole follows the next one.
- [ ] **"Next week" typed alone** in a task's palette actions gives that week's Sunday, like "due next week".
- [ ] **Work for an exam** (DESIGN §3.13): type "Flashcards 3h before <exam>", or press "Due before <exam> · date" on a task of that project (panel, palette, quick add). The status bar names a tight deadline first: "3h free before Jan 14 · 197h after". Taken while building, say if it's wrong: tight is under 5h of room or under 10% of the time until then; a routine event that isn't an exam is left in the name ("Call mum before lunch"); the desktop's capture window reads the date when it adds but its preview doesn't show it.
- [ ] **Task states and Skip.** Skip the block on now: something else takes its place, Today says when it comes back, with Undo. Skip a block you had fixed. A task past its deadline shows the same in Catch up, the status bar and the search "overdue". Today's line about the inbox. Decided (user, 22 Dec 2026): a task in the backlog, or with all its estimated hours logged, is never overdue. Say if any of the new words reads wrong: Done / Partly / Skip for a block, Finish the task, Did it / Didn't do it for a day's result, Leave out here for a shared event.
- [ ] **The small fixes of 22 Dec:** Undo beside "Added …" in Ctrl+K; Partly… on a block that is over takes more minutes than planned and then counts it as done; "due next friday" and "in 2 days"; "exam in 2028" (decided, user, 22 Dec 2026: "next friday" is the Friday of next week, and "due next week" is that week's Sunday); deleting a colour rule keeps the keys there; cancelling a flight from its second day names the day it leaves.
- [ ] **The 20 Dec bugs:** no slow-plan notice; no stray box on the routine calendar; renaming an event doesn't re-plan; the graph stays put; layouts switch at once. Left: a chain whose parts share one open window still shows a plainer notice, since turning it into dates would change the plan.
- [ ] **Plan and the tree:** the tree stays as you left it; the full path of a task; Show done (off by default); the graph follows the selection; which events the routine calendar shows; marker events.
- [ ] **Dates from other things and time maths** (DESIGN §3.8): "the day before Exam", `30m * 5`, `20 30` for 20:30.
- [ ] **Pages** (DESIGN §8.1): events, markers, routines and the plan text as views of their own; Review from the status bar; Find in this view; Weekly routine apart from the Calendar.
- [ ] **Keyboard-first views** (DESIGN §8.2): the selected task as the reference in Plan and Today; one detail view per kind; Ctrl+1–4 for tabs; F2 renames; one button per row in Tasks.
- [ ] **Week and colours:** the Week's new look; back-to-back blocks as one; task colours from their project; a few minutes' grace around now.
- [ ] **Events across days** (a night flight). A desktop build from before 22 Dec drops versions that have one: update every device first.

### Next, in this order (user, 23 Dec 2026)

The rounds planned on 22 and 23 Dec, and the time events can give, are built (above), and the first installer is on GitHub (v0.1.0, 23 Dec 2026). Next (user, 24 Dec 2026): **List days**, the whole feature (below; built, to be tried). Then (user, 23 Dec 2026): the app layer apart from the UI; the native UI experiments; the landing page. Small, whenever it fits: find a shortcut by pressing it.

---

## List days (user idea, 24 Dec 2026)

**Built** (all steps of [docs/list-days-plan.md](docs/list-days-plan.md), 24 Dec 2026; DESIGN §8.9 and §8.10), and waiting for the user to try it. The plan has everything decided on 24 Dec 2026, the stored fields, the edge cases and the steps.

- **The ask:** use shed without a routine. You say about how many hours you'll work that day, and get an ordered list of tasks with how long to spend on each, and no clock times. Any day can be a **List day** or a **Timeline day**.
- **Before it** (checked in the code, 24 Dec 2026): the solver already planned hours per day with no clock times, but a day's hours are laid out from 09:00, so "3h" planned again at 18:00 gives nothing; a task needs a length; check-ins are in quarter hours; the timer (Pomodoro) belongs to one task.
- **Done when:** a new user gets a list from tasks and one number, never seeing a routine; a routine user switches one day and back in one step each, losing nothing; a morning in `npm run day` runs on a List day; no plan without one changed.
- **On the phone:** live since 25 Dec 2026 (the desktop's whole engine and logic, the list, the timer). Tested at phone size in a browser; a real phone, and syncing List days with a desktop, are still to try. **Left:** the Plan view is 49 px wider than a phone (a project row's buttons).
- **To decide, after some days of use:** whether the timer on Timeline days (a switch in Pomodoro, off) stays, and as what.
- **Later:** tools for agents, small teams, Linear. The questions about teams are ready and not answered: [docs/team-interview.md](docs/team-interview.md).

---

## How far a task is, in percent (user idea, 25 Dec 2026)

**Built for List days** (25 Dec 2026; DESIGN §8.9): a row says "2h of 4h done", or with the % switch (off at first; by the sort, the palette, Desktop settings) "50% → 75%", with the hours and the difference on hover. In Today's list, Focus and Peek.

**Decided (user, 25 Dec 2026):** where it is and where it ends, not the difference, which is on hover; without a length only the time done; past the length "100%+" with no number; each block starts where the one before ends (to change if that misleads); a percentage of hours logged, as the hover says.

**Left:** Timeline days, which show the times now ("20m of 6h · 5h40 left"). No rush. **Done when:** the same switch does it there too, on Today's rows and Peek's.

---

## The assistant's tools: what they lack (user, 31 Dec 2026)

**The ask:** write down what the MCP server can't do yet that the app can. Not to be built now.

**Today** (checked in the code, 31 Dec 2026): 11 tools (`src/mcp/build.ts`, `src/logic/assistant.ts`), on the app's own engine. They read a List day (its hours, its order, the time done), but:

- **The timer and Pomodoro:** no tool starts, pauses or stops them, or says what is on. Done when: an assistant can start the timer on a task and stop it, the app shows it running, and the time is logged once.
- **Switching a day** between List and Timeline, and saying how many hours it has. Done when: a tool does both, the app's Undo takes it back, and `shed_today` shows the change.
- **How far a task is, in percent:** `shed_today` says "1h, 30m done", not "50% → 75%" (`way` in `core/list-day.ts` has it). Done when: a List day's lines give both numbers for a task with a length.
- **A project with hours of its own** (the App release example's "App v2 launch") is in the day with its id, but no tool finds it by that id: `taskRows` leaves projects out. Done when: checking in, skipping and fixing its block work by the id shown.
- **The version** the server gives is a fixed 0.1.0 (`build.ts`). Done when: it is the one in `package.json`.

**To decide:** where a running timer is kept so the server can reach it: it only reads and writes the plan's files, and must work with the app closed. And whether the percent follows the app's % switch or is always given.

---

## Progress you mark yourself: what is left (user, 31 Dec 2026)

Built: the checklist and bars, time per item, the snakes, the pace (DESIGN §8.12). Principle: simple by default, more within reach and never in the way.

**Success** (user agreed, 31 Dec 2026): after two weeks "stopped at slide 30" is no longer in the notes, and a past exam was begun before its review was finished.

**Later, perhaps:** a tiny burndown graph; a pace for a bar that carries on through a repeating task.

---

## The page from the open PDF (user idea, 31 Dec 2026; after "Progress you mark yourself")

**The idea:** beside a bar that counts pages or slides, a button "From the open PDF" sets it to the page you are on.

**Looked up, not tried (31 Dec 2026):**
- **SumatraPDF: looks possible.** Its [DDE commands](https://www.sumatrapdfreader.org/docs/DDE-Commands) have a request, `[GetFileState()]`, that answers for the document in front with its path, `page` and `pageCount`, so the bar's maximum can be filled in too. The user's 3.6.1 doesn't have it (its name isn't in the program, while `GotoPage` is); the docs' example is from 3.7, not released yet, so it needs that version. Its settings file keeps a page per file as well, but is saved on opening, switching tabs and closing, so it can be behind.
- **Chrome's own PDF viewer: no supported way found.** Reading the page box through Windows' accessibility might work and could break with any Chrome update; an extension would be a second thing to install and keep.
- **Any app:** typing the number stays the way.

**Would be:** desktop only, asked in `src-tauri` when the button is pressed, never in the background. The path of the file stays on the device.

**Done when:** with a PDF open in SumatraPDF, one press sets page and maximum; closed, or too old, it says so and changes nothing.

**To decide:** whether a bar remembers its PDF, so a press with another file in front asks first (recommended); whether it also offers it after Done or Stop.

---

## Anki (user idea, 31 Dec 2026; after "Progress you mark yourself")

**The ask:** the user writes and reviews flashcards in Anki for most subjects. Shed could read from it: how many cards a deck has, are new, are due; the pace, so the time a task needs is worked out; how many cards a day to write or review, which is confusing now; bars that fill in from Anki ("new left", "to review left"). And once the cards are written, a button "Plan again from Anki" that proposes a new length and a new split: more sessions on more days, or fewer.

**Today** (checked in the code, 31 Dec 2026): nothing knows Anki. A length can be counted (`demand.items`: "120 cards × 30s"), typed by hand, and review days before a deadline are a number of hours (`reviewHours`).

**Looked up, not tried (31 Dec 2026):** the add-on [Anki-Connect](https://github.com/FooSoft/anki-connect) (code 2055492159) answers on this computer, `127.0.0.1:8765`, while Anki is open.
- Per deck: new, learning and due counts, and the total. `findCards` counts any search, so also "cards added since the task began", which is the number written.
- Per review: when, and how long it took in milliseconds. So seconds per card, for new ones and for reviews apart, come from the user's own history.
- **A trap:** the older calls `getDeckStats` and `getLatestReviewID` *create* a deck when the name isn't there. Shed must only read: use the names Anki gives, or the newer `/api/v1` calls, and check that nothing is made.
- Cards due on a coming day depend on answers not given yet. Anki's own scheduler shows a forecast; what of it can be read isn't known.

**Would be, to start from:**
- Desktop only, asked when you press or open the task, never while Anki is closed; a deck is chosen per project or task, and that link stays with the task.
- **Writing:** the bar is the cards added; the pace is cards per hour logged on the task.
- **Reviewing:** what's left × your seconds per card = the time needed, shown beside the length as with "40 slides × 3m".
- **Plan again from Anki** is a proposal with what is now and what it would be ("2h in 2 sessions → 3h30 in 5 days, 25 new a day"); nothing changes before a yes. New cards a day = new left ÷ days until the exam, minus the last days kept for reviews only.

**Devil's advocate:** spaced repetition wants a little every day, whatever the plan says; a task of 3h due on Friday is the wrong shape for it. The better shape may be a daily task whose length follows Anki, with writing as an ordinary task before it. To talk through first.

**Done when:** with Anki open, a linked task shows its counts without typing; the proposal's hours are the cards left at the user's own pace, checked by a test with a recorded answer; with Anki closed it says so and nothing changes; and nothing is ever written to Anki.

**To decide:** 1. one deck per project, or per task (recommended: per project, a task may choose another). 2. Reviews as one daily task for all decks, or per subject (recommended: per subject while an exam is ahead). 3. Whether time in Anki is logged in shed by itself (recommended: offered, never by itself). 4. Whether the new cards a day are also set in Anki (recommended: no, shed says the number).

---

## Small changes shed proposes (user idea, 31 Dec 2026; later, not thought through)

shed says when a small change to the plan would help, and the user takes it or not. Example: a deadline is tight, and what waits for 50% of a task would fit if it started at 40%. It never changes the plan by itself. **To decide:** which changes are worth proposing, where they show, and how often, so it doesn't nag. Near it: the fixes Review gives when there is too much work.

---

## Previews of the day, the week and the month (user idea, 31 Dec 2026; not thought through, no interview yet)

**The idea:** the first time you open shed in a day, a small notice, "See today's preview". It opens a short page of what the day is, from what shed already knows:
- today's hours of work, exercise and free time, and a short list of tasks;
- whether today is critical for the plan, or could be taken off with everything still done;
- what finishing today gives: this task to 60%, this project to 40%, hours caught up;
- what was left from yesterday, and tasks still to be planned;
- for a week or a month: its deadlines, events and markers.

It can be opened at any time, for tomorrow too.

**Known already:**
- It should be one thing with Review, not a second one beside it: Review is crowded and probably needs to be arranged again first.
- Someone still up after midnight isn't starting a new day, so no notice then.

**Today:** most of the numbers exist (Review's summary, Catch up, free time and "What if I take it off?", in `core/insights.ts` and `core/free-time.ts`). Nothing knows that it is the first time the app opens in a day.

**To decide, in an interview before building:** nearly everything, among it when a day starts, what it leaves out, and what stays in Review.

---

## The small window: its size, and cooler timers (user idea, 31 Dec 2026)

**The ask:** make it resizable, sideways and up and down, so a person can play with it. Later, cooler timers and graphics in it: something to keep in mind when it is laid out.

**Today** (checked in the code, 31 Dec 2026): one size, 312 × 84 (`NOW_W`, `NOW_H` and `.resizable(false)` in `src-tauri/src/lib.rs`); its place is kept (`smallWindowPlace`), a size isn't.

**Would be, to start from:** drag its edges; the size is kept like its place, with "Usual size" in Desktop settings and Ctrl+K. What it shows follows the size: very small, only the number and the colour; as now; taller, a larger number and what comes next, and there the graphics go (the ring of "Progress you mark yourself", the tomato, the clock and the car of "Progress animations"). It has no title bar, so the edges need a strip that resizes and the rest still drags it.

**Done when:** it goes from about 160 × 48 to 640 × 400, nothing is cut at any size between, it opens again as you left it, and one press gives the usual size back.

**To decide:** whether the number grows with the window (recommended: yes), and whether a graphic is picked by hand or by the size (recommended: by hand, once there is more than one).

---

## Setting a timer right while it runs (user, 31 Dec 2026; to-do only)

**The ask:** on a List day the timer is off from what you really worked: you forgot to pause it, or to go on after a pause. Set it right then and there, without waiting for Stop.

**Today** (checked in the code): only at the end, or in one case. Stop's question has a line per task and the total, both to change (`giveShare`, `giveTotal`), and a logged time can be changed after. While it runs, only after two hours without a press does it ask whether you still work, or when you stopped (`asksNow`, `stoppedAfter`). A run is what was pressed and when, never a count (DESIGN §8.10), so setting it right is moving a press or putting one in, not changing a number.

**Would be, to start from:** press the time on the card (and in the small window: it opens the card) for three ways to say it, each with minutes or a clock time: "I stopped at 10:40", "I began at 9:50", "I had a break from 10:10 to 10:25". Quick ones beside them, −5m, −15m, +5m, +15m, which move the start of the stretch, or the end of the last pause. While paused: "I went on at 11:05". Undo takes each back.

**Done when:** with the timer on, each of those changes the time on the card, in the small window, in the day's hours and in what Stop then asks, all the same; a pomodoro on it isn't thrown off without saying so; time already logged for another task isn't counted twice; and each has a command in Ctrl+K.

**To decide:** with several tasks on in turn, whose time a correction takes (recommended: the task that was on at that moment, shown before it's kept); and whether it should also notice by itself, "nothing pressed for 40 minutes, still on?" (recommended: no, the two hours stay, since it would nag).

---

## The whole day on the timer (user, 31 Dec 2026; to-do only)

**The ask:** see the timer for the whole day instead of the task you are on: usually many hours. As with the small window's large number, switch between worked and left; left to begin with.

**Today** (checked in the code): the card counts the stretch, and the small window shows what is left of the task's time that day or of the block, or with a press the time worked (`smallWindowLeft`). What is left of a List day's hours is already read (`NowOn.day`) and is told once when it runs out, but it is never the large number. A Timeline day has no such reading.

**Would be, to start from:** the large number has two choices apart from each other: of what (this task, the whole day) and which (left, worked). Both on the card and in the small window, kept on the device, with commands. Left of the day: a List day's hours less what was worked, whatever it went to; on a Timeline day, what is still planned today.

**Done when:** both choices work in both places on both kinds of day, begin as "this task, left", and the day's number is the same as in Today at the same moment, checked by a test.

**To decide:** how to switch in the small window, where a press now turns left into worked (recommended: a press goes round the four, and the words under it say which one it is); and whether over the day's hours it counts on as "0h20 over" (recommended: yes, as the task's does).

---

## Selecting and editing many at once, like a table (user idea, 31 Dec 2026; to-do only)

**The ask:** in the whole app, select several things and edit them together; selecting and editing should work the same everywhere, row and table based. A small example to start with: what a task waits for, shown as rows, one under the other, several selected with click and Shift, and the percentage set for all of them at once.

**Today** (checked in the code, 31 Dec 2026):
- **Only tasks can be picked several at once:** in the Tasks view, its tree and the palette's task list (Shift+arrows, Shift+click, Ctrl+click; `logic/selection.ts`). Its fields by typing (deadline, start, length, priority, time of day, min session, max per day) then go to all of them, as one Undo.
- **Elsewhere it is one at a time:** the lists of events, markers and routines, and Today's rows (Shift there draws a time range).
- **What a task waits for** (`WaitsFor` in `work-panel.tsx`) is a wrapping row of chips. To say how much of one, you press its "all" or "50%", and a box opens under the chips, for that one only (50%, 2h, Half, All, and "Then this goes first").

**First step (the dependencies):** one row for each thing waited for: its name, how much, "then first", and remove. Click picks a row, Shift+click and Shift+arrows a run, Ctrl+click one more. With several picked, one value (50%, 2h, all) goes to every one of them.

**Done when:** a task waiting for four others shows four rows; with three picked, typing 50% once changes those three and not the fourth, and one Undo takes all of it back; it all works from the keyboard with the same moving keys as other lists, with a command in Ctrl+K for each action.

**Decided (user, 31 Dec 2026):**
1. A real table: rows and columns, what is picked edited in place.
2. 2h typed with several picked is 2h of each.
3. One shorter than what was typed: all of it is taken (and it says so).
4. Events, markers and routines come after the dependencies, but not quickly: the first step is tried for a while first, to see how well it works. One shared way of picking and editing rows for all of them, not one per view.

**Later, perhaps (advanced):** a toggle to share the typed amount between the picked rows instead of giving it to each.

---

## The letters that match, lit up in every search (user idea, 31 Dec 2026; to-do only)

**The ask:** wherever something is searched by its words, highlight the characters that match: in every panel's search, and in the palette (Ctrl+K and /), commands included. Everywhere, the same way.

**Today** (checked in the code, 31 Dec 2026): nowhere. A match in Tasks has its whole name in blue, and Find outlines or fades whole things. The searches don't say where they matched, only that they did, and they don't all match alike: commands by the start of a name or word, by hidden keywords and by close spellings (`score` in `core/palette.ts`); tasks also by project, dates and signs like `#` (`core/task-query.ts`); events and markers by title, category and project (`core/event-query.ts`); Find in a view by words in any order (`logic/find.ts`); the palette's tree by the text as typed (`logic/task-tree.ts`).

**Would be, to start from:** one function in `core` that gives the stretches of a text a search matched, beside the matching itself, and one small component that draws a name with them. Accents don't count, as in the search ("calculo" lights up "Cálculo").

**Done when:** typing lights up the matching letters in the palette (tasks, commands, events), every task picker, the lists of events, markers and routines, Keyboard shortcuts, and Find in each view that has names; each row found by its name has something lit; and `npm run perf:check` and the key-to-screen times are as before.

**To decide:**
1. A close spelling ("calclus"): light up the whole word it was taken for (recommended).
2. Found by something not in the name (a hidden keyword, the project): the project's name lights up when it shows; for a keyword, nothing (recommended), or the keyword is shown small beside it.

---

## Settings: wider, and every one of them found by searching (user, 31 Dec 2026; to-do only)

**The ask:** make Desktop settings wider, and Settings too. Every setting in the whole app can be found in the command palette, and picking it goes to it, with it selected. The settings can also be searched in their own view.

**Today** (checked in the code, 31 Dec 2026): settings are in several places. Desktop settings is a narrow dialog (`sm:max-w-sm`, 384 px, `desktop-settings.tsx`), one long column with no search. Plan settings is a view of its own (`availability-panel.tsx`), and it isn't one of the views Ctrl+F searches (`FIND_VIEWS`). Others are in Keyboard shortcuts (which has a search), Sync, and on the views they change. The palette has commands that switch many of them ("Instant plan: on") and some that go to a section ("Horizon"), but none that goes to one setting and selects it, and nothing checks that each setting has one.

**Would be, to start from:** one list of all settings in `src/logic` (name, words to find it by, where it is, whether it is only for the desktop app). The palette shows them under "Settings"; Enter opens the place, scrolls to the setting, and puts the keys on it with a ring around it. The same list feeds a search box at the top of the settings.

**Done when:** a test goes through the list and finds each setting on the screen with the keys on it; another fails when a setting is on the screen and not in the list; Desktop settings is about 720 px wide, in two columns or with its sections at the side, and still fits a small window; its search narrows it as you type.

**To decide:**
1. One Settings for everything, with sections (this plan, this device, desktop, keys, sync), or the places as they are with one search over them (recommended: one Settings, in steps, starting with the list and the search).
2. What Enter on a switch does in the palette: go to it (as asked). Switching it at once stays with the "on" and "off" commands (recommended).

---

## Progress animations (user idea, 25 Dec 2026)

**The ask:** things that are cool to have: animated 3D objects that show progress. A **tree** that grows with the work done (a day, or the whole plan to its deadline). A **car** for a project, that drives away when it's finished. A modern **clock**, also for the timer. Per project and maybe per day: in the app, in Focus, in Peek, and on the desktop in a window of its own, always there, see-through, or in the background. In the web app it must not become another view like Focus.

**The car is built** (26 Dec 2026, DESIGN §8.11): behind Focus, in Pomodoro and the project's panel, and large, to look and walk around.

**Next (user, 26 Dec 2026):** the tree and the clock, later.

**Decided (user, 26 Dec 2026), for the car and to start from for the others:**
- The look is light pencil and marker on dark paper, in 3D, more like a sketch and less like a cartoon: number 6 of [docs/sketches/car-styles.html](docs/sketches/car-styles.html). A look is picked on one scene before the whole animation is drawn.
- A step plays once when the hours reach it, then it idles until the next; the end plays when the project is marked done, not at 100% of its hours.
- Work goes on only while the timer runs; otherwise it's a break, with the lamps dimmed.
- In Focus it is a big backdrop, part of the app, that gets out of the way of what you use, with a way to turn it off; not in Today (user, 27 Dec 2026).
- The camera drifts slowly by itself. Looking around always works, walking is behind a button.

**Sketches:** the car's in order are [car.html](docs/sketches/car.html), [car-styles.html](docs/sketches/car-styles.html), [car-3d.html](docs/sketches/car-3d.html) and [car-story-3d.html](docs/sketches/car-story-3d.html), all drawn in code with no library. The first of all, [totems.html](docs/sketches/totems.html) (25 Dec 2026), has all four moving with one slider, and its look was rejected: don't build from it.

**Left, in the order proposed:**
1. **The tree and the clock**, one scene each in this look first. To decide: whether the tree is a project's, like the car, or the day's (proposed: a project can have it instead of the car, and the day's comes after).
   **Clocks the user has in mind** (31 Dec 2026, for later; also for the small window's "cooler timers"):
   - **The Vitruvian man:** Leonardo's drawing of a man in a circle, as an old, more realistic ink drawing in the car's hand-drawn style. His arms are the clock's hands, or the whole man turns.
   - **A moon clock:** the moon tells the time, or how much of it is left. A real moon dial only fits the moon's phase, so it would be adjusted to the time.
   - **A sundial** with a sunset behind it: still a drawing, so it fits the app, but closer to real and less technical. You can move the camera around it and see the light and the shadow change.
   To decide: whether they show the time of day or the timer (proposed: the timer, with what is left as the part of the circle still to go; the sundial the time of day), and how the man shows it (proposed: the arms, since a man upside down is hard to read). First, one still scene of each to pick the look, as was done for the car.
2. **In Peek and in a window of its own on the desktop:** see-through with no frame, always on top or under the other windows, moved by dragging, that clicks can go through. Tauri has the parts; clicks through it and the wallpaper layer are to be tried on Windows first. To decide: what it does under a full-screen app.
3. **What finishes stays:** done projects' cars in a garage, days' trees as a row in Review: a year of work as a forest.
4. **On the phone** (the `web` branch): not ported. Proposed: small in the header of the day, and pressed, the whole screen.

**Done when:** the tree and the clock can be picked where the car is, they show in Peek too, and `npm run perf:check` and opening the app are as before.

**From other apps:** Forest and Flora grow a tree and kill it when you leave; Focus Friend's bean loses its knitting. Proposed for shed: nothing ever dies, as a late day is replanned and not punished.

---

## The buffer, thought again (user, 24 Dec 2026)

**The ask:** rethink the buffer switch. It came up with List days, where "3h" with a 10% buffer plans 2h30.

**Today** (checked 24 Dec 2026): `modifiers.buffer` takes the same share off every day's hours (`compile.ts`), and the result is cut to quarter hours.

**Agreed:** it works on List days as on any other for now, and the list says so.

**Done when:** to be written once it's decided what the buffer is for.

**To decide:** whether a number typed for a day should already count as what you'll really work; whether the buffer belongs on days or on tasks' lengths; how it differs from Reserve days (below).

---

## Questions for the user

None open. (Asked and answered on 23 Dec 2026: "Answered, to build" below, and the plan for separating the app logic, "yes to all". A day with its own schedule: routines on dates and the day panel are enough for now.)

---

## Answered, to build (user, 23 Dec 2026)

- **The phone keeps its own UI** until the app layer is apart from the UI; what matters is ported by hand.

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

### Bugs found while the logic was moved (23 Dec 2026, checked in the code)
They were there before and were kept, as those steps only move code. Each is fixed in a commit of its own, with a test that fails without the fix.

- **A deleted repeating task leaves its fixed blocks behind.** `removeTasks` (`logic/task-edits.ts`) drops the locks of the task's own id, not those of its occurrences (`id@date`). Done when: deleting one takes them too, and Undo brings them back.
- **"At most" below "At least" is ignored.** `setInRange` (`logic/demand.ts`): with 9h / 9h / 9h, "At most" 3h gives at least 9h, planned 3h, at most 9h. Done when: the number just typed holds and the others follow it.
- **A paused category with a stray space** is out of the plan but still drawn in Weekly routine: `routineView` and `staysHere` (`logic/routines.ts`) compare it untrimmed, core's `paused` trims. Done when: all three ask core.
- **Removing a place** (`removePlace`, `logic/places.ts`): removing home leaves no home, and events keep the removed place's name. To decide: is the next place home, or does shed ask? And do its events lose the place, or is that asked too?
- **"Partly done" with 5 minutes** (it rounds to none) is Skip in Today: the time goes to later and something else takes its place. From Selection it only notes a skip (`checkinBlock`, `logic/blocks.ts`). Done when: both do what Skip does.

---

## "Free time" means more than one thing (user, 23 Dec 2026)

**The ask:** the app says "free time" both for the time you can work in and for the hours you have free. Look at how it is named across the app, then, if needed, call the first "work time" and keep "free time" for the leeway in the schedule.

**Today** (searched on 23 Dec 2026), three meanings:

- **The hours shed may plan in.** "Paint free time" and "Erase free time" (`week-pattern.tsx`), "Free time that day" for a changed day (`availability-panel.tsx`), "Free time for work" and "Takes 2h of free time" (`schedule-view.tsx`), "outside your free time" (the note after adding a task, Today, Re-plan today, "Fixed outside your free hours" in Review), the tour, and `shed_*`'s texts. The same Weekly routine panel also calls it the "work window", and its daily limit "work hours".
- **Hours in it with nothing planned.** "No free time right now" in Today, "No free time in this range", "free" per day in Review.
- **What can be taken off with every deadline still met.** The status bar and Review (DESIGN §8.7): "Today 3h free of 5h".

**Agreed:** nothing yet beyond the ask; it is for later.

**Done when:** each meaning has one name, listed in DESIGN; a search of the UI's texts, the palette's titles, the tour and the MCP texts finds "free time" only for the leeway; the old words still find the commands (keywords).

**To decide:** (1) "work time" for the first, in place of "work window" too (recommended: one name, "work time"; the daily limit stays "at most 5h"); (2) the second: "nothing planned" or "open" (recommended: "nothing planned", so "free" is only the leeway); (3) whether names in the code follow (recommended: only the texts; the plan's text format doesn't use the words, so no plan changes).

## Work for an exam: what was left for later (user, 22 Dec 2026)

The link and the honest free time are built (DESIGN §3.13). Ideas not built:
- "Add work for this" on the exam: makes a task or group in its project, already due before it.
- "Doesn't fit before Exam: 2h over" when a task is added or grows.
- An exam with no work linked says so.
- Exams as milestones in the graph; a table per deadline in Review.

## Review as insight: what is left (user wish, 14 Dec 2026)

The first four parts are built (DESIGN §8.5): where my time goes, how much of the plan was kept, room before deadlines and the weekly summary. Below is the rest, all of it possible from what shed already keeps, on the device: the log, the plan and the version tree. As in what is built: each part covers Review's range, every chart has its numbers in a table, and every number opens the tasks or days behind it.

**The questions left** (numbered as first asked)

3. **How much time is left, and where.** Free hours per day to the plan's end (the status bar's "free", per day and per part of the day: morning, afternoon, evening). (Against each deadline: built.) A strip of the coming weeks, coloured by how full each day is.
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

**How to build it:** more functions in `core/insights.ts`, sections in Review after the ones there, and the same numbers in `shed_insights`. Order: the rest of 3, and 6 (the data is plain), then 5 and 8, then 7 and the forecasts (they need weeks of data).

## Find a shortcut by pressing it (user idea, 22 Dec 2026; to try out)

**The ask:** in Keyboard shortcuts, a "search by pressing" button. Press it, then press a sequence of keys as if you were giving a command; the commands that match or use that sequence appear.

**Today:** the search box there finds an action by its name or by its keys written out ("ctrl+p"); it can't be filled by pressing them. "Add keys" on each action already reads pressed keys, chords too for the text keys (`KeyRow` in `keys-dialog.tsx`), so the same reader can serve both.

**Proposed, to settle when building:**
- A button beside the search box, "Press keys". While it listens, nothing you press runs; the keys show as you go, and the list narrows with each one: an exact match first, then longer sequences that start with it (`g` finds `g g`), then the ones that contain it.
- The same keys can mean different things in different places (a view, a text box, a mode): all are listed, each under its section as now.
- No match says so: "Nothing uses Ctrl+J" (handy when looking for a free key).
- Leaving it: Esc alone stops, as in "Add keys", so finding what Esc does is still by typing "esc". Backspace is a key like any other; a × clears the sequence.
- A palette command too: "Find a shortcut by pressing it".

**Done when:** pressing Ctrl+K there lists the palette's action and doesn't open the palette; `g` then `g` with the Vim keys lists "start of the text"; keys nothing uses say so; Esc gives the keys back to the list (component tests).

**Watch:** the keys a browser or Windows keeps (Ctrl+W, Alt+Tab) never reach the app: typing them stays the way.

## Going stale (user, 18 Dec 2026)

What was left of archiving (DESIGN §3.14): a task untouched for 15 days (no edit, no logged time, not done) goes to a reminder list: "Archive", "Keep" (resets the clock), or "Done". The 15 days a setting. To decide: archiving takes only finished or dropped work today, so "Archive" here would drop it first.

## Pomodoro: later ideas (user wish, 14 Dec 2026)

Built 23 Dec 2026 (DESIGN §8.6). Left, none of it asked for yet: a "tire factor" (breaks get longer as the day goes on); a sound at each switch; breaks that line up with events.

## Separate the app logic, the engine and the UI (user wish, 12 Dec 2026)

**The plan is approved** (user, 23 Dec 2026: "yes to all"): [docs/app-layer-plan.md](docs/app-layer-plan.md). Step 0, the safety net, is done (23 Dec 2026: every command, the session, pictures and times), and step 1, the folder and its guard (23 Dec 2026: a wrong import, or the page used in the logic, fails the checks); no code has moved yet. Next: step 2, what is plain already (selection, marks, keymap, layouts, filters). In short: `core` stays the engine; a new `src/logic` holds the session, the commands and what each view shows, with no React and no page; components only draw. Seven steps, from tests that save what every command does today (step 0) to running it all without a UI (step 6), with an installer to try at five points.

- **Done when:** the logic runs a day of commands with no page, the MCP server uses it, no component runs core code beyond the date and length texts, and the app does the same as before.
- **Decided (user, 23 Dec 2026):** (1) the work lands on `main`, step by step; (2) features go on meanwhile, but not in the view being moved, and nothing that touches the session or the commands during steps 3 and 4; (3) step 0 alone first.
- **Found on the way:** the React Compiler silently skips components it can't handle, Today and the dock among them, so they work everything out again each time they render. Moving what they compute out of them (step 5) ends that; add each to `compiled.test.ts` as it moves.
- **Rule (user, 23 Dec 2026): exactly the same functionality.** The user works with the desktop app every day. After every step of the separation: all the checks (types, lint, engine, UI and browser tests, speed budgets), then the app looked at. A step only moves code; a change in what the app does is another commit. What a view computes gets a test before it moves, so the test has seen the old code pass.
- **The working version stays safe:** the branch `desktop-stable` marks the version the user runs and said works: v0.1.0, commit `6a4857c` (23 Dec 2026). Its installer is on GitHub (Releases), and kept outside the repository's build folder, which the next build overwrites. Move the mark only once the user says a newer one works.
- **For a native UI**, the app and engine must be callable from Rust or C. The options are to embed a JS engine (QuickJS, or V8 through deno_core), to run the TS app headless and talk over IPC, or to port the engine and app to Rust over time. Decide once the experiments show which UI is worth it; the layering is needed in every case.

## Native UI experiments (user wish, 12 Dec 2026)

A native desktop UI instead of the webview, to see whether it is faster, denser and closer to raddbg, File Pilot and Blick. Two passes are done in `shed-native`, its own repository (raddbg's layers, GPUI, Clay; the numbers are in its README). The next one waits for the app layer. Rules: outside the app, one view at a time with real plan data, and the cost of a second UI is part of the verdict. SDL isn't approved for download yet.
- **What the user wants from it (23 Dec 2026):** exactly the same functionality, a really snappy UI, a very light executable, and then maybe things only a native app can do. It never replaces the app in use until it does everything that one does: it lives on a branch (or in `shed-native`), installs beside it under its own name, and never opens the user's plan file for writing while it is an experiment.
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
- **A phone UI from the panels** (user, 17 Dec 2026; question 8): the desktop UI with parameters, its panels as sheets from the bottom, so `web` could follow `main` again.
- **App icons** (Tauri's defaults today; needs a design) and a **content security policy** (`csp: null` today; needs a try in the real desktop app).
- **Shipping:** the first installer is out: [v0.1.0](https://github.com/rochaenrique/shed/releases/tag/v0.1.0), a pre-release for 64-bit Windows, built by hand, unsigned (23 Dec 2026); then [v0.1.1](https://github.com/rochaenrique/shed/releases/tag/v0.1.1) the same day, as it (the fast next row, and the plan that could fail to be made). Left: installers built by CI on a tag (the native solver needs the HiGHS libs there; without them the build is WASM only); Tauri's updater; signing.
- **Tests later:** the desktop app by WebDriver; sync against a local Postgres; the profiler's timings as a check with wide budgets.

## A landing page (user wish, 5 Dec 2026)

A public page for people who don't know shed yet, on the hosted site:
- **What it is** in a line and a picture: a planner that decides how many hours go to which task each day, around your calendar, and re-plans as things happen.
- **Download:**
  - The desktop app: a download button for the latest Windows installer (macOS and Linux when they exist), with its version, size and date, and what to expect on first run (SmartScreen's "More info → Run anyway" while the build is unsigned; installs for your user only, no admin).
  - The installers come from GitHub Releases (built by CI on a tag), so the page always links the latest one (GitHub's "latest" link skips pre-releases, and v0.1.0 is one: link it by its tag until a full release exists); later, Tauri's updater keeps installed apps current.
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
- **Two-way calendar sync, multi-user or sharing, a rules engine for tags.** (Small teams may come back after List days: see there.)
