import { ANIMATIONS } from "./drawings";
import { EXAMPLES } from "@/core/examples";
import { REVIEW_PRESETS } from "@/core/review";
import { kept, onDesktop, sendCommand } from "./device";
import { PRESETS } from "./rhythm";
import { REVIEW_PARTS, sectionWords } from "./review-sections";
import { VIEWS } from "./dock";

// more words each view is found by
const OPEN_WORDS: Partial<Record<string, string>> = {
  today: "day agenda",
  focus: "now current block next one task",
  pomodoro: "timer focus rest break tomato countdown clock",
  selection: "task editor details inspector day block event issue explanation why",
  tasks: "projects outline tree",
  week: "calendar blocks",
  timeline: "weeks days heatmap paint hours",
  graph: "dependencies waits for after",
  routine: "typical week timetable classes events grid paint free time work window what repeats",
  calendar: "dates days week month holidays trips exams markers changes as it falls",
  events: "classes meetings appointments list edit",
  markers: "exams deadlines holidays reminders one-off changes known trips list edit",
  routines: "routine typical week ranges cycles recurring list edit",
  text: "plan as text copy paste format",
  places: "travel commute home",
  "plan-settings": "plan settings options preferences horizon buffer ramp-up mixing recurring approximate far days by week",
  review: "inbox backlog overdue done insights summary time",
  archived: "archive old finished done tasks projects restore bring back",
};

/**
 * Every command the palette offers (task browser, `>`), by id. Running one
 * sends its id on the same channel as the desktop app's menus (lib/desktop-events.ts):
 * the planner and the header carry them out, so a command and its menu item
 * are the same code. Jumps ("jump-…") land on a `data-jump` section.
 */
export interface Command {
  id: string;
  title: string;
  group: "Go to" | "Do";
  /** other words it's found by */
  keywords?: string;
  shortcut?: string;
  /** it takes something away: among tasks (no `>`), only its words as they are find it, never a near miss */
  removes?: true;
  /** only in the desktop app (its window and its settings) */
  desktop?: boolean;
  /**
   * A command on a task: it acts on the selection by default (the selected task, else the one in Selection);
   * typing these words and a task's name ("project of thesis") acts on that one instead.
   */
  arg?: string;
}

