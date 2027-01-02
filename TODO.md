# TODO

Only open work. What was built, and why, is in DESIGN.md and the git history. The records of finished rounds, measurements included, were here until 22 Dec 2026: `git show 074aed0:TODO.md`.

## The rule features are judged by

shed answers **how many hours go to which task on each day**. The solver (L1) sees whole days and amounts of time; clock times matter when building each day's free time and when placing sessions in a day (L2). A feature that lives in compile, L2 or the UI fits. One that makes the solver take a new kind of decision needs a strong reason, and stays linear with no binary per occurrence.

These came from one person's plan. Before adding UI, check each against "would most users want this?".

---

## Where things stand (22 Dec 2026)

### Built, waiting for the user's test
Tick what works; what doesn't goes to "Small and clear".

- [ ] **The drawings of progress** (DESIGN §8.11; 2 Jan 2027): a project's panel has "Pick a picture": the car, the man in the clock, the moon over the lake, the sundial, the samaúma and the fig, any at random, or none. The day's is picked in the menu on the picture's line, or is a different one each day. Touch what is in them; press beside it and it opens large, where it plays from the start. Taken, say if it's wrong: with all hours done the ending still waits for the project to be marked done; only one picture moves at a time, and it stands still when nothing happens to it for 15 s and no timer runs on it. Untested: a finger on a wheel or on the boat, the desktop window.
- [ ] **The Selected view, "The mix"** (DESIGN §8.1; 2 Jan 2027): one look for a task, a project, a reminder, an event and a marker. Five buttons that never move, grey with the reason when they can't be used; the ring sets how far a task is when it has no checklist; no "More settings" any more. Taken: reminders leave out what means nothing for them (sessions, priority, finish early, essential); an event can be edited and deleted from Today.
- [ ] **Review in four parts, with the bar** (2 Jan 2027): To decide, What's ahead, What happened and Habits, each with its colour. Four pieces on top fill as you go down, and each opens its sections.
- [ ] **Today without the box under the list** (2 Jan 2027): one line says what is done, ahead and planned. "Now", "Next" and the day as a bar are gone from it; the bar is still in Focus, and the Week has the day to drag in.
- [ ] **"Leave at…", one day only** (2 Jan 2027): use it for a while, then say whether it should be able to be for every time.
- [ ] **The timer: how long ago, and when it ends** (DESIGN §8.10; 1 Jan 2027): for two minutes after Start the card asks "Began earlier?", with 5, 10, 15 and 30 minutes ago in one press; then that goes by itself. "Set it right" has the same four beside its field, also for a stop or a break. "Ends at 10:30" is always on the card, and on hover in the small window. Taken: it is the end of this task's time, never the day's; starting is the same one press as before.
- [ ] **Several rows at once** (DESIGN §8.1, §8.9; 1 Jan 2027): in Events, Markers & changes, Routines and Archived, and in a List day: Shift+click or Shift+arrows (Alt+Shift+arrows while in the search box) pick a run, Ctrl+click or Ctrl+Shift+Space one more, Esc goes back to one. In the lists, Enter shows the fields they share, and while searching "Pick all" takes everything found. In a List day a bar under the list has deadline, length, priority, move, backlog, finish and delete. One Undo for all. Taken: with one row picked nothing looks different; a new search drops what was picked; a Timeline day stays as it was, as Shift draws a time range there.
- [ ] **Work for an exam** (DESIGN §3.13; 1 Jan 2027): Today says which coming exam has no work, with *Link tasks…* and *Needs none*; the exam's own editor lists its work. You link tasks you have; none is made. Taken: a linked task is due the day before and moves with the exam, **in place of any deadline it had**; a task of the exam's project already due by then counts, so nothing is said; unlinking keeps the date. Settings, "Remind me of exams with no work linked", on by default.
- [ ] **The first task of a List day, and the selection** (DESIGN §8.9; 1 Jan 2027): the first task has a heading, "First · why", and a little room under it, with no green of its own: a background only ever says how far a task is. The selected row has one thin blue line, in a List day and in a Timeline day, where the block on now keeps a green border and "28m left" but no green background.
- [ ] **Finding in Review** (DESIGN §8.5; 1 Jan 2027): the box at the top of Review (Ctrl+F goes to it) finds a section by its name or a word like it ("stale", "heatmap", "habits") and a task, project or event in any section, its rows open on it; the rest leaves the screen. Enter: the next match, or the keys on the only one; ↓ puts the keys on it; Esc empties it. Every section has a command.
- [ ] **Going stale** (DESIGN §3.14; 31 Dec 2026): in Review, or Ctrl+K, "Review: going stale": the open tasks with no edit and no time logged for 15 days, each with Archive, Keep and Done; a line under the summary says how many. Settings, "List untouched tasks", has the days, or never. Taken: "Archive" drops it first (Undo brings it back whole); a part of a project has "Drop", as it leaves with its project; the backlog, what repeats, reminders and what starts or is fixed on a day to come aren't listed; skipping a task doesn't count as touching it.
- [ ] **Review, the rest** (DESIGN §8.5; 31 Dec 2026): under what was there, eight more sections: when there is time ahead, when the work happens (squares by weekday and time), what holds work up, where more time could come from, how the routine holds, what gets done and what gets skipped, estimates and pace, keeping the plan up. Each has a command ("Review: …") and rows that open what is behind them; assistants get the same numbers. Adding a task like one you finished says what that one took. Taken: "what gets skipped" says nothing before 15 days with an accepted plan, so pick "Last 4 weeks"; the pace is that of the last two weeks.
- [ ] **The small ones** (31 Dec 2026). *Quick add* (Ctrl+K, Ctrl+Enter): it stays open for the next task; × on any value takes its words out; "this evening", "for 3 days", "about 1h-2h", "after class", "para el viernes"; with nothing typed, "Like" has your last five tasks; bigger buttons on a touch screen. *Dates* of events, markers and changes take a name ("day before Exam") and say they won't follow it. *Another room for one day*: click the class in Calendar, "this one" or "from here on". *Pick a time*: a length for each pick. *Ctrl+K lines*: "no class next friday", "in 3 days". *Weekly routine*: after dragging a new time you type its name at once; Enter adds, Esc drops. *Tasks*: a long name takes a second line. *Tour*: a step for the lists. Fixed on the way: at phone width a fifth tab made every view wider than the screen. "Dragging a flight did nothing" was no bug: only planned work can be dragged, an event is moved by clicking it, "Another day".
- **Leave at…, one day** (2 Jan 2027; "Going home, or not, on one day" of [the small planner ideas](docs/small-planner-ideas.md)): on a commute's row in Today, when you leave or set off that day only; on an event with time before the next one away, **Go home** and back out. Work that needs that place goes in the stay. Also `>leave uni at 18:00 Fri` in the palette. **To decide after use:** whether it should also be possible for every week ("on Tuesdays I stay until 18:00"). DESIGN.md, "A trip at another time, one day".
- **The assistant's tools** (31 Dec 2026): start, switch, pause and stop the timer or a pomodoro, also with the app closed (`timer.json` beside the plans); switch a day to a list with its hours and back; the day's lines in percent; a project with hours of its own found by its id. Taken: the percent is always given. Try: "start the timer on …" in Claude Code with the app open: it should show running at once. Restart Claude Code first, so it has the new tools.
- **The small window can be sized** (31 Dec 2026): drag any edge or corner, from 160 × 48 to 640 × 400; it opens again as you left it, and "Usual size" in Desktop settings or Ctrl+K gives 312 × 84 back. Small, the number alone; taller, a larger number and what comes next. Taken: the number grows with the window. Look at it on the real desktop: only its page was tested, in a browser.
- [ ] **"Free" means one thing** (31 Dec 2026): **work time** is when shed may plan ("Paint work time" and "Shade: work time" in the Weekly routine, "outside your work time" on a block); **nothing planned** is the part of it no task has ("3h with nothing planned now" in Today, the hours ahead in Review); **free** is only what you can take off with every deadline still met (the status bar, Review's rooms). The typical week's brush is "Work time" / "Not work time" where it said Available / Busy. Searching "free time" in Ctrl+K still finds the same commands. Taken: only the texts changed; the daily limit is still "work at most".
- [ ] **Find a shortcut by pressing it** (31 Dec 2026): in Keyboard shortcuts, **Press keys** beside the search (or Ctrl+K, "Find a shortcut by pressing it"). Press a key or several one after another, and the list shows what they do: exactly those keys first, then longer ones that begin with them, then ones that have them inside. Nothing you press runs. "Nothing uses Ctrl+J" when they're free. Esc stops, × clears. Keys the browser or Windows keeps (Ctrl+W, Alt+Tab) don't get here: type those.
- [ ] **How far tasks are in percent, on Timeline days too** (31 Dec 2026): the % button by the day's title. A block then says "50% → 75%" (where its task is, and where this block takes it), with the hours on hover; the next block starts where that one ends, and one checked in says where the task is. Also in Focus and Peek, by the same switch as on List days.
- [ ] **The whole day on the timer** (31 Dec 2026): the large number of the timer's card, and of the small window, has four things to show: what's left of this task, the time worked on it, what's left of the day, the time worked today. Press the number to go round; the words beside it say which it is. It begins as "this task, left" in both, so the card counts down now where it counted up. Also in Settings ("The timer's large number") and Ctrl+K. Taken: one choice for the card and the small window; over the day's hours it goes on as "over today's hours"; on a Timeline day the day's number is Today's "ahead", which goes down as blocks end, and Today's "done" now counts the timer's time too. The setting moved from Desktop settings to Settings.
- [ ] **The timer set right while it runs** (31 Dec 2026): press **Set it right** on the timer's card. −15m, −5m, +5m, +15m in one press, or say what happened: "I began at 9:50", "I had a break" from and to, "I stopped at 10:40", and while paused "I went on at 11:05"; each takes a clock time or how long ago (20m), and says what it will change before you keep it. Ctrl+Z takes it back. The small window has a button that opens it. In Ctrl+K: "Timer: 5 minutes more", "Timer: I had a break…" and the others. Taken: the time goes to, or comes from, the task that was on at that moment; the question after two hours without a press stays as it was; a start inside time already logged is refused.
- [ ] **What a task waits for, as a table** (31 Dec 2026): in a task's panel, under More settings: one row each. Click, Shift+click, Ctrl+click or Shift+arrows pick rows; type 50% or 2h on one and it goes to all the picked ones, with one Undo. Delete stops waiting for them. In Ctrl+K: "Waits for: …". Taken: just typing a number starts it; a task shorter than what you typed is waited for whole, and its row says so.
- [ ] **Settings: wider, and each one found by searching** (31 Dec 2026): "Plan settings" is now **Settings**, in two columns, with this device's settings in it too (what is shown, timer, animations) and links to those with a place of their own. Desktop settings is twice as wide. Both have a search at the top. In Ctrl+K, type a setting's name and Enter goes to it, with the keys on it and a ring around it. Taken: it goes there and doesn't switch it; Desktop settings stays a window of its own for the tray; what depends on another setting is always shown, fainter.
- [ ] **The letters that match, lit up in every search** (31 Dec 2026): Ctrl+K (tasks, commands, events), every task and project picker, the tree, the lists of events, markers and routines, a date's names, Keyboard shortcuts, and Ctrl+F in each view. Taken: a close spelling lights the whole word it was taken for ("calc" lights "Calendar"); a row found by a hidden keyword has nothing lit; a task found by its project has the project's letters lit. In Tasks the whole name is no longer blue, only its letters.
- [ ] **How much of a task another waits for, in the Graph** (31 Dec 2026): an arrow that waits for only part has a line of its own look, with "50%" or "2h" on it; the hover says it in words. The first click on an arrow now picks it.
- [ ] **Folding groups in Tasks** (31 Dec 2026): C folds or opens the group you're on, or all the selected ones; Shift+C all of them; Left and Right on several selected rows too. The Graph keeps its own folding (Space).
- [ ] **Removing a place** (31 Dec 2026): with home gone, the next place is home. When events, tasks or projects have the place, it asks first, with how many, and they are left with none; Undo brings it all back. A new name for a place now also reaches tasks, projects and routines.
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

## Odd minutes, in the whole system (user, 1 Jan 2027)

**The ask:** timed work never ends on a quarter hour. Those minutes left or over add up, so always rounding up isn't the best answer.

**Decided (user, 1 Jan 2027):** minutes left over go to the next task. Rounding is always by itself and runs through the day, not only at its end: 8 minutes early on one task and 8 over on another leave no gap and no odd minutes. A day is over at midnight. Timeline days follow the same rule.

**Built, waiting for the user's test** (1 Jan 2027; DESIGN §8.9, `whole-quarters.ts`): minutes are added up first and rounded once. Finished tasks were right already; what was wrong were tasks left open with a few minutes, which were planned nowhere (up to 2h10 in a made-up week). Measured after it, over weeks of ten tasks a day: what shed plans is at most 13 minutes off the real sum.

**5-minute steps** (measured on 7 plans): the solver is as fast, and every plan came out with the same amount left out, but about 300 lines of the app know quarters and lists would show times like 35m. Not needed for this (proposed: leave it).

**Left:** on a Timeline day a block still begins on the quarter (finish at 9:37, the next is at 9:45), which can say about 15 minutes too much a little early in a full week. To decide: whether that matters enough to change the day's layout (proposed: after some use).

---

## Simpler: less text and fewer buttons in the whole app (user, 1 Jan 2027; important, to interview)

**The ask:** it is very useful and no edge is missing, and it looks good, but there is text and there are buttons everywhere: it isn't simple. Clean up the entire app.

**Each thing said once** (user, 2 Jan 2027; later): "let's not have repetitive stuff in the UI. Let's only have things that indicate one thing at a time." First, two places:
- **A task's panel, "When"** (`task-editor.tsx`). *Blocks* lists the days and times it is planned on, and *Ahead* shows the same days again as squares. *Window* ("1 Jan – 20 Jan") repeats *Starts* and *Due*, which are right above it. Proposed: one row for the days, the squares, with the times of the day that is pressed, and *Fix a block* there; and no *Window*: its only news, "planned to finish 18 Jan", goes beside *Due*. To decide: whether the times have to be seen without pressing anything. The same for an exam's work, where *Exam* and *Due* say nearly the same.
- **The graph's panel:** the lines of text over it (how to link, the keys, what the lines mean) distract. They go behind an info button. Begun on the local branch `graph-info-button`: written and type checked; its browser and UI tests haven't been run, and it hasn't been looked at.
- Then every other view, for the same thing said twice.

**Done when:** no row of a task's panel can be worked out from another, nothing that is only said there is lost, and the graph has no text over it until it is asked for.

- **Today** (looked at in the example plan, 1 Jan 2027): one row of a List day has eight buttons, and over the list are four buttons, a sort, two switches and a line of text; Review has up to 27 sections; the bar at the bottom says seven things at once. Every one of them has a command already, so taking a button off the screen takes nothing away from the keyboard.
- **Rule that stays:** nothing is removed or hidden without asking, saying what is lost (AGENTS.md).
- **How it could go:** one view at a time, the most used first: count what is on the screen, say for each thing *always*, *on hover or selection*, *in a menu*, or *only a command*; two sketches to choose from; build; a week of use; then the next view. Explanations move to hover, or show only the first times.
- **Devil's advocate:** hover hides things from touch and from who is new; a menu adds a press to what is done twenty times a day. What is used the most must not get slower.
- **Done when**, for each view: at rest it shows at most half of the buttons and words it had, counted before and after; the five things the user does most there take no more presses than before; nothing was lost (each has a command and a place).
- **What the user said** (1 Jan 2027): *Selected task* is the one they like least: too many buttons and sections, useful settings (depends on, session settings) behind an expander, buttons of different sizes and shapes, and it changes with where you are. They want a single view for any kind of thing. *Today* has great information and too many buttons. *Review* is clear, but you can't tell where you are. On a List day's row they use start and done, and drag; up and down make no sense. The lines that explain a task are read (due, what it frees, pending). Sections with nothing to say may be hidden, if that is said. No other app to measure against.
- **Built, waiting for the user's test** (1 Jan 2027): up and down are off a List day's row (dragging, the keys and the commands stay); Review leaves out the sections with nothing to say and names them in its last line, which shows them.
- **Proposed** (1 Jan 2027): [docs/simpler.md](docs/simpler.md), with what was counted and where every control and section would go, and clickable mockups, [docs/sketches/simpler.html](docs/sketches/simpler.html): one view for everything, Review in four parts, a calmer Today. 
- **Decided** (user, 1 Jan 2027): *Selected view:* six blocks with only the rows its kind has, but not that plain look: today's panel is livelier, so merge the two. *Done* is the block when one is picked, else the whole task, with a word under it that says which. *Review:* one page (A), with harder parts like B's and something small only to find things: no sidebar that feels like a wiki. Habits show both the last 8 weeks and the chosen dates. The order is left to shed's side: the selected view, then Review with the previews, then Today.
- **Picked** (user, 2 Jan 2027) and built, waiting for the user's test (above): look 6, "The mix", for the selected view ([selected-view.html](docs/sketches/selected-view.html)); layout 2, "Bar", for Review ([review.html](docs/sketches/review.html)), with a colour for each part; the box under a Timeline day is gone from Today.
- **Left:** the rest of Today's calmer look (part C of docs/simpler.md), and then the other views.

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

**Researched** (1 Jan 2027; [docs/anki-research.md](docs/anki-research.md), with the sources and what was tried): shed can read a **copy of Anki's own file**, with no add-on, Anki open or closed. On a made-up collection the counts were Anki's own and a copy took milliseconds. The Anki-Connect add-on stays in reserve. So the only setup is choosing a deck.

**Would be, to start from:**
- Desktop only. Nothing leaves the computer, and nothing is written to Anki but what 4 below allows.
- **Writing:** the bar is the cards made since the task began.
- **Reviewing:** a short task each day; the bar is done out of done + left, and its length is the cards left at the user's own seconds a card.
- **By itself:** progress and the length of today's reviews. **Asked first:** what changes the days ahead, as what is now and what it would be.
- **In steps:** 1. a deck's counts and minutes on a task. 2. the bar fills by itself. 3. the daily review task. 4. the days ahead and new cards a day until an exam.

**Devil's advocate:** spaced repetition wants a little every day, whatever the plan says; a task of 3h due on Friday is the wrong shape for it. The better shape may be a daily task whose length follows Anki, with writing as an ordinary task before it. To talk through first.

**Done when:** someone who never set anything up picks a deck and sees its counts; they are Anki's own, open or closed (a test with a made-up collection); reviewing in Anki moves the bar with nothing pressed; a file it can't read is said and changes nothing; and nothing is written to Anki unless its option is on.

**Decided (user, 1 Jan 2027):**
1. **A deck can be put on any task, group or project.** The user's decks nearly follow the tasks: a deck for a class, in it one for each theme; in shed the project, perhaps a group "Exam", the themes, and in each theme a task to write the cards and one to review them. So a part takes the deck of what it is in unless it has its own, a deck counts with its subdecks, and what has several decks under it adds them up with no card counted twice. Offered first: the subdeck whose name is most like the task's.
2. Reviews are **one repeating task for each subject** (user, 1 Jan 2027), never a copy for each day. Proposed with it: on a day, subjects with under 15 minutes share one row.
3. Time in Anki is never logged by itself.
4. The new cards a day are always said; an option, off at first, sets them in Anki too. That is the only thing ever written there, so it can't go through the copy: it needs Anki's own add-on or Anki-Connect, and comes last.
5. Today's review task may change its length and tick itself, and **the user must see that it happened by itself**: a mark on the row that says what changed and why, and Undo.

**Checked** on a copy of the user's own collection, with permission (1 Jan 2027): every deck's counts are Anki's own. New cards have to be counted with Anki's daily limit (docs/anki-research.md).

---

## Classes, review and flashcards: a whole study routine from one sentence (user idea, 1 Jan 2027; to interview, not to build yet)

**The use case, as the user told it.** Many classes a week. After each class of a subject: review it before the next one (Tuesday's by Thursday, Thursday's by Tuesday), wherever and whenever. *This works today*, set once in Routine. Then it grows:
1. Some classes teach with slides, others are problems. How far the slides got should be kept somewhere that lasts across the classes: in the class's project, or as a bar that is the same one in every task made.
2. Flashcards too, which matter less than the review and only until the next exam (its date, or at least its week, is known). So each class makes three things: **review the class** (before the next one), **write its flashcards** (not before the next class: they may pile up), **review the flashcards**.
3. Reviewing cards is only worth it once enough are written, else it is writing them again; and then it should go on a little all the time. "Once 20% of all the cards and 50% of this week's are written, review them."
4. The cards, not the hours, are then how far it is. With Anki, how many there are and how long a review takes.

**What it is for:** most of it can nearly be made by hand today, and the hours are small, so a person may plan it in their head as well. It is worth building only if saying it is *easier than that thought*: "this class goes by flashcards, twice a week, in this app", and everything is planned properly.

**Today** (read in the code, 1 Jan 2027; not tried out as a whole):
- An event, or a rule for a kind of class in a series, makes any number of tasks each time, due by the next class or the next one of a kind in the same project (`generates`, `until: { kind }`). So "due by the next exam" should already work when the exam is an *event* of that kind in the project; an exam that is a marker isn't looked at.
- One task can wait for a part of another or of a group, in time only: "after 20% of Write flashcards" becomes hours (`afterPart`, DESIGN §3.6). Marks never move the plan, on purpose: nobody can know on what day a slide will be reached, so the planner can't place what waits for it.
- What a class makes goes into its project, not into a group of its own, so "all the flashcard writing" is nothing to wait for by itself.
- A bar carries on through the occurrences of a *repeating* task. Whether it does through what a class makes: to check.
- Weekly hours, and the counts from Anki: the first is there, the second is an idea below ("Anki").

**What is missing:** (a) waiting for what is marked, not only for time; (b) a group that what a class makes goes into; (c) two conditions at once, of everything and of this week's; (d) a bar shared by what the classes make; (e) one place to say all of it in a sentence, with what it will make shown before a yes.

**An idea for (a), to argue about:** the wait stays in time for the planner (20% of the writing's hours), and the marks correct it: with 20% of the cards marked sooner it may start sooner, and with the time gone but the cards not there, shed says so and asks. Nothing waits on a day nobody can know.

**Devil's advocate:**
- Three tasks for each class, five classes, twice a week: 30 tasks a week to tick. The list could become the work. Perhaps writing is one task a subject, with a bar, that grows with each class.
- Anki decides what is due each day; shed deciding when reviewing may start could fight it. A short daily review from the first card on may simply be better, and needs no condition.
- A review that waits for the writing, when the writing is what gets put off, is a review that never happens before the exam.
- A template for one way of studying is worth little to who studies otherwise. What of it is general: "do this after every class", "this waits for enough of that".

**Could be built in steps, each useful alone:** 1. a group for what a class makes, and a bar shared by it. 2. Waiting for marks as above. 3. "Set up a class": a few questions, and everything it would make shown with its hours a week before a yes. 4. Anki.

**Done when** (to agree in the interview): a new class with review, cards and an exam is set up in under a minute without opening Routine; what it makes is shown before it is made; no class is left unreviewed before the next; and after two weeks the user hasn't taken it apart by hand.

**Interview questions** (the user answers later):
1. Take one real subject: what did you do after its last three classes, and what did you mean to do and didn't?
2. Is the trouble *remembering* to do it, *finding time* for it, or *knowing where you were*? Which costs the most today?
3. How long do a class's review and its cards take, and how many cards come of one class?
4. Writing cards: in the same sitting as the review, or another day? If it is the same, is it one task with two items? (recommended: start from one)
5. Cards that pile up: would you rather see five tasks, one a class, or one task "Flashcards of Calculus, 3 classes to go"? (recommended: one)
6. What goes wrong if you begin reviewing with too few cards? Where does 20% come from, and 50% of the week's? Would "after the first two classes' cards" do? (recommended: one simple condition)
7. Should reviewing cards be a little every day whatever is planned, or a weekly amount shed places? (recommended: daily and short, as Anki wants)
8. When the writing falls behind and the exam comes near, what goes first: writing what is missing, or reviewing what there is? From how many days before?
9. Classes of problems: do they make cards too, or a task of exercises?
10. An exam covers which classes? All since the last exam, or chosen?
11. Where should "I stopped at slide 30" be: in the project, or the same bar in each task made? (recommended: in the project, shown in each)
12. Which of it would you use *without* Anki linked?
13. Where would you look for it: in the class's panel, in Ctrl+K ("Set up a class"), or as a sentence to an assistant?
14. What would make you turn it off after a week?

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

**Decided (user, 1 Jan 2027):**
1. One line at the top of Today, gone once it is opened or closed.
2. A new day starts the first time shed is opened after 04:00; a setting changes the hour.
3. In it, to adjust after using it: the hours and the first tasks; whether the day can be taken off; what was left from yesterday; the next deadline or exam.
4. It is part of Review, which is arranged again first: **a few clearly separate parts with their sections inside**, so that it isn't one long page.
5. The week has one too. The month doesn't for now.

**Next:** the user picks one of the five layouts of Review ([docs/sketches/review.html](docs/sketches/review.html)), then the previews are built on top of it.

---

## Selecting and editing many at once, like a table (user idea, 31 Dec 2026)

**The ask:** in the whole app, select several things and edit them together; selecting and editing should work the same everywhere, row and table based.

**Where it fits** (1 Jan 2027, view by view, from the code): [docs/rows-everywhere.md](docs/rows-everywhere.md).

**Built:** what a task waits for, as a table (31 Dec 2026); the lists of events, markers, routines and archived work, and a List day (1 Jan 2027, above; to be tried). Picking is shared, `logic/row-pick.ts`.

**Next, after using it for a while:** 1. Review's Inbox, Backlog, Going stale and Done, the same way. 2. Sorting the lists and Review's tables by a column. 3. One query for markers, routines and the archive, as events have. 4. Places and colour rules on the shared list.

**To decide:** whether days and hours can be given to several events at once (recommended: after some use; a category, project and place are there now).

---

## Progress animations (user idea, 25 Dec 2026)

**The ask:** things that are cool to have: animated 3D objects that show progress. A **tree** that grows with the work done (a day, or the whole plan to its deadline). A **car** for a project, that drives away when it's finished. A modern **clock**, also for the timer. Per project and maybe per day: in the app, in Focus, in Peek, and on the desktop in a window of its own, always there, see-through, or in the background. In the web app it must not become another view like Focus.

**The car is built** (26 Dec 2026, DESIGN §8.11): behind Focus, in Pomodoro and the project's panel, and large, to look and walk around.

**Five drawings are built** (2 Jan 2027, DESIGN §8.11): the man, the moon, the sundial, the samaúma and the fig, for a project or for the day.

**Decided (user, 26 Dec 2026), for the car and to start from for the others:**
- The look is light pencil and marker on dark paper, in 3D, more like a sketch and less like a cartoon: number 6 of [docs/sketches/car-styles.html](docs/sketches/car-styles.html). A look is picked on one scene before the whole animation is drawn.
- A step plays once when the hours reach it, then it idles until the next; the end plays when the project is marked done, not at 100% of its hours.
- Work goes on only while the timer runs; otherwise it's a break, with the lamps dimmed.
- In Focus it is a big backdrop, part of the app, that gets out of the way of what you use, with a way to turn it off; not in Today (user, 27 Dec 2026).
- The camera drifts slowly by itself. Looking around always works, walking is behind a button.

**Sketches:** the car's in order are [car.html](docs/sketches/car.html), [car-styles.html](docs/sketches/car-styles.html), [car-3d.html](docs/sketches/car-3d.html) and [car-story-3d.html](docs/sketches/car-story-3d.html), all drawn in code with no library. The clocks and the tree, one scene each, to pick a look from (1 Jan 2027): [clocks-and-tree.html](docs/sketches/clocks-and-tree.html). Three proposals for each, after the user's answers (1 Jan 2027): [clocks-and-tree-proposals.html](docs/sketches/clocks-and-tree-proposals.html). The first of all, [totems.html](docs/sketches/totems.html) (25 Dec 2026), has all four moving with one slider, and its look was rejected: don't build from it.

**Left, in the order proposed:**
1. **Endings for the trees** (user, 2 Jan 2027: yes; later, with 6): all hours done and marked done look nearly the same on the fig and the samaúma. Marked done, every firefly lights and the figs ripen on the fig (in their own colour, not the project's: see 6); on the samaúma all pods open and the fluff drifts over the water. **Done when** each plays once when the project is marked done, and its last picture is clearly another than the one at all hours done.
2. **In Peek and in a window of its own on the desktop:** see-through with no frame, always on top or under the other windows, moved by dragging, that clicks can go through. Tauri has the parts; clicks through it and the wallpaper layer are to be tried on Windows first. To decide: what it does under a full-screen app.
3. **What finishes stays:** done projects' cars in a garage, days' trees as a row in Review: a year of work as a forest.
4. **On the phone** (the `web` branch): not ported. Proposed: small in the header of the day, and pressed, the whole screen.

5. **Two more trees: a goiaba and a mango** (user, 2 Jan 2027; later). As the samaúma and the fig: each a place of its own, growing with the hours and bearing its fruit (guavas, mangoes). **Done when** both can be picked where the others are, at the same quality and the same low cost.
6. **How each drawing wears its project's colour** (picked by the user, 2 Jan 2027; later). Today all five keep their own colours. The numbers are the styles in [colours.html](docs/sketches/colours.html), where most looked like too much: the rule for all is **subtle, in small details, and what glows comes and goes** instead of being there all the time.
   - **The man:** none of the styles as drawn; the cloth in the colour (5) looks odd. Instead: the thin lines inside his body, so he looks a bit more like a robot; a few details on the gears; maybe a soft glow on the writing and on the big outer circle and square.
   - **The moon:** the northern lights (5), coming and going, and the lantern (6). Small flashes of the colour on the water now and then, where it moves, never the whole water. The moon and the sky keep their colours. Reddish projects get the secret eclipse.
   - **The sundial:** the hours worked (1) and the drawing on the plate (3), kept clean. The user likes the other styles too.
   - **The samaúma:** not the leaves (1), far too colourful. The flowers (3), the birds and lilies (5), and a very subtle low light (4) that comes and goes.
   - **The fig:** not the leaves (1), and not the figs (3), which look odd. The flowers in the forest (5), with more of them, as they are barely noticeable now; and a very light mist (4), only near the tree, that comes and goes. Nothing more.
   - **Done when:** each drawing shows its project's colour as above, in all eight colours and in a reddish one; the day's picture, which has no project, keeps its own colours; and no drawing costs more than before.
   - **Agreed** (user, 2 Jan 2027): the sundial starts with 1 and 3 only, and there are new sketches of the man and the fig to look at before they are built.
7. **A setting to keep the picture still** (user, 2 Jan 2027; later). The car and the person in its garage keep moving while nothing happens, at about 14% of one core for as long as they are seen; the drawings already stand still (under 1%). The user likes the car moving, so that stays the default. To build: one setting for the whole app, off at first, that freezes the picture while it rests; with a palette command. **Done when** with it on, the car at rest takes under 1% of one core and still plays its steps and its end.

**When to build 1, 6 and 7** (user, 2 Jan 2027): not yet, as the drawings are heavy. First [how heavy the whole app is](#how-heavy-the-whole-app-is-user-2-jan-2027-after-the-regular-features).

**Decided** (user, 2 Jan 2027): the man, the moon, the sundial, the samaúma and the fig go into the app, the golden ipê doesn't. Each project picks its own; the day has one that is picked, or a different one each day.

**Done when:** they show in Peek too, and `npm run perf:check` and opening the app are as before.

**From other apps:** Forest and Flora grow a tree and kill it when you leave; Focus Friend's bean loses its knitting. Proposed for shed: nothing ever dies, as a late day is replanned and not punished.

---

## How heavy the whole app is (user, 2 Jan 2027; after the regular features)

**The ask:** a general check of the performance of the entire app, above all of the drawings: they mustn't "burn the CPU at all", and the app should be light in general, with really low memory and really low overhead. If the drawings are heavy, they can go to a lower-level renderer, as they are quite simple drawings even with their animations.

**How it is today:** `npm run perf:check` keeps the engine's speed and how long a key takes to show; nothing measures the processor or the memory of the app at rest. One progress picture moves at a time, in a worker of its own, and only while the timer runs on it, something logged plays or a pointer was just on it; a window behind others stands still (`src/lib/pictures.ts`, `src/lib/drawings/client.ts`).

**To do:** (1) measure, in the built app and in the installed one: processor and memory at rest, with Focus and a picture behind it, with the timer running, with the window behind others and hidden, for each picture, and after a day open; the size of what is loaded when it opens. (2) Write budgets and a script that checks them, beside `perf:check`. (3) Fix what is over them, the heaviest first; for the drawings: fewer pictures a second, fewer and smaller canvases, and WebGL (or WebGPU) where drawing in 2D is what costs.

**Done when:** the numbers are in DESIGN.md with their budgets, the check fails when one is broken, and at rest the app takes next to no processor time (proposed: under 1% of one core with no picture moving, under 5% with one, under 300 MB in all).

**To decide:** the budgets, once the first numbers are there.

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

Nothing open. What doesn't work in the list above comes here.

---

## Work for an exam: what was left for later (user, 22 Dec 2026)

The link and the honest free time are built (DESIGN §3.13). Ideas not built:
- ~~"Add work for this" on the exam~~: no; you link tasks you have (user, 1 Jan 2027; built, above).
- "Doesn't fit before Exam: 2h over" when a task is added or grows.
- An exam made by changing one date of a class isn't reminded of, and has no list of its work.
- "Needs none" isn't written in the plan as text, so loading the text forgets it.
- Exams as milestones in the graph; a table per deadline in Review.

## Review as insight: what is left (user wish, 14 Dec 2026)

All the questions first asked are answered in Review (DESIGN §8.5, the last eight on 31 Dec 2026). Left out while building, none of it needed by the rest:

- **Commutes against what was logged around them**, and reminders ticked late (their streaks are in Review already).
- **"At most N hours of work" as a place to find time:** what such a limit costs isn't worked out apart from the rest.
- **The part of each day's plan that was done, as a line.** The numbers by day are in "How much of the plan was kept".
- **Fewer tables:** eight sections is a lot. To decide after some use: fold them, or keep only those with something to say (see "Simpler").

## Pomodoro: later ideas (user wish, 14 Dec 2026)

Built 23 Dec 2026 (DESIGN §8.6). Left, none of it asked for yet: a "tire factor" (breaks get longer as the day goes on); a sound at each switch; breaks that line up with events.
- **Cooler timers in the small window** (user idea, 31 Dec 2026): a graphic beside or instead of the number when it is large enough: the ring of "Progress you mark yourself", the tomato, the clock and the car of "Progress animations". Taken: picked by hand, once there is more than one.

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

**Cleaned up, agreed (user, 1 Jan 2027):** what each idea under "Reserve days" and "Smaller model items" is for, and what is kept: [docs/small-planner-ideas.md](docs/small-planner-ideas.md). To build, in this order: 1. calendar import (**built** 1 Jan 2027, waiting for the user's test with a real calendar file; DESIGN has the rules. Left: saying which events are gone from a newer file); 2. one choice for the trip home on a day; 3. cancelling what falls outside a changed day, and the kind of one class; 4. "Use Sunday" offered when something doesn't fit. The rest waits or is dropped, as the page says, whatever the lists below have.

### Reserve days
- **Spec:** weekdays (or dates) marked **reserve**: their hours count as available but cost something to use, so work only lands there when the rest of the week can't absorb it. Optional cap ("at most 2h"). Hatched on the timeline; the explanation says when reserve time was used and why.
- **Plan:** `capacity.reserve: { weekdays, dates?, maxHours? }`; a per-quantum cost on those days, above pace deviation and below shortfall; pace targets skip reserve days; a toggle per weekday in the week editor.
- **Watch:** say in the UI how it differs from `buffer` (buffer = less time every day, reserve = time used only when needed).

### Smaller model items
- **Event variants, chosen by hand** (outdoor ride 2h + buffers vs indoor 1h15): a default variant, a date-range rule ("Dec–Feb: indoor"), a per-day switch. Never chosen by the solver.
- **Arrive at / leave at** on a date (landing at 14:00): the day's free time starts or ends then, and events outside it are cancelled.
- **Events:** repeating across days (a night shift every week); a time zone of their own (a flight leaves at 19:30 Rio time and lands at 10:15 Madrid time; compile converts it, ICS writes `TZID`).
- **ICS import:** built (1 Jan 2027, above). **Left:** holiday calendars (national, university) that cancel classes; now a whole day comes in as a marker or a day off.
- **One-off kind change** on a single class (this Friday is theory): text-only today. With it, a replaced class as a "test" kind, and rules that say "flashcards until 2 days before the exam".
- **Places and travel:** tasks with a place, or done on the way; another start-of-day place; commutes in the calendar export; choosing the commute rule; commutes for tasks planned at a place without a set time.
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
- **A phone UI from the panels:** a section of its own, below.
- **App icons** (Tauri's defaults today; needs a design) and a **content security policy** (`csp: null` today; needs a try in the real desktop app).
- **Shipping:** the first installer is out: [v0.1.0](https://github.com/rochaenrique/shed/releases/tag/v0.1.0), a pre-release for 64-bit Windows, built by hand, unsigned (23 Dec 2026); then [v0.1.1](https://github.com/rochaenrique/shed/releases/tag/v0.1.1) the same day, as it (the fast next row, and the plan that could fail to be made). Left: installers built by CI on a tag (the native solver needs the HiGHS libs there; without them the build is WASM only); Tauri's updater; signing.
- **Tests later:** the desktop app by WebDriver; sync against a local Postgres; the profiler's timings as a check with wide budgets.

## The phone: a UI of its own from the desktop's (user, 2 Jan 2027; to start later, with the simpler UI)

**The ask:** a phone UI that is more complete, made from the desktop app with parameters instead of an older UI ported by hand. For now only: **Today** (List days and Timeline days), **Focus** and **Tasks**. Everything larger and easier to press, the tabs above all. The web version is updated from the same code.

**How it is today** (checked 2 Jan 2027): the live phone version is the `web` branch, from 25 Dec. On `main`, a window under 1024 px already shows one panel, with the layout's views as its tabs and no dragging (`narrow` in `planner.tsx` and `dock.tsx`). So the parameter exists; what is missing is a layout made for it, sizes for a finger, and the web's own account and sync parts brought together with `main`.

**How panels work on it:**
- **The default:** one panel. What you open becomes a tab in it, and nothing can be split. Large tab buttons.
- **To try first:** two panels, split one way only, when a second thing is opened (a task beside the list). Try it at 360, 390 and 430 px wide and with the phone turned, side by side and one over the other: on a 390 px screen, side by side leaves 195 px each. If it is too small, there are no splits at all on a phone.
- The desktop's dock takes this as parameters: which views there are, whether it can split and which way, and how large things are. The desktop stays as it is.

**In steps:** 1. sketches of Today, Focus and Tasks at phone size, with one panel and with two, to pick from. 2. The parameters in the dock, and the larger sizes. 3. The three views, with what needs hover or a right click reached by a press. 4. `web` follows `main` again, looked at on a preview before it goes live.

**Done when:** at 360 px wide nothing scrolls sideways in the three views; every button is at least 44 px to press; adding a task, doing it with the timer, marking it done and moving it need no keyboard, hover or right click; a plan synced from the desktop comes back unchanged; and the desktop's tests and pictures are as before.

**To decide:** 1. What the other views do on a phone (Review, Calendar, Routine, the graph): left out at first (proposed), or opened as they are. 2. Whether the tabs are at the bottom, near the thumb (proposed), or on top. 3. Whether the drawings are on the phone: after [how heavy the whole app is](#how-heavy-the-whole-app-is-user-2-jan-2027-after-the-regular-features) (proposed).

### In the app stores: how hard it is (researched 2 Jan 2027)

**In short:** the code is the smaller part. Android is well within reach; the iPhone costs money every year, needs a Mac (rented is enough) and has a review that may say no. Both wait for the phone UI: a small desktop UI in a store app would be refused, or not used. Until then the web version can be put on the home screen and works offline.

| Way | What it takes | What it costs |
|---|---|---|
| **The web app on the home screen** | Nothing new | Nothing |
| **Android, the web app wrapped** ([Bubblewrap or PWABuilder](https://developers.google.com/codelabs/pwa-in-play)) | The least work: a package that opens the site, and one file on the site that says both are ours | The Play account |
| **Android, with Tauri** (proposed) | The same UI inside the app. The desktop-only parts are left out of that build: the tray, global shortcuts, starting with Windows, the small windows, watching files. [Notifications can be scheduled](https://v2.tauri.app/plugin/notification/), on phones only | The Play account, a one-time 25 dollars |
| **iPhone, with Tauri** (proposed, after Android) | As above, plus signing. Tauri needs [a Mac with Xcode](https://v2.tauri.app/distribute/app-store/); GitHub's Macs are [free for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | 99 dollars a year |

- **Google Play:** a personal account made after 13 Nov 2023 has to run [a closed test with 12 people for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465) before the app can be public. Finding the 12 is the hard part.
- **Android without the store:** in Brazil, since 30 Sep 2026, an app has to come from [a verified developer](https://developer.android.com/developer-verification/guides) to install the usual way. A free account for personal use covers up to 20 devices: enough to try it for real before the store.
- **The App Store's review:** Apple refuses what feels like [a website in an app](https://developer.apple.com/app-store/review/guidelines/) (4.2), and developers report it also for apps with some native parts. In shed's favour: it works offline, plans on the phone itself, and could have notifications and a widget. An app where accounts are made must let you [delete the account in it](https://developer.apple.com/support/offering-account-deletion-in-your-app): shed has that in Sync. Uploads have to be [built with Xcode 26 or later](https://developer.apple.com/news/upcoming-requirements/).
- **What is different in a phone app:** the system stops a page in the background, so the timer's end has to be a notification set beforehand; the solver is the browser's one (HiGHS as WASM), whose speed on a real phone hasn't been measured; no Peek, capture window, plan files or MCP server.
- **Needed for both:** a privacy policy, icons, store pictures, a test on a real phone.
- **Not checked:** the 25 and 99 dollars on Google's and Apple's own pages; what the encrypted sync means for Apple's export questions.

**In steps:** 1. the phone UI above. 2. An Android build from `src-tauri`, on the user's own phone. 3. Google Play, with the closed test. 4. The iPhone, first in TestFlight. **Done when** (step 2): shed is installed on a real phone, opens with no connection, plans, runs the timer and tells when it is over with the app closed.

**To decide:** which phone the user has, which goes first; whether being in the stores is worth it, or an app for the user alone is enough (proposed: step 2 first, then decide).

## A landing page (user wish, 5 Dec 2026)

**Not a priority** (user, 1 Jan 2027): there is one elsewhere. Left here for later.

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
