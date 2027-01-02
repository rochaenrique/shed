# Simpler views: what there is, and what it could be

1 January 2027. Proposals to choose from, nothing is built. The mockups: [sketches/simpler.html](sketches/simpler.html) (open it in a browser; everything can be pressed, and the width can be changed).

## What you said, and the answer to each

| You said | Here |
|---|---|
| Today: buttons everywhere, but the information is great and nothing goes unnoticed | At rest a row has two buttons, done and start. Nothing that is *said* goes: why a task is there, when it's due, what it frees, what it waits for |
| Review is clear, but you can't tell where you are or what you're reading | Four parts instead of 27 sections in a row, and a line on top that always says part, section and days |
| The selected task has too many buttons and sections | One row of actions; *Finish* and *Delete* there once instead of twice |
| Useful settings are behind a dropdown (depends on, session settings) | No expanders. All of them are in sight, and it still takes less height than today with everything open |
| Buttons of different sizes and shapes, one after the other | Every setting is the same row: name, value, where the value comes from. One height |
| The view changes where you are (with a block, when it's finished, for another task) | The name, the state and the actions never move. What can't be done is grey and says why |
| A single entity view | The same view for a task, event, reminder, marker and project |
| You don't use up and down, you use done and start | Done and start stay in sight; up and down go (dragging, the keys and the commands stay) |
| Hidden sections must be said | "2 sections are hidden, with nothing to say: …. Show them" at the end of each part |

## Counted

In the app at a 1500 px window, with a made-up plan. *Sizes* are different heights of buttons and fields; *shapes* are height, corners, border and letter size together. Height is the whole content, scrolled or not.

| View | Buttons | Fields | Sections | Sizes | Shapes | Height |
|---|---|---|---|---|---|---|
| Selection: a planned block | 39 | 7 | 10 | 8 | 17 | 1178 px |
| … block on now | 38 | 7 | 10 | 8 | 17 | 1143 |
| … block passed, not ticked | 36 | 7 | 10 | 8 | 17 | 1115 |
| … the same with *More settings* and *Session rules* open | 53 | 20 | 10 | 9 | 20 | 1637 |
| … block done | 33 | 7 | 10 | 8 | 17 | 1115 |
| … a List day's row | 30 | 7 | 10 | 8 | 17 | 1009 |
| … a task with no block picked | 29 | 7 | 10 | 9 | 17 | 1172 |
| … a finished task | 17 | 1 | 2 | 4 | 8 | 437 |
| … a group / a project | 19 / 19 | 3 | 5 / 6 | 8 | 14 / 15 | 671 / 634 |
| … a reminder | 21 | 6 | 3 | 5 | 13 | 741 |
| … an event on a day (from Today) | 7 | 0 | 1 | 1 | 3 | 148 |
| … an event (from Events), once / weekly | 10 / 16 | 8 | 1 | 4 / 5 | 8 / 9 | 314 |
| … a marker | 6 | 4 | 1 | 2 | 4 | 259 |
| Today, Timeline day (5 blocks, 3 events) | 40 | 2 | 8 | 6 | 11 | 1049 |
| Today, List day (2 tasks, 3 events) | 49 | 1 | 5 | 4 | 13 | 715 |
| Review, this week | 77 | 1 | 17 | 5 | 8 | 4210, 1083 words |

The proposals, in the same way:

| View | Buttons | Sizes | Height |
|---|---|---|---|
| One view, a task with every setting in sight | 41 to 47, of which 26 are the values themselves | 4 | about 1150 px at 460 px wide, 800 in two columns |
| Today (4 tasks, 3 events), pointing at nothing | 17 | 7 | 571 |
| Review's overview / one of its parts | 7 / 7 | 3 / 4 | 531 / 928, 118 / 159 words |

(The List day was counted after its rows lost up and down; with them it was 53. The mockups have less in them than a real plan: Review's numbers would be higher in the app.)

## What was found

1. **Selection is four views that share a place.** A task's panel (`task-editor.tsx`), an event's day (in `today-view.tsx`), the editors of events and of markers (`events-section.tsx`, `markers-section.tsx`). Each has its own head, buttons and order. The same event even looks different from Today (five actions, no fields) and from Events (eight fields, none of those actions).
2. **The same action is in different places.** *Finish the task* sits at 244 px and again at 1102 px for a planned block, at 274 on now, at 933 from a List day, at 1132 with no block, at 631 for a group; when it's done the same button says *Reopen*. *Delete* is twice, too. *Done* is at 107 px with a block and isn't there at all without one, or from a List day.
3. **What pushes things down:** the *This block* box comes and goes, its second line of buttons goes with a passed block, the waiting, overdue and progress lines come and go, and a long name takes a second line. That moves every setting by up to 130 px. Finishing a task takes away eight sections at once.
4. **Behind *More settings*:** waits for, starts, finish early, repeats and stops, the kind of length, priority, project, split by project. **Behind a second one in it, *Session rules*:** shortest session, most a day, spread, mixing, time of day, sitting. A deadline is in sight and what it waits for isn't, which is how the code grew and not how useful they are.
5. **Picking several tasks in Tasks** leaves Selection on the last one, with nothing that says several are picked there.
6. **Review mixes times.** *Where my time went* is about the dates you chose, *Room before deadlines* is from now on, the inbox has no dates. Nothing says which, and that is a good part of not knowing what you are reading.
7. **Events in Today have more buttons than tasks:** four or five each, in sight, for something done once in a while.

**Why the earlier try got only so far.** It was three rounds: 12 December (all details in one place, Selection), 13 December (the same block actions from every view), 22 December ("This block" and "The task" apart). Each joined *where* things show, and the last one *which* actions there are. None joined *what it looks like*: every view still draws its own panel into that place. And the 22 December split, right in itself, added a box that comes and goes on top of everything, which is the jump you feel. So the next step is one frame that is given rows, not one more box.

## The rules proposed

1. One frame for every kind of thing: head, name, state, actions, then the same six blocks in the same order.
2. Actions have fixed places: **Start, Done, Partly, Skip, Time, ⋯**. Under each is what it acts on ("block", "task", "today"). One that can't be used is grey and says why; it never goes away.
3. The name has room for two lines, always, and the state one.
4. A setting is one row of one height: name, value, and where it comes from ("the plan's", "the project's", "own"). Press the value to change it there.
5. No expander hides a setting. ⋯ has things you *do*, never things you *set*.
6. A view has one main button. Two sizes of button, and no others.
7. What is used less shows on the row you point at, select or reach by keys, over the end of its second line, so nothing moves. In a narrow panel it is one ⋯, so that the line you read stays.
8. A hidden thing is always said, with a way to show it.
9. Everything keeps its command and its key.

## A. One view for everything

- **A. Every row in its place.** All 27 rows for every kind; what doesn't apply is grey and says why. Measured: nothing moves between any two kinds or states. For a marker that is 16 grey rows.
- **B. Six blocks.** The blocks keep their place and size, and each shows only the rows its kind has. Two columns when there's room; a strip of names to jump with when there isn't. Nothing moves between states of the same kind; between kinds the blocks stay and some rows in them move up.

**Recommended: B.** What you switch between all day is blocks and tasks, where both are just as still, and a marker isn't a wall of grey.

**What you give up:** "This block" as a box of its own; the word under each button says it instead. And the explaining text inside the panel goes to hover ("never what gets cut first").

### Five looks for it

You said: B is better, but not that UI exactly; the one the app has now is more alive. So B's order and fixed places, with the lively pieces back: **[sketches/selected-view.html](sketches/selected-view.html)**. Each look for a task, an event, a reminder, a marker and a project, in each state; "Side by side" puts all six next to the panel of today.

What makes today's panel alive, and is kept in all six: the choices stay in sight with the chosen one lit; amounts are drawn (sliders, the pace chart) instead of written; the project's solid colour on near-black; the box around now, in green; the red line of now.

1. **The panel, in order.** What you have now, in B's blocks. The safest, and the closest to what you know.
2. **The cockpit.** A large ring you pull to say how far it is, light in the project's colour, and tiles with a small picture in each. The most exciting, and the longest.
3. **The week.** Its time is the picture: drag its blocks on a small week, with the hours you like and the deadline drawn in. Repeats what Week shows when the two are side by side.
4. **In words.** Sentences whose coloured words are pressed to change. The shortest and calmest; the other choices show only after a press.
5. **The path.** From what it waits for, through now, to what waits for it, each setting where in time it acts. The newest idea; Due is far down.

In all: Start, Done, Partly, Skip, Time and ⋯ keep their places, with the word under them; measured, nothing moves between the states of one thing, at 360, 460 and 900 px. The sketch leaves out some rarer rows of the table below (Only while, Sitting, Status).

**Recommended: 6, The mix**, first in the sketch: the head of 2, made low, on the rows of 1, with the day squares, the pace curve and the small graph of 2. Alive where you look and pull, and in order where you read and change; a quarter shorter than 2.

### Where each control goes

| Today | There |
|---|---|
| Path, place among its siblings, ×, Pin | The head |
| ↑, ↓, Move to… | ⋯ (and Alt+↑, Alt+↓) |
| Name | The name |
| This block: day and time, its status | The state line |
| Done, Partly…, Skip, Time…; Undo "done" | The actions; Done reads "undo" |
| +30m, −15m; Unfix | ⋯; Blocks, on the block |
| Finish, Reopen (twice today) | Status |
| Delete, Remove this one (twice today); Make it the last one, Remove this and later | ⋯, at its end |
| Pomodoro for this | ⋯ "With rests", and its key |
| "waits for this", Let it start now, Start it now | Waited for by, Waits for |
| Progress, Window, Planned with, Summed, Completed | Progress; Starts and Deadline |
| Overdue, short, Not planned, ≈ a guess | The state line, in amber |
| Exam | Exam |
| Where it ended up, Fixed blocks, Fix a block | Blocks |
| Checklist; pace (Add a bar); progress animation | Checklist; Pace; for a project, Animation |
| Planned task / Reminder | ⋯ "Make it a reminder", "Make it a task" |
| How long: hours, work days, no length; How much time (range, rate, share, content); own time | Length, one box for all of them |
| When: for me, set time, later; remind me before; pick each one | When |
| At, commutes; Only while | Where; Only while |
| Deadline, Clear, Due the day before the exam | Deadline |
| Essential; Done once it's over | Essential; Status ("done when it's over") |
| Notes, Link | Notes, Link |
| Waits for, parts of a task, Pick | Waits for |
| Starts, Finish early, Repeats, its window and names, Stops | Starts; Finish early; Repeats |
| Parts in order, Occurrences overlap | Its parts (in place of Waited for by, for a project or group) |
| Priority, Project, Split by project… | Priority; Project |
| Min session, Max per day, Spread, Mixing, Time of day, Sitting, Use default rules | Sessions: Shortest, Most a day, Spread, Mixing, Time of day, Sitting; each can go back to the plan's |
| Show in Projects, Show the series, Add a part | ⋯ |
| A reminder: how often, from when it's done or its dates, until, takes, done for today | Repeats; Until; Takes; Done |
| An event's day: Cancelled, Fix time, Other day, Replaced, Work during it, Busy again, Takes…, Edit the event | Skip; Time; ⋯; Status; Partly and Work in it; On List days; not needed (it is the event) |
| An event: title, category, place, project, once or weekly, date, times, ends on, delete | The name; the head; Where; Project; Repeats; When; ⋯ |
| An event: how far it may move, as a marker, on List days, after every, prefer after, generates tasks, gives way | May move; ⋯; On List days; Comes after; Rather after; Makes tasks; Gives way |
| A marker: title, date, kind, time, remind before, work linked to it | The name; When; Kind; Remind me; Its work |
| Show on the calendar, Find its dates | ⋯ |
| Several picked: deadline, length, priority, move, backlog, finish, delete | The same rows: a value they share, else "several"; a change goes to all of them |

## B. Review in four parts

| Part | Days | Its sections (all 27) |
|---|---|---|
| **To decide** | now | Behind and overdue · Pick a time · Inbox · Backlog · Going stale · Not planned: after the plan ends · What holds work up |
| **Ahead** | from today | Coming up · Where the hours ahead go · Pace · Room before deadlines · What if I take it off? · If events gave way · When there is time ahead · Where more time could come from |
| **How it went** | the dates you choose | Summary · Where my time went · How much of the plan was kept · By routine · Planned vs done, by area · Done · Checklist |
| **Habits** | the last 8 weeks, with the dates you choose beside them | When the work happens · How the routine holds · What gets done, and what gets skipped · Estimates and pace · Keeping the plan up |

Accept the plan goes to Ahead. Finding goes through all four, as now. Today's and the week's previews are on top of Review, and the line in Today opens them.

**What you said** (1 January 2027): one page (A) over an overview (B), but no sidebar that feels like a wiki: it is only there to find things. And the parts as hard as B's cards. Habits shows both the 8 weeks and the chosen dates.

Five layouts of that page, with the same content, to compare one by one or side by side: [sketches/review.html](sketches/review.html). `/` finds a part, a section or a task in all of them.

| Layout | The parts | How you find things and know where you are |
|---|---|---|
| **1. Edge** | Four cards with a tinted head | A small mark for each section at the right edge; they open as names when you point at them |
| **2. Bar** | A coloured line and a large name, the sections as tiles in two columns | Four pieces on top that fill as you go down; each opens its sections |
| **3. Stack** | Four coloured headers that never leave: passed ones pile up on top, the others wait at the bottom | The headers themselves, each with its answer; the one you read is lit. Each folds |
| **4. Front page** | Each begins with its answer as a headline | One line on top says where you are; pressed, it is the outline and the search |
| **5. Board** | Blocks of different width, side by side | A tiny plan of the four blocks shows what is in sight, and opens |

**Recommended: 3.** The four answers are always in sight, which is what B was good at, on one page as A, and there is no extra thing to find your way with. It costs four lines of height (152 px), the most of the five in a low panel.

## C. Today

- A row: the circle (done), the task with its line, its time, ▶ (start). On the one you point at or select: Did…, Time…, Not now, Finish.
- The head: one button, Start, which turns into the timer. Pomodoro, *Not sure yet*, *I have…*, the day's hours and kind, the sort, percentages and planning again are under ⋯; each has its key or command already.
- *Add to today* is the last line of the list, where the new one goes.
- Events: a line each, their actions on hover or selection.
- Under the list, one line: reminders, the inbox, what's done. Warnings (a deadline at risk, the day off the plan) stay as they are: in the way, because they should be.
- On a Timeline day the same rows, with their time in front. The strip of the day's blocks isn't in the mockup: see question 5.

## Questions

1. The selected view: which of the six looks? (recommended: 6, The mix)
2. Decided: yes. **Done** is the block when one is picked and the whole task when not, with the word under it saying which; *Finish the task* is always at Status.
3. Review: which of the five layouts? (recommended: 3, Stack)
4. Decided: both. Habits show the last 8 weeks and the chosen dates.
5. On a Timeline day, under the list in Today, there is a box that says "Now … / Next …", and a thin bar of the whole day. Should they stay? (recommended: no. The list above says the same. What you'd lose: the bar is the only place to drag the end of a block with the whole day in sight. The Week keeps its own)
6. Decided, the order: the selected view, then Review, then Today.