export const COMMANDS: Command[] = [
  // the window layouts by place (layouts.ts; ids kept from when they were the modes Today, Plan, Setup and
  // Review, so changed keys still apply). Each layout by name is a palette row of its own (palette-rows.ts).
  { id: "view-today", title: "Layout 1", group: "Go to", keywords: "window layout first today" },
  { id: "view-plan", title: "Layout 2", group: "Go to", keywords: "window layout second plan" },
  { id: "view-schedule", title: "Layout 3", group: "Go to", keywords: "window layout third setup schedule" },
  { id: "view-review", title: "Layout 4", group: "Go to", keywords: "window layout fourth review" },
  { id: "layout-next", title: "Next layout", group: "Go to", keywords: "window layouts cycle" },
  { id: "layout-prev", title: "Previous layout", group: "Go to", keywords: "window layouts cycle" },
  { id: "area-next", title: "Next panel", group: "Go to", keywords: "focus pane area section cycle f6" },
  { id: "area-prev", title: "Previous panel", group: "Go to", keywords: "focus pane area section cycle f6" },
  { id: "area-topbar", title: "Go to the top bar", group: "Go to", keywords: "menu bar header title layouts f10 focus" },
  // every view: shown where it is, else in its layout
  // Branches and Keyboard shortcuts have their own commands below
  ...VIEWS.filter((v) => v.id !== "branches" && v.id !== "keys").map((v): Command => ({ id: `open-${v.id}`, title: `Open ${v.title}`, group: "Go to", keywords: `view tab ${v.group} ${OPEN_WORDS[v.id] ?? ""}` })),
  // the Calendar's two shapes (calendar-shape.ts)
  { id: "calendar-days", title: "Calendar: days", group: "Go to", keywords: "month grid layout" },
  { id: "calendar-one-week", title: "Calendar: one week", group: "Go to", keywords: "clock times week layout" },
  // the dates in the Calendar, Timeline or Week (date-nav.tsx): the one in the focused panel, else one that shows
  { id: "dates-today", title: "Back to today", group: "Go to", keywords: "calendar timeline week date scroll go now" },
  { id: "dates-month-pick", title: "Go to a month…", group: "Go to", keywords: "calendar timeline week date jump scroll year pick" },
  { id: "dates-month-next", title: "Next month", group: "Go to", keywords: "calendar timeline week date scroll later forward" },
  { id: "dates-month-prev", title: "Previous month", group: "Go to", keywords: "calendar timeline week date scroll earlier back" },
  // the Setup lists (lister-view.tsx)
  { id: "list-add-event", title: "New event", group: "Do", keywords: "add create class meeting appointment" },
  { id: "list-add-marker", title: "New marker", group: "Do", keywords: "add create exam deadline date" },
  { id: "list-add-reminder", title: "New reminder", group: "Do", keywords: "add create checklist nudge habit" },
  { id: "list-add-change", title: "New one-off change (cancel or move a date of an event)", group: "Do", keywords: "add create cancel replace class" },
  { id: "list-add-holiday", title: "New holiday", group: "Do", keywords: "add create no class vacation" },
  { id: "list-add-known", title: "New known change (a day with other hours)", group: "Do", keywords: "add create trip day off exception" },
  { id: "list-add-routine", title: "New routine", group: "Do", keywords: "add create semester trip week" },
  { id: "list-add-range", title: "New date range for a routine", group: "Do", keywords: "add create follow dates trip" },
  { id: "list-edit", title: "Edit the listed item", group: "Do", keywords: "list open selected event marker routine" },
  { id: "list-delete", removes: true, title: "Delete the listed item", group: "Do", keywords: "remove selected event marker routine list" },
  { id: "list-pick-all", title: "Pick every listed item, to edit them together", group: "Do", keywords: "list select all several many bulk multiple found events markers routines archived" },
  { id: "list-show", title: "Show the listed item on the calendar", group: "Go to", keywords: "event marker routine week dates open" },
  { id: "list-text", title: "View the list as text (or back)", group: "Do", keywords: "events markers changes edit text toggle" },
  // the dates Review covers (review-view.tsx)
  ...REVIEW_PRESETS.map((p): Command => ({ id: `review-range-${p.key}`, title: `Review: ${p.label.toLowerCase()}`, group: "Go to", keywords: "dates range time per project done planned stats" })),
  { id: "review-range-pick", title: "Review: other dates…", group: "Go to", keywords: "from to range custom period stats" },
  { id: "review-range-next", title: "Review: the next week, month or dates", group: "Go to", keywords: "range later forward" },
  { id: "review-range-prev", title: "Review: the week, month or dates before", group: "Go to", keywords: "range previous earlier back" },
  { id: "review-together", title: "Review: count repeating tasks in their areas (or apart)", group: "Go to", keywords: "area hours together separate recurring events toggle" },
  { id: "review-empty", title: "Review: show the sections with nothing to say (or hide them)", group: "Go to", keywords: "empty hidden left out all toggle clean" },
  // its four parts (review-parts.ts)
  ...REVIEW_PARTS.map((p): Command => ({ id: `review-part-${p.id}`, title: `Review: go to ${p.name}`, group: "Go to", keywords: `part section ${p.words}` })),
  ...REVIEW_PARTS.map((p): Command => ({ id: `review-fold-${p.id}`, title: `Review: fold ${p.name} (or open it)`, group: "Go to", keywords: `part collapse expand hide toggle ${p.words}` })),
  { id: "review-overdue", title: "Review: behind and overdue", group: "Go to", keywords: sectionWords("overdue") },
  { id: "review-inbox", title: "Review: the inbox, to decide on", group: "Go to", keywords: sectionWords("inbox") },
  { id: "review-backlog", title: "Review: the backlog", group: "Go to", keywords: sectionWords("backlog") },
  { id: "backlog-looked", title: "Looked through the backlog", group: "Do", keywords: "review someday later seen mark done today" },
  { id: "review-summary", title: "Review: the summary", group: "Go to", keywords: sectionWords("summary") },
  { id: "review-copy", title: "Review: copy the summary", group: "Do", keywords: "clipboard paragraph week share insights" },
  { id: "review-where", title: "Review: where my time went", group: "Go to", keywords: sectionWords("where") },
  { id: "review-kept", title: "Review: how much of the plan was kept", group: "Go to", keywords: sectionWords("kept") },
  { id: "review-stages", title: "Review: where the hours ahead go", group: "Go to", keywords: sectionWords("stages") },
  { id: "review-free", title: "Review: room before deadlines", group: "Go to", keywords: sectionWords("free") },
  { id: "review-off", title: "Review: what if I take it off?", group: "Go to", keywords: sectionWords("off") },
  // review-gives.tsx: the ones below Configure act on the event last used in its list
  { id: "review-pace", title: "Review: pace", group: "Go to", keywords: sectionWords("pace") },
  { id: "review-give", title: "Review: if events gave way", group: "Go to", keywords: sectionWords("give") },
  { id: "give-configure", title: "Events that can give time: configure", group: "Go to", keywords: "review skip shorter minimum order gym meals" },
  { id: "give-never", title: "Events that can give time: this one never gives", group: "Do", keywords: "review keep fixed" },
  { id: "give-shorter", title: "Events that can give time: this one can be shorter", group: "Do", keywords: "review minimum length meal shower" },
  { id: "give-skip", title: "Events that can give time: this one can be skipped", group: "Do", keywords: "review times a week gym" },
  { id: "give-up", title: "Events that can give time: this one gives sooner", group: "Do", keywords: "review order move up" },
  { id: "give-down", title: "Events that can give time: this one gives later", group: "Do", keywords: "review order move down" },
  { id: "give-category", title: "Events that can give time: apply this one's setting to its category", group: "Do", keywords: "review all same kind" },
  // waiting-note.tsx
  { id: "parts-keep", title: "Waits typed as a percentage: keep their hours, whatever the length is now", group: "Do", keywords: "dependency part changed length still" },
  { id: "parts-follow", title: "Waits typed as a percentage: follow the new lengths", group: "Do", keywords: "dependency part changed length update" },
  { id: "overlap-waiting", title: "Let repeating groups that wait on a missed occurrence overlap", group: "Do", keywords: "occurrences in order held up stuck short late" },
  { id: "plan-text-load", title: "Plan text: load as new version", group: "Do", keywords: "apply paste" },
  { id: "plan-text-copy", title: "Plan text: copy", group: "Do", keywords: "clipboard share" },
  // the Calendar and the Weekly routine (routine-filter.ts; hiding or showing one category is a palette row of its own, palette-rows.ts)
  { id: "routine-show-all", title: "Calendar: show every kind of event", group: "Do", keywords: "filter hide categories lunch shower week grid reset" },
  { id: "routine-marker", title: "Weekly routine: show the selected event as a marker (or back as a block)", group: "Do", keywords: "flag small short tight event toggle" },
  // Plan tab and graph: done tasks are left out unless on (use-tree-state.ts)
  { id: "show-done-on", title: "Show done: on", group: "Do", keywords: "plan tree graph finished completed hide visible tasks projects" },
  { id: "show-done-off", title: "Show done: off", group: "Do", keywords: "plan tree graph finished completed hide hidden tasks projects" },
  { id: "graph-relayout", title: "Re-layout the graph", group: "Do", keywords: "graph arrange positions dependencies reset" },
  { id: "graph-follow-on", title: "Graph follows selection: on", group: "Do", keywords: "graph pan zoom center centre select task view" },
  { id: "graph-follow-off", title: "Graph follows selection: off", group: "Do", keywords: "graph pan zoom stay still select task view" },
  ...[1, 2, 3, 4].map((n): Command => ({ id: `tab-${n}`, title: `Tab ${n} of the panel`, group: "Do", keywords: "view jump go number" })),
  { id: "find-in-view", title: "Find in this view", group: "Do", keywords: "search filter list today week tasks review routine calendar timeline graph narrow" },
  { id: "find-next", title: "Next match in this view", group: "Do", keywords: "find search again forward isearch" },
  { id: "find-prev", title: "Previous match in this view", group: "Do", keywords: "find search again back backward isearch" },
  { id: "find-match", title: "Put the keys on the match found in this view", group: "Do", keywords: "find search focus go to row leave" },
  { id: "today-event", title: "Open the current event (or the next one)", group: "Do", keywords: "today details cancel move class meeting selection" },
  { id: "trip-leave", title: "Trip back: leave at…", group: "Do", keywords: "commute today home uni stay later after class travel place" },
  { id: "trip-set-off", title: "Trip out: set off at…", group: "Do", keywords: "commute today home uni earlier before class travel leave place" },
  { id: "trip-home", title: "Go home between two events (or stay out)", group: "Do", keywords: "commute today gap classes travel lunch back place" },
  { id: "task-color", title: "Colour of the task's project…", group: "Do", keywords: "color paint project dot", arg: "colour of" },
  { id: "tab-next", title: "Next tab in the panel", group: "Do", keywords: "view cycle" },
  { id: "tab-prev", title: "Previous tab in the panel", group: "Do", keywords: "view cycle" },
  { id: "tab-move-next", title: "Move the tab to the next panel", group: "Do", keywords: "view dock" },
  { id: "tab-move-prev", title: "Move the tab to the previous panel", group: "Do", keywords: "view dock" },
  { id: "panel-split-right", title: "Split the panel right", group: "Do", keywords: "dock pane side by side" },
  { id: "panel-split-down", title: "Split the panel down", group: "Do", keywords: "dock pane above below" },
  { id: "tab-new", title: "New tab", group: "Do", keywords: "open view panel add plus" },
  { id: "tab-close", title: "Close the tab", group: "Do", keywords: "view panel" },
  { id: "panel-close-others", title: "Close every panel except this one", group: "Do", keywords: "only maximize focus solo other panels pane dock" },
  { id: "layout-save", title: "Save the layout", group: "Do", keywords: "window panels keep store" },
  { id: "layout-reset", removes: true, title: "Restore the layout", group: "Do", keywords: "window panels reset revert saved" },
  { id: "layout-new", title: "New layout", group: "Do", keywords: "window add create panels empty" },
  { id: "layout-duplicate", title: "Duplicate the layout", group: "Do", keywords: "window copy clone save as" },
  { id: "layout-rename", title: "Rename the layout", group: "Do", keywords: "window name title" },
  { id: "layout-remove", removes: true, title: "Remove the layout", group: "Do", keywords: "window delete close" },
  { id: "layout-defaults", title: "Bring back the starting layouts", group: "Do", keywords: "window today plan setup review default restore" },
  { id: "jump-horizon", title: "Horizon", group: "Go to", keywords: "plan dates start end" },
  { id: "jump-typical-week", title: "Typical week", group: "Go to", keywords: "hours weekday capacity" },
  { id: "jump-recurring", title: "Recurring", group: "Go to", keywords: "classes series rules generates" },
  { id: "jump-places", title: "Places", group: "Go to", keywords: "travel commute home uni" },
  { id: "jump-events", title: "Events", group: "Go to", keywords: "routines meetings classes" },
  { id: "jump-cycles", title: "Cycles (every N days)", group: "Go to", keywords: "repeat pattern rotation bike rest days routine" },
  { id: "cycle-new", title: "New cycle (repeats every N days)", group: "Do", keywords: "repeat pattern rotation bike rest add every other day" },
  { id: "jump-colours", title: "Colour rules", group: "Go to", keywords: "color conditional highlight exam day tint" },
  { id: "jump-markers", title: "Markers", group: "Go to", keywords: "exam dates milestones" },
  { id: "jump-known-changes", title: "Known changes", group: "Go to", keywords: "exceptions trip day off hours windows" },
  { id: "jump-approximate", title: "Approximate", group: "Go to", keywords: "stat rules dinners" },
  // events and markers (event-lister.tsx, core/event-query.ts)
  { id: "browse-events", title: "Browse events and markers", group: "Go to", keywords: "events exams lister search find list category dates" },
  { id: "next-exam", title: "Next exam", group: "Go to", keywords: "exam test event countdown when" },
  { id: "undo-plan", title: "Undo", group: "Do", keywords: "deshacer back", shortcut: "Ctrl+Z" },
  { id: "redo-plan", title: "Redo", group: "Do", keywords: "rehacer", shortcut: "Ctrl+Shift+Z" },
  { id: "add", title: "Add a task", group: "Do", keywords: "new create capture", shortcut: "Ctrl+Enter" },
  { id: "project-new", title: "New project", group: "Do", keywords: "add create course group folder" },
  { id: "tasks-fold-all", title: "Fold every group in Tasks, or unfold them all", group: "Do", keywords: "collapse expand open close all projects tree outline" },
  { id: "tasks-text", title: "Tasks as text (or back)", group: "Do", keywords: "projects outline edit view toggle write" },
  { id: "replan", title: "Re-plan from now", group: "Do", keywords: "replan refresh solve" },
  // Settings → Horizon's "Rolling end" (core/horizon.ts)
  { id: "plan-end-rolling", title: "Plan end: rolling (2 years ahead)", group: "Do", keywords: "horizon end date moving infinite always years long" },
  { id: "plan-end-fixed", title: "Plan end: fixed date", group: "Do", keywords: "horizon end date semester explicit rolling off stop" },
  // Settings → Horizon's "Far days by week" (coarse.ts coarseFor)
  { id: "far-days-auto", title: "Far days by week: auto (plans longer than six weeks)", group: "Do", keywords: "coarse long plan horizon weeks months fast speed approximate rough summed" },
  { id: "far-days-always", title: "Far days by week: always", group: "Do", keywords: "coarse long plan horizon weeks months fast speed approximate rough summed" },
  { id: "far-days-off", title: "Far days by week: off (every day one by one)", group: "Do", keywords: "coarse long plan horizon detailed exact day by day slow" },
  // Settings → Horizon's "Instant plan" (lib/instant-plan.ts)
  { id: "instant-plan-on", title: "Instant plan: on (a quick plan at once, refined behind)", group: "Do", keywords: "fast speed quick heuristic refine solver background" },
  { id: "instant-plan-off", title: "Instant plan: off (wait for the solver)", group: "Do", keywords: "fast speed quick heuristic refine solver exact slow" },
  { id: "task-move-up", title: "Move the task up", group: "Do", keywords: "reorder order before tree", shortcut: "Alt+Up" },
  { id: "task-move-down", title: "Move the task down", group: "Do", keywords: "reorder order after tree", shortcut: "Alt+Down" },
  { id: "task-nest", title: "Nest the task under the one above", group: "Do", keywords: "indent part child tree", shortcut: "Alt+Shift+Right" },
  { id: "task-unnest", title: "Un-nest the task", group: "Do", keywords: "outdent parent tree", shortcut: "Alt+Shift+Left" },
  { id: "task-group", title: "Group the task (the selected ones) in a new group", group: "Do", keywords: "wrap folder section parent nest under new group category", shortcut: "Alt+G", arg: "group" },
  { id: "task-fold", title: "Fold or unfold the task (the selected ones) in Tasks", group: "Do", keywords: "collapse expand open close group project node tree parts hide show", arg: "fold" },
  { id: "task-add-part", title: "Add a part to the task", group: "Do", keywords: "subtask split child inside new step", arg: "add part to" },
  { id: "task-add-below", title: "Add a task below the task", group: "Do", keywords: "new next sibling after same group", shortcut: "Shift+Enter", arg: "add below" },
  { id: "task-move-to", title: "Move the task to…", group: "Do", keywords: "parent project place tree position", arg: "move" },
  // on the selected task (selection.ts): the row in Tasks, the open panel, the palette's row
  { id: "task-rename", title: "Rename the task", group: "Do", keywords: "name edit title", shortcut: "F2", arg: "rename" },
  { id: "task-open", title: "Open the task's panel", group: "Do", keywords: "edit details", arg: "open" },
  { id: "task-details", title: "Open the task's details (the keys on its settings)", group: "Do", keywords: "edit settings sliders time deadline priority session rules waits for notes", arg: "details" },
  { id: "task-done", title: "Finish the task (or reopen it; a reminder: done for today)", group: "Do", keywords: "mark done complete tick check", arg: "done" },
  { id: "task-done-today", title: "Reminder: done for today (or undo)", group: "Do", keywords: "tick check reminder checklist today finish complete", arg: "done today" },
  // earlier days' results (Today's top): the same as their Did it and Clear
  { id: "task-did-earlier", title: "Did it on earlier days: log the task's time not done there as done", group: "Do", keywords: "missed result yesterday not done log tick", arg: "did it earlier" },
  { id: "task-essential", title: "Essential on or off for the task", group: "Do", keywords: "must important cut", arg: "essential" },
  { id: "task-from-done", title: "Reminder: repeat from when it's done, or on its dates", group: "Do", keywords: "next one counts ticked late early days after recurring", arg: "from when done" },
  { id: "task-find", title: "Show the task in Projects", group: "Do", keywords: "find locate reveal tree", arg: "show" },
  { id: "task-project", title: "Open the task's project", group: "Do", keywords: "parent group", arg: "project of" },
  // finished work out of the views (core/archive.ts); the Archived view brings it back
  { id: "task-archive", title: "Archive the task now", group: "Do", keywords: "finished done old hide put away project", arg: "archive" },
  { id: "archive-restore", title: "Archived: restore the listed task", group: "Do", keywords: "archive bring back unarchive finished" },
  { id: "archive-after", title: "Archive finished work after… (days, or never)", group: "Do", keywords: "setting old done hide automatically" },
  { id: "task-delete", removes: true, title: "Delete the task", group: "Do", keywords: "remove trash", arg: "delete" },
  { id: "task-status-next", title: "Status of the task: planned", group: "Do", keywords: "next plan schedule active", arg: "plan" },
  { id: "task-status-inbox", title: "Status of the task: inbox", group: "Do", keywords: "triage later unsorted", arg: "inbox" },
  { id: "task-status-backlog", title: "Status of the task: backlog", group: "Do", keywords: "someday later park", arg: "backlog" },
  { id: "task-status-dropped", title: "Status of the task: dropped", group: "Do", keywords: "cancel abandon drop", arg: "drop" },
  { id: "task-deadline-week", title: "Deadline of the task: a week from today", group: "Do", keywords: "due date next week", arg: "due in a week" },
  // where a repeating task stops (core/repeat-stop.ts): on it, or on the selected occurrence
  { id: "task-repeat-stop", title: "Stop the task's repeating at…", group: "Do", keywords: "end until times occurrence last recurring never finish iterations", arg: "stop repeating" },
  { id: "task-repeat-last", title: "Make the selected occurrence the last one", group: "Do", keywords: "stop repeating after this end recurring" },
  { id: "task-repeat-cut", removes: true, title: "Remove the selected occurrence and every later one", group: "Do", keywords: "stop repeating before this end recurring delete" },
  // its fields, typed (core/task-fields.ts); on several selected tasks, all of them
  { id: "task-set-deadline", title: "Deadline of the task…", group: "Do", keywords: "due date day set change field", arg: "deadline of" },
  { id: "task-set-start", title: "Start of the task…", group: "Do", keywords: "starts from first day date set change field", arg: "start of" },
  { id: "task-set-length", title: "Length of the task…", group: "Do", keywords: "hours duration time estimate how long set change field", arg: "length of" },
  { id: "task-no-length", title: "No length for the task (planned an hour at a time until done)", group: "Do", keywords: "unknown guess estimate don't know how long open", arg: "no length for" },
  { id: "task-length-done", title: "Length of the task from what's done… (40%)", group: "Do", keywords: "percent progress left rest slower pace estimate", arg: "percent done of" },
  { id: "task-keep-days", title: "Keep the task on the list for some days…", group: "Do", keywords: "reminder ends by itself gone after 5 days no time", arg: "keep for days" },
  { id: "task-set-priority", title: "Priority of the task…", group: "Do", keywords: "important weight set change field", arg: "priority of" },
  { id: "task-set-when", title: "Time of day of the task…", group: "Do", keywords: "when morning afternoon evening set change field", arg: "time of day of" },
  { id: "task-set-minSession", title: "Min session of the task…", group: "Do", keywords: "shortest sitting minimum set change field", arg: "min session of" },
  { id: "task-set-maxPerDay", title: "Max per day of the task…", group: "Do", keywords: "limit daily maximum cap set change field", arg: "max per day of" },
  { id: "task-set-waitPart", title: "The task waits for only part of the other… (50%, 2h)", group: "Do", keywords: "dependency after start early percent half overlap", arg: "waits for only" },
  { id: "task-waits-first", title: "Once enough of the other is in, the task goes first (on or off)", group: "Do", keywords: "dependency part prefer waits before rest", arg: "goes first" },
  { id: "task-step-add", title: "Add an item to the task's checklist…", group: "Do", keywords: "progress step list tick new", arg: "add to the checklist of" },
  { id: "task-step-bar", title: "Add a progress bar to the task", group: "Do", keywords: "slider slides pages max marked how far", arg: "add a progress bar to" },
  { id: "task-step-mark", title: "Mark how far the task is… (30, +5, 60%, an item's name)", group: "Do", keywords: "progress slide page stopped at checklist tick bar", arg: "mark how far" },
  { id: "task-step-next", title: "Tick the next item of the task's checklist", group: "Do", keywords: "progress step bar one more", arg: "tick the next item of" },
  { id: "task-step-again", title: "Checklist of a repeating task: starts again each time, or goes on where it was", group: "Do", keywords: "progress occurrence reset carry on", arg: "checklist starts again" },
  { id: "task-step-times", title: "Time for each item of the task's checklist (show or hide)", group: "Do", keywords: "minutes per slide item length", arg: "time for each item of" },
  { id: "task-step-share", title: "Checklist: share the task's time equally among its items", group: "Do", keywords: "minutes each split equal", arg: "share the time equally in" },
  { id: "task-step-fit", title: "Checklist: fit the items' times in the task's length", group: "Do", keywords: "minutes scale shorten", arg: "fit the items' times in" },
  { id: "task-step-length", title: "Checklist: make the task as long as its items together", group: "Do", keywords: "duration minutes sum grow", arg: "as long as its items:" },
  { id: "task-step-split", title: "Make the checklist's items subtasks… (snakes)", group: "Do", keywords: "parts split divide time equal snakes", arg: "make subtasks of the checklist of" },
  { id: "task-step-clear", title: "Remove the task's checklist", group: "Do", keywords: "progress delete bar items", arg: "remove the checklist of" },
  { id: "task-pace-add", title: "Give the task the time its pace needs", group: "Do", keywords: "speed behind longer more hours project progress", arg: "add the time its pace needs to" },
  { id: "task-start-now", title: "Start the task now, without waiting any longer", group: "Do", keywords: "dependency part early waits unlock open free", arg: "start now" },
  { id: "task-free-next", title: "Let what waits for the task start now", group: "Do", keywords: "dependency free unlock next enough done release", arg: "free what waits" },
  // on the event open in Routine (week-pattern.tsx RoutineField): focus its "Belongs to" / "Copy to…"
  { id: "event-routine", title: "Event: belongs to a routine (shared, or one routine only)…", group: "Do", keywords: "move routine semester trip holiday shared only class weekly" },
  { id: "event-copy-routine", title: "Event: copy to another routine…", group: "Do", keywords: "duplicate routine semester trip holiday class weekly" },
  { id: "event-skip-routine", title: "Event: leave it out of this routine (a shared one)", group: "Do", keywords: "skip pause hide remove not here routine trip holiday shared" },
  { id: "block-done", title: "Current block: done", group: "Do", keywords: "today now check in finished" },
  { id: "block-partial", title: "Current block: partly done", group: "Do", keywords: "today now check in some minutes took longer more shorter" },
  { id: "block-skip", title: "Current block: skip (do it later, something else now)", group: "Do", keywords: "today now check in missed skipped not now postpone" },
  { id: "block-longer", title: "Current block: 30 minutes more", group: "Do", keywords: "today now longer extend resize length time" },
  { id: "block-shorter", title: "Current block: 15 minutes less", group: "Do", keywords: "today now shorter cut resize length time" },
  { id: "block-fix", title: "Current block: time… (day, start, length)", group: "Do", keywords: "today now move pin fix set time longer shorter until resize" },
  // List days (day-list.tsx, docs/list-days-plan.md): on the days selected in the Calendar, else the day Today shows
  { id: "day-list", title: "Make it a List day…", group: "Do", keywords: "day today hours order no clock times free holiday switch kind list" },
  { id: "day-timeline", title: "Make it a Timeline day", group: "Do", keywords: "day today clock times switch kind list back" },
  { id: "day-hours", title: "Hours for the day…", group: "Do", keywords: "list day today work how long time left change" },
  { id: "day-week-hours", title: "List day: its hours from your week again", group: "Do", keywords: "routine work hours less events follow typed reset recommended" },
  { id: "day-usual", title: "The day's kind as usual (as its routine or the plan has it)", group: "Do", keywords: "list timeline day today switch back undo" },
  { id: "plan-days-list", title: "Every day: a List day unless said otherwise", group: "Do", keywords: "usual kind plan list days hours no routine" },
  { id: "plan-days-timeline", title: "Every day: a Timeline day unless said otherwise", group: "Do", keywords: "usual kind plan clock times days" },
  { id: "day-add", title: "Add to today…", group: "Do", keywords: "list day task put on make room" },
  { id: "day-did", title: "Did… (how long you worked on the list's task)", group: "Do", keywords: "list day log time check in minutes spent" },
  { id: "day-finish", title: "The list's task: all of it is finished", group: "Do", keywords: "list day whole task done complete" },
  { id: "day-up", title: "Move the task up in the day's list", group: "Do", keywords: "list day order first earlier" },
  { id: "day-down", title: "Move the task down in the day's list", group: "Do", keywords: "list day order later" },
  { id: "day-own-order", removes: true, title: "Drop the order you gave the day's list", group: "Do", keywords: "list day sort reset back" },
  { id: "day-risk-hours", title: "Deadline at risk: give today the hours it needs", group: "Do", keywords: "behind late short more time today" },
  { id: "day-risk-deadline", title: "Deadline at risk: move the deadline…", group: "Do", keywords: "behind late postpone due" },
  { id: "day-risk-leave", title: "Deadline at risk: leave it for today", group: "Do", keywords: "behind dismiss hide ignore" },
  { id: "day-keep-on", title: "Keep me to my hours: on (the week's List days)", group: "Do", keywords: "behind ahead hours week owed discipline" },
  { id: "day-keep-off", title: "Keep me to my hours: off", group: "Do", keywords: "behind ahead hours week" },
  { id: "day-sort-best", title: "Sort the list by: best next", group: "Do", keywords: "list day order" },
  { id: "day-sort-priority", title: "Sort the list by: priority", group: "Do", keywords: "list day order important" },
  { id: "day-sort-deadline", title: "Sort the list by: deadline", group: "Do", keywords: "list day order due" },
  { id: "progress-today-on", title: "Today: show how far tasks are on their rows: on", group: "Do", keywords: "ring tint marked checklist percent focus small window" },
  { id: "progress-today-off", title: "Today: show how far tasks are on their rows: off", group: "Do", keywords: "ring tint marked checklist percent focus small window hide" },
  { id: "progress-tasks-on", title: "Tasks: show how far tasks are on their rows: on", group: "Do", keywords: "ring tint marked checklist percent projects outline" },
  { id: "progress-tasks-off", title: "Tasks: show how far tasks are on their rows: off", group: "Do", keywords: "ring tint marked checklist percent projects outline hide" },
  { id: "pace-line-on", title: "Pace: the graph of what's done by the time worked: open", group: "Do", keywords: "chart show unfold speed projection" },
  { id: "pace-line-off", title: "Pace: the graph of what's done by the time worked: folded", group: "Do", keywords: "chart hide close speed projection" },
  { id: "pace-speeds-on", title: "Pace: the graph of how many an hour: open", group: "Do", keywords: "chart show unfold speed bars slides" },
  { id: "pace-speeds-off", title: "Pace: the graph of how many an hour: folded", group: "Do", keywords: "chart hide close speed bars slides" },
  { id: "day-percent-on", title: "Today: how far tasks are as percentages: on", group: "Do", keywords: "progress percent % done complete time" },
  { id: "day-percent-off", title: "Today: how far tasks are as percentages: off", group: "Do", keywords: "progress percent % done complete time hours" },
  { id: "day-have", title: "I have… (what to do in 30 minutes)", group: "Do", keywords: "time free now next suggest what best short gap" },
  // the timer (timer-panel.tsx, logic/timer.ts); each is a button of its card or a row's
  { id: "timer-toggle", title: "Timer: start or stop", group: "Do", keywords: "track time clock log stopwatch work" },
  { id: "timer-start", title: "Timer: start on this", group: "Do", keywords: "track time clock task switch", arg: "timer on" },
  { id: "timer-unsure", title: "Timer: not sure yet what on", group: "Do", keywords: "start track time no task unknown later" },
  { id: "timer-add", title: "Timer: this task too (or not any more)", group: "Do", keywords: "both several two at once together", arg: "timer also on" },
  { id: "timer-pause", title: "Timer: pause (or go on)", group: "Do", keywords: "hold break continue resume" },
  { id: "timer-share", title: "Timer: share the time between the tasks on", group: "Do", keywords: "several split divide equally" },
  { id: "timer-both", title: "Timer: both get all of the time", group: "Do", keywords: "several whole double at once" },
  { id: "pomodoro-toggle", title: "Pomodoro: start or stop, from anywhere", group: "Do", keywords: "timer focus rest break tomato on off now begin end" },
  { id: "pomodoro-counts-on", title: "Pomodoro: the first focus counts the time already on the timer", group: "Do", keywords: "include before so far session" },
  { id: "pomodoro-counts-off", title: "Pomodoro: the first focus starts from now", group: "Do", keywords: "not include before so far session timer" },
  { id: "timer-still", title: "Timer: still working", group: "Do", keywords: "yes go on forgotten" },
  { id: "timer-stop", title: "Timer: stop, and say where the time went", group: "Do", keywords: "end finish log" },
  { id: "timer-log", title: "Timer: log the time", group: "Do", keywords: "confirm save stop" },
  { id: "timer-discard", title: "Timer: don't log the time", group: "Do", keywords: "drop throw away cancel stop" },
  { id: "timer-timeline-on", title: "Timer on Timeline days: on (to try out)", group: "Do", keywords: "experiment clock blocks" },
  { id: "timer-timeline-off", title: "Timer on Timeline days: off", group: "Do", keywords: "experiment clock blocks" },
  { id: "timer-1", title: "Timer: switch to the list's task 1", group: "Do", keywords: "number" },
  { id: "timer-2", title: "Timer: switch to the list's task 2", group: "Do", keywords: "number" },
  { id: "timer-3", title: "Timer: switch to the list's task 3", group: "Do", keywords: "number" },
  { id: "timer-4", title: "Timer: switch to the list's task 4", group: "Do", keywords: "number" },
  { id: "timer-5", title: "Timer: switch to the list's task 5", group: "Do", keywords: "number" },
  { id: "timer-6", title: "Timer: switch to the list's task 6", group: "Do", keywords: "number" },
  { id: "timer-7", title: "Timer: switch to the list's task 7", group: "Do", keywords: "number" },
  { id: "timer-8", title: "Timer: switch to the list's task 8", group: "Do", keywords: "number" },
  { id: "timer-9", title: "Timer: switch to the list's task 9", group: "Do", keywords: "number" },
  { id: "timer-add-1", title: "Timer: the list's task 1 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-2", title: "Timer: the list's task 2 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-3", title: "Timer: the list's task 3 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-4", title: "Timer: the list's task 4 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-5", title: "Timer: the list's task 5 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-6", title: "Timer: the list's task 6 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-7", title: "Timer: the list's task 7 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-8", title: "Timer: the list's task 8 too", group: "Do", keywords: "number both several" },
  { id: "timer-add-9", title: "Timer: the list's task 9 too", group: "Do", keywords: "number both several" },
  // focus and rest through a block (pomodoro-view.tsx); each is a button of its view too
  { id: "pomodoro-start", title: "Pomodoro for this", group: "Do", keywords: "timer focus rest break task start use", arg: "pomodoro for" },
  { id: "pomodoro-now", title: "Pomodoro for the block on now (or the next one)", group: "Do", keywords: "timer focus rest break start current today" },
  { id: "pomodoro-pause", title: "Pomodoro: pause (or resume)", group: "Do", keywords: "timer hold stop continue go on" },
  { id: "pomodoro-skip", title: "Pomodoro: skip to the next period", group: "Do", keywords: "timer focus rest break end next" },
  { id: "pomodoro-stop", title: "Pomodoro: stop", group: "Do", keywords: "timer end finish early cancel" },
  { id: "pomodoro-length", title: "Pomodoro: change how long…", group: "Do", keywords: "timer time length minutes set" },
  { id: "pomodoro-split", title: "Pomodoro: with rests", group: "Do", keywords: "timer split break cycle" },
  { id: "pomodoro-whole", title: "Pomodoro: all in one go (no rests)", group: "Do", keywords: "timer whole split break" },
  { id: "pomodoro-done", title: "Pomodoro: log the focused time as done", group: "Do", keywords: "timer check in block finished confirm" },
  { id: "pomodoro-partly", title: "Pomodoro: log the focused time as partly done", group: "Do", keywords: "timer check in block some confirm" },
  { id: "pomodoro-discard", title: "Pomodoro: don't log the focused time", group: "Do", keywords: "timer drop close dismiss" },
  { id: "pomodoro-keep", title: "Pomodoro: keep the one going, not the one asked for", group: "Do", keywords: "timer cancel other task" },
  { id: "pomodoro-notify-on", title: "Pomodoro notifications: on", group: "Do", keywords: "timer notify when focus rest ends alert" },
  { id: "pomodoro-notify-off", title: "Pomodoro notifications: off", group: "Do", keywords: "timer notify when focus rest ends alert mute" },
  // every block of a task, outlined in Today, Week, Timeline and Calendar (block-marks.ts); each is a button of its bar too
  { id: "marks-task", title: "Show every block of the task (again: stop)", group: "Do", keywords: "highlight mark outline all blocks where planned find exact same name" },
  { id: "marks-parts", title: "Show every block of the task with its parts", group: "Do", keywords: "highlight mark outline all blocks group subtasks" },
  { id: "marks-series", title: "Show every block of every repeat", group: "Do", keywords: "highlight mark outline all blocks repeating occurrences series" },
  { id: "marks-event", title: "Show every block of what its event makes", group: "Do", keywords: "highlight mark outline all blocks class generated tasks" },
  { id: "marks-project", title: "Show every block of the whole project", group: "Do", keywords: "highlight mark outline all blocks area" },
  { id: "marks-next", title: "Next marked block", group: "Go to", keywords: "every block of the task later day jump" },
  { id: "marks-prev", title: "Previous marked block", group: "Go to", keywords: "every block of the task earlier day jump" },
  { id: "marks-off", title: "Stop showing every block", group: "Do", keywords: "marks marked blocks highlight off clear" },
  { id: "marks-follow-on", title: "Marked blocks follow selection: on", group: "Do", keywords: "every block of the task highlight select" },
  { id: "marks-follow-off", title: "Marked blocks follow selection: off", group: "Do", keywords: "every block of the task highlight stay select" },
  { id: "exam-link", title: "Link work to the next exam…", group: "Do", keywords: "study task due before test final deadline" },
  { id: "exam-none", title: "The next exam needs no work linked", group: "Do", keywords: "test final dismiss reminder" },
  { id: "exam-work-on", title: "Remind me of exams with no work linked: on", group: "Do", keywords: "today study test final" },
  { id: "exam-work-off", title: "Remind me of exams with no work linked: off", group: "Do", keywords: "today study test final hide" },
  { id: "reminders-completed-on", title: "Show completed reminders: on", group: "Do", keywords: "today checklist ticked checked done list" },
  { id: "reminders-completed-off", title: "Show completed reminders: off", group: "Do", keywords: "today checklist ticked checked done hide list" },
  { id: "results-clear", removes: true, title: "Clear earlier days' results (what wasn't done stays planned)", group: "Do", keywords: "missed yesterday skip not done result", },
  { id: "today-from-now", title: "Time range from now", group: "Do", keywords: "today slot select choose now until next event change" },
  { id: "today-log-time", title: "Log time on something else (not in the plan)", group: "Do", keywords: "today check in spent worked logged unplanned extra" },
  { id: "today-new-range", title: "New time range", group: "Do", keywords: "today slot select choose begin empty start end type change" },
  // on the open time range (slot-bar.tsx); "the task" is the selected one. Undo is the app's own
  { id: "range-only", title: "Time range: only the task", group: "Do", keywords: "slot focus whole range give" },
  { id: "range-toggle", title: "Time range: switch the task on or off", group: "Do", keywords: "slot split share add remove leave" },
  { id: "range-not-here", title: "Time range: not the task here", group: "Do", keywords: "slot leave skip remove free refill" },
  { id: "range-minutes", title: "Time range: set the task's time…", group: "Do", keywords: "slot minutes how much length split" },
  { id: "range-auto", title: "Time range: let shed decide the task's time", group: "Do", keywords: "slot minutes auto reset" },
  { id: "range-none", title: "Time range: no work here (on or off)", group: "Do", keywords: "slot clear empty free time off" },
  { id: "range-restore", title: "Time range: restore how it was when opened", group: "Do", keywords: "slot undo back revert cancel" },
  { id: "branches", title: "Branches", group: "Do", keywords: "versions history compare" },
  { id: "sync", title: "Sync", group: "Do", keywords: "account devices passphrase" },
  { id: "sync-override", title: "Clean sync and override from this device", group: "Do", keywords: "sync stuck error fails repair fix reset upload again bad piece" },
  { id: "plan-text", title: "Plan as text", group: "Do", keywords: "copy paste text format" },
  { id: "import", title: "Import a plan", group: "Do", keywords: "open file json" },
  { id: "export", title: "Export the plan", group: "Do", keywords: "save download file json backup" },
  { id: "ics", title: "Send to calendar (.ics)", group: "Do", keywords: "google calendar export ics" },
  { id: "notion", title: "Import from Notion", group: "Do", keywords: "csv notion" },
  { id: "tutorial", title: "Tour", group: "Do", keywords: "tutorial help guide" },
  { id: "keys", title: "Keyboard shortcuts", group: "Do", keywords: "keybindings hotkeys keymap keys bind" },
  { id: "plan-hours-only", title: "New plan: just hours a day…", group: "Do", keywords: "list days start over simple no routine empty begin" },
  { id: "plan-clear", removes: true, title: "Clear the plan", group: "Do", keywords: "new empty start over blank reset" },
  ...EXAMPLES.map((x): Command => ({ id: `example-${x.id}`, title: `Load example: ${x.label}`, group: "Do", keywords: "demo sample try" })),
  { id: "settings", title: "Desktop settings", group: "Do", keywords: "preferences options tray hotkeys login", desktop: true },
  // Desktop settings → Assistants (core/assistant-access.ts); they open Settings, which shows what is on now
  { id: "assistants-allow", title: "Assistants change the plan without asking: on / off", group: "Do", keywords: "mcp ai claude allow permission ask first settings", desktop: true },
  { id: "assistants-read-only", title: "Read only for assistants: on / off", group: "Do", keywords: "mcp ai claude permission block lock settings", desktop: true },
  { id: "window-hide", title: "Close the window (shed keeps running)", group: "Do", keywords: "hide tray minimize", desktop: true },
  { id: "quit", title: "Quit shed", group: "Do", keywords: "exit close", desktop: true },
  // (last, so the saved results of the others stay in their files: command-cases.ts deals them out in turns)
  { id: "timer-another", title: "Timer: another task the time went to…", group: "Do", keywords: "stop log add share split pick where" },
  // a project's progress as a picture that moves (progress-animation.ts, garage-view.ts)
  ...ANIMATIONS.map((a): Command => ({ id: `task-animation-${a.id}`, title: `Progress animation of the project: ${a.the}`, group: "Do", keywords: `${a.id === "car" ? "garage mechanic 3d" : "drawing sketch tree clock"} picture totem show progress task's`, arg: `${a.id} for` })),
  { id: "task-animation-random", title: "Progress animation of the project: any, at random", group: "Do", keywords: "picture drawing surprise pick another", arg: "any picture for" },
  { id: "task-animation-none", title: "Progress animation of the project: none", group: "Do", keywords: "garage car picture 3d totem remove off task's", arg: "no car for" },
  { id: "garage-open", title: "Progress animation: open it large", group: "Do", keywords: "garage car 3d drawing full screen big camera turn look", arg: "garage of" },
  { id: "garage-walk", title: "Garage: walk around in it", group: "Do", keywords: "progress animation car 3d free roam camera move explore" },
  { id: "garage-story", title: "Garage: the camera back to the story", group: "Do", keywords: "progress animation car 3d stop walking follow reset" },
  { id: "garage-replay", title: "Progress animation: play it from the start (again: stop)", group: "Do", keywords: "garage car 3d drawing replay again watch steps history" },
  { id: "animation-focus-on", title: "Progress animation behind Focus: on", group: "Do", keywords: "car garage picture show backdrop background" },
  { id: "animation-focus-off", title: "Progress animation behind Focus: off", group: "Do", keywords: "car garage picture hide backdrop background plain" },
  { id: "animation-pomodoro-on", title: "Progress animation in Pomodoro: on", group: "Do", keywords: "car garage picture show unfold" },
  { id: "animation-pomodoro-off", title: "Progress animation in Pomodoro: off (one line)", group: "Do", keywords: "car garage picture hide fold" },
  // a pomodoro's lengths (rhythm.ts), for the one going too
  { id: "pomodoro-lengths", title: "Pomodoro: focus and rest lengths…", group: "Do", keywords: "timer study break minutes custom options change set" },
  ...PRESETS.map((p): Command => ({ id: `pomodoro-lengths-${p.id}`, title: `Pomodoro lengths: ${p.name}, ${p.rhythm.focus}m and ${p.rhythm.rest}m`, group: "Do", keywords: `timer focus rest study break preset ${p.for}` })),
  // the desktop app's small window with what is on now, and its notifications (now-on.ts)
  { id: "small-window-on", title: "Small window with what is on now: on", group: "Do", keywords: "timer always on top desktop time left activity current show", desktop: true },
  { id: "small-window-off", title: "Small window with what is on now: off", group: "Do", keywords: "timer always on top desktop time left activity current hide", desktop: true },
  { id: "small-window-hide", title: "Small window: hide it until something else is on", group: "Do", keywords: "timer always on top desktop close now", desktop: true },
  // the large number of the timer's card and of the small window (now-on.ts)
  { id: "small-window-left", title: "Timer's large number: the time left", group: "Do", keywords: "small window countdown remaining show" },
  { id: "small-window-worked", title: "Timer's large number: the time worked", group: "Do", keywords: "small window count up done show" },
  { id: "small-window-clearer", title: "Small window: more see-through", group: "Do", keywords: "transparent opacity glass desktop", desktop: true },
  { id: "small-window-solid", title: "Small window: less see-through", group: "Do", keywords: "transparent opacity opaque desktop", desktop: true },
  { id: "notify-over-on", title: "Notify when a task's time, a block or the day's hours are over: on", group: "Do", keywords: "notification desktop done finished timer", desktop: true },
  { id: "notify-over-off", title: "Notify when a task's time, a block or the day's hours are over: off", group: "Do", keywords: "notification desktop done finished timer", desktop: true },
  // what moves the progress animations, and whose shows (progress-animation.ts, garage-view.ts)
  { id: "animation-moves-log", title: "Progress animation: moves when I log work", group: "Do", keywords: "car garage deliberate step see progress mode" },
  { id: "animation-moves-live", title: "Progress animation: moves as I work", group: "Do", keywords: "car garage continuous timer live progress mode" },
  { id: "animation-corner-on", title: "Progress animation in the corner when I log: on", group: "Do", keywords: "car garage small popup show" },
  { id: "animation-corner-off", title: "Progress animation in the corner when I log: off", group: "Do", keywords: "car garage small popup hide" },
  { id: "animation-show-project", title: "Progress animation in Focus: the project's, instead of the day's", group: "Do", keywords: "car garage which whose select task's", arg: "in Focus the picture of" },
  ...ANIMATIONS.map((a): Command => ({ id: `animation-day-${a.id}`, title: `The day's picture: ${a.the}`, group: "Do", keywords: "progress animation today drawing focus pomodoro pick" })),
  { id: "animation-day-random", title: "The day's picture: a different one each day", group: "Do", keywords: "progress animation today drawing focus pomodoro random shuffle surprise" },
  { id: "animation-show-day", title: "Progress animation in Focus: the day's", group: "Do", keywords: "car garage which whose today back" },
  // the rows of what a task waits for, in its panel (waits-table.tsx)
  { id: "task-waits-pick", title: "Waits for: pick every row in the task's panel", group: "Go to", keywords: "dependency dependencies after select all table several" },
  { id: "task-waits-amount", title: "Waits for: how much of the picked ones…", group: "Do", keywords: "dependency dependencies after percent half hours part rows several table" },
  { id: "task-waits-remove", title: "Waits for: stop waiting for the picked ones", group: "Do", keywords: "dependency dependencies after remove delete rows several table" },
  // the timer set right while it runs (timer-fix.ts)
  { id: "timer-fix", title: "Timer: set it right…", group: "Do", keywords: "correct change time forgot pause wrong began stopped break adjust" },
  { id: "timer-fix-began", title: "Timer: I began at…", group: "Do", keywords: "correct start earlier later forgot set right adjust" },
  { id: "timer-fix-break", title: "Timer: I had a break from… to…", group: "Do", keywords: "correct pause forgot set right adjust" },
  { id: "timer-fix-stopped", title: "Timer: I stopped at…", group: "Do", keywords: "correct end finish forgot set right adjust" },
  { id: "timer-fix-on", title: "Timer: I went on at… (after a pause)", group: "Do", keywords: "correct resume forgot set right adjust" },
  ...[5, 15].flatMap((m): Command[] => [
    { id: `timer-more-${m}`, title: `Timer: ${m} minutes more`, group: "Do", keywords: "correct add began earlier shorter pause set right adjust" },
    { id: `timer-less-${m}`, title: `Timer: ${m} minutes less`, group: "Do", keywords: "correct take off began later longer pause set right adjust" },
  ]),
  ...[5, 10, 15, 30].map((m): Command => ({ id: `timer-ago-${m}`, title: `Timer: I started ${m} minutes ago`, group: "Do", keywords: "began earlier forgot start late correct set right adjust" })),
  { id: "timer-fix-undo", title: "Timer: take back the last correction", group: "Do", keywords: "undo set right adjust" },
  { id: "small-window-usual", title: "Small window: its usual size", group: "Do", keywords: "resize reset smaller larger back desktop", desktop: true },
  // Keyboard shortcuts, found by pressing (keys-view.ts)
  { id: "keys-press", title: "Find a shortcut by pressing it…", group: "Do", keywords: "keybindings hotkeys keymap which what does this key do search listen" },
  // the large number (now-on.ts), the rest of it
  { id: "timer-number-task", title: "Timer's large number: this task's", group: "Do", keywords: "small window left worked show" },
  { id: "timer-number-day", title: "Timer's large number: the whole day's", group: "Do", keywords: "small window left worked hours today show" },
  { id: "timer-number-next", title: "Timer's large number: the next one round (left, worked, the day's)", group: "Do", keywords: "small window switch turn show" },
  // the rest of Review as insight (insights-more.ts)
  { id: "review-ahead", title: "Review: when there is time ahead", group: "Go to", keywords: sectionWords("ahead") },
  { id: "review-load", title: "Review: when the work happens", group: "Go to", keywords: sectionWords("load") },
  { id: "review-holding", title: "Review: what holds work up", group: "Go to", keywords: sectionWords("holding") },
  { id: "review-more", title: "Review: where more time could come from", group: "Go to", keywords: sectionWords("more") },
  { id: "review-routine", title: "Review: how the routine holds", group: "Go to", keywords: sectionWords("routine") },
  { id: "review-habits", title: "Review: what gets done, and what gets skipped", group: "Go to", keywords: sectionWords("habits") },
  { id: "review-estimates", title: "Review: estimates and pace", group: "Go to", keywords: sectionWords("estimates") },
  { id: "review-upkeep", title: "Review: keeping the plan up", group: "Go to", keywords: sectionWords("upkeep") },
  // open tasks nobody touched for a while (core/stale.ts)
  { id: "review-stale", title: "Review: going stale", group: "Go to", keywords: sectionWords("stale") },
  { id: "task-keep", title: "Keep the task: it isn't stale", group: "Do", keywords: "untouched days again reset still wanted review", arg: "keep" },
  { id: "task-let-go", title: "Drop the task and archive it", group: "Do", keywords: "stale give up let go cancel untouched", arg: "let go of" },
  { id: "stale-after", title: "List untouched tasks as going stale after… (days, or never)", group: "Do", keywords: "setting old forgotten remind" },
  // the sections of Review that had none (review-sections.ts)
  { id: "review-pick", title: "Review: pick a time", group: "Go to", keywords: sectionWords("pick") },
  { id: "review-after-end", title: "Review: what comes after the plan ends", group: "Go to", keywords: sectionWords("after-end") },
  { id: "review-by-routine", title: "Review: hours by routine", group: "Go to", keywords: sectionWords("by-routine") },
  { id: "review-areas", title: "Review: planned vs done, by area", group: "Go to", keywords: sectionWords("areas") },
  { id: "review-done", title: "Review: what was done", group: "Go to", keywords: sectionWords("done") },
  { id: "review-checklist", title: "Review: the checklist's streaks", group: "Go to", keywords: sectionWords("checklist") },
  { id: "review-next", title: "Review: coming up", group: "Go to", keywords: sectionWords("next") },
  // another calendar's file (calendar-import.ts)
  { id: "ics-in", title: "Import a calendar (.ics)…", group: "Do", keywords: "google outlook apple timetable university read file" },
];

