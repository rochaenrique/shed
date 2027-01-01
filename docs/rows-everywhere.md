# Rows everywhere: where one way of listing, picking and editing fits

Asked by the user on 1 Jan 2027, before building "Selecting and editing many at once". The wish: as in RAD Debugger, where nearly everything is a row that is searched, sorted, picked and edited the same way. Not the goal itself: where a row makes something harder to use, shed keeps its own shape. Read from the code on 1 Jan 2027.

## What "a row" would mean

Five things, the same wherever they are there:

1. **Move:** the list keys. Done everywhere already.
2. **Find:** typing narrows the rows, and the letters that match light up.
3. **Pick several:** Shift+click or Shift+arrows a run, Ctrl+click one more.
4. **Edit the picked together:** one value to all of them, one Undo.
5. **Sort** by a column.

## Today, view by view

| Where | Made with | Find | Pick several | Edit together | Sort |
|---|---|---|---|---|---|
| Tasks (tree) | `work-tree` / `work-panel` | yes, query | yes | yes, by commands | no, it's your order |
| Palette, task pickers | `TaskList` | yes, query | yes, in the palette | yes, by commands | by itself |
| Events | `ListerView` | yes, query | **no** | **no** | no |
| Markers & changes | `ListerView` | words | **no** | **no** | no |
| Routines, ranges, cycles | `ListerView` | words | **no** | **no** | no |
| Archived | `ListerView` | words | **no** | **no** | no |
| Today, List day | `day-list` | Find | **no** | **no** | yes |
| Today, Timeline day | `today-view` | Find | Shift draws a time range | no | no, by the clock |
| What a task waits for | `waits-table` | no | yes | yes | no |
| Review, tables of numbers | `Table`, `NumberRow` | yes | no | nothing to edit | **no** |
| Review: Inbox, Backlog, Going stale, Done | their own rows | yes | **no** | **no** | no |
| Settings | `SettingRow` | yes | no | no | no |
| Keyboard shortcuts | `keys-dialog` | yes | no | no | no |
| Places, colour rules, branches | their own rows | no | no | no | no |
| Week, Calendar, Timeline, Graph | drawings | Find | ranges of time or days | by range | no |

## Where it fits

**Fully: things of one kind, with the same fields.**
- **Events, markers, reminders, changes, holidays, routines, ranges, cycles, archived.** They share one list already, so building it once gives it to all. The best first step.
- **A List day.** Its rows are tasks, and every task command already acts on all the selected tasks. Only the picking is missing.
- **Review's Inbox, Backlog, Going stale and Done.** Lists of tasks too, where acting on many at once is the whole job ("these six: backlog").

**Partly: the look and the search, not the editing.**
- **Review's tables.** Sorting by a column is worth having. Nothing there is edited.
- **Settings and keyboard shortcuts.** The same search, keys and row look, which they mostly have. Each row is a different kind of value, so giving one value to several means nothing.
- **Places and colour rules.** Few rows; they could use the shared list for its keys and search.

**Not: where the place on screen is the information.**
- **Week, Calendar, Timeline, Graph, and a Timeline day.** When something is, or what it's tied to, is read from where it's drawn.
- **A task's panel, an exam's, quick add.** One thing with many different fields: a form is easier than a row.
- **Focus and Pomodoro.** One thing at a time, on purpose.

## The query

Tasks and events have a real query (`exams in january`, `overdue #SO`); markers, routines and the archive only match words. One language for all is possible because events' queries already know markers. Filtering then picking all that's left ("select all found") is the closest thing to a database, and needs no new syntax.

## The risk

Cells edited in place in every list would add more controls to screens that already have too many ("Simpler" in `TODO.md`). So the rows stay quiet: the fields to edit together show in Selection, and only once two or more are picked. With one row, nothing changes.

## In this order

1. **The shared list and a List day** (this step): pick several, edit together, delete together, pick all found.
2. **Review's Inbox, Backlog, Going stale and Done:** the same picking.
3. **Sort** the shared list and Review's tables by a column.
4. **One query** for markers, routines and the archive, as events have.
5. Places and colour rules on the shared list.

Steps 2 to 5 wait until the first has been used for a while.