/** The commands that work here: the desktop app's own only in it. */
export const availableCommands = () => (onDesktop() ? COMMANDS : COMMANDS.filter((c) => !c.desktop));

/** Runs a command: the planner, the header and the desktop bridge listen for it. */
export const runCommand = sendCommand;

/** The task a command was given (the palette's "project of thesis"), taken once by whoever runs it. */
let given: string | null = null;
export function runCommandOn(id: string, workId: string) {
  given = workId;
  try {
    sendCommand(id);
  } finally {
    given = null;
  }
}
export const takeCommandTarget = () => {
  const t = given;
  given = null;
  return t;
};
/** What a task command acts on when no task is given: the planner says (the selection). */
let defaultTarget: () => { id: string; name: string } | null = () => null;
export const setCommandTarget = (fn: () => { id: string; name: string } | null) => void (defaultTarget = fn);
export const commandTarget = () => defaultTarget();

const RECENT_KEY = "shed.palette.recent";

/** Commands used last on this device, most recent first. */
export function recentCommands(): string[] {
  try {
    const v = JSON.parse(kept.get(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function noteRecent(id: string) {
  kept.set(RECENT_KEY, JSON.stringify([id, ...recentCommands().filter((x) => x !== id)].slice(0, 6)));
}

/** A section the palette can jump to: `data-jump` on it (commands "jump-<id>"). */
export const JUMP_SIDEBAR = ["horizon", "typical-week", "recurring", "places", "events", "cycles", "colours", "markers", "known-changes", "approximate"] as const;
