import { startWithHours } from "./plan-files";
import { leaveRisk, makeRoom, riskToday, setKeepHours } from "./behind";
import { ARCHIVE_DAYS, readArchiveAfter } from "@/core/archive";
import type { CoarseMode } from "@/core/coarse";
import { newCycle } from "@/core/cycle";
import { todayISO } from "@/core/dates";
import { endMoveReview } from "@/core/end-move";
import { findEvents, type Hit } from "@/core/event-query";
import { fixedEndFor, rollingEnd } from "@/core/horizon";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { blockToDo } from "@/core/pomodoro";
import { onNow } from "@/core/timer";
import { projectOf } from "@/core/projects";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { dayResults } from "@/core/today";
import { letOverlap, waitingGroups } from "@/core/waiting";
import { setArchiveAfter } from "./archive";
import { setBacklogLooked } from "./backlog-looked";
import { readStaleAfter, setStaleAfter, staleAfter } from "./stale";
import { blockNow, type BlockTime } from "./block-time";
import { blockSays, blockStands, blockStatus, type Block, type BlockAction } from "./blocks";
import { setDatesShape } from "./calendar-shape";
import { JUMP_SIDEBAR, takeCommandTarget } from "./commands";
import { activate, closeOtherPanels, closeTab, cycleTab, focused, isView, moveTabBy, shown, split, type ViewId } from "./dock";
import { toggleFoldAll } from "./fold";
import { ANIMATIONS, chooseForDays, EACH_DAY, type DayChoice } from "./drawings";
import { nowFor, PLACES, runGarage, showPictureOf } from "./garage-view";
import { uid } from "./ids";
import { listenForKeys } from "./keys-view";
import { addLayout, changeLayout, chooseLayout, currentLayout, cycleLayout, layoutAt, removeLayout, resetLayout, restoreDefaultLayouts, saveLayout } from "./layouts";
import { pickedBlock, runMarks } from "./marks";
import { daysAsUsual, daysOn, followWeek, isListDay, makeListDays, makeTimelineDays, setListSort, setUsualKind, hoursByWeek, type ListSort } from "./list-day";
import { newCycleStart } from "./plan-edits";
import { nowOn, turnNumber } from "./now-on";
import { pomodoroAsked, pomodoroRun } from "./pomodoro";
import { pickProject, setMoves } from "./progress-animation";
import { runPomodoro } from "./pomodoro-commands";
import { isPomodoro, setRhythmNow } from "./pomodoro-view";
import { PRESETS } from "./rhythm";
import type { AskFor } from "./questions";
import { emptySections, showEmptySections } from "./review-empty";
import { toggleReviewTogether } from "./review-together";
import { ROUTINE_SHOW_ALL, showAllCategories } from "./routine-filter";
import { pickedRow, selectedTask } from "./selection";
import { partsMoved, settlePart } from "./waits-for";
import { selectionOwner, type Place } from "./selection-owner";
import type { RecordLog, Update } from "./session";
import { askSetting, setting } from "./settings";
import { undoFix } from "./timer-fix";
import { pending, runTimer, startOn, timerRun, timerState } from "./timer";
import { runExamCommand } from "./exam-work";
import { completedReminders, graphFollows, instantPlan, listPercents, paceLine, paceSpeeds, pomodoroCounts, progressInCorner, progressInTasks, progressInToday, remindExamWork, SEE, numberDay, numberLeft, smallWindow, smallWindowSee, tellWhenOver } from "./switches";
import { newProject, runTaskCommand } from "./task-commands";
import { setShowDone } from "./tree";
import { foldPart } from "./review-parts";
import { REVIEW_PARTS, REVIEW_SECTIONS, type ReviewPartId, type ReviewSection } from "./review-sections";
import { showing, showMode, showPomodoro, shows, showView } from "./views";

/**
 * What the commands (commands.ts) do, the same from the palette, the menus, keys and buttons. A command changes the
 * plan, the log, the selection or the layout itself; what only a UI can do (open a dialog, scroll to a part, put the
 * keys in a field) it asks of the `screen`. The commands of plan files, the desktop app, the graph and Routine's open
 * event run where those are (header.tsx, desktop-bridge.tsx, graph-view.tsx, week-pattern.tsx).
 */

/** The parts of Review a command or the status bar opens it at. */
export type ReviewPart = "behind" | ReviewSection | `part-${ReviewPartId}`;
/** What can be asked of the list of what events may give (review-gives.tsx), on the row last used in it. */
export type GiveAsk = "configure" | "never" | "shorter" | "skip" | "up" | "down" | "category";
/** The views with dates to go through, and what one is asked for. */
export type DatesView = "calendar" | "timeline" | "week";
export type DatesAsk = "today" | "month-next" | "month-prev" | "month-pick" | { date: string };
export type JumpTarget = (typeof JUMP_SIDEBAR)[number];

/** What a command asks of the UI. */
export interface Screen {
  /** in a text field, undo and redo are the text's own: true when it took them */
  undoText(which: "undo" | "redo"): boolean;
  /** the palette, with this in its search box, or on its new-task part */
  openPalette(o?: { query?: string; create?: boolean }): void;
  /** the lister of events and markers, from this search */
  openLister(query: string): void;
  /** the list to pick another task for the timer's time, at Stop */
  pickTimerTask(): void;
  /** an event or a marker found: where it is */
  openHit(h: Hit): void;
  startTour(): void;
  openSync(): void;
  /** forgets what the server has and sends this device's copy again; false when it has to be set up first */
  cleanSync(): boolean;
  /** what Selection shows: a task's panel, or nothing */
  edit(workId: string | null): void;
  /** the task's row in Tasks, scrolled to, and its panel */
  reveal(workId: string): void;
  /** the keys in the task's name, selected */
  rename(workId: string): void;
  /** the keys in the field for when the task's repeat stops (else what it repeats by) */
  editRepeatStop(): void;
  /** the project's colour, as a click on it */
  openColor(workId: string): void;
  /** the dialog that places tasks elsewhere */
  place(ids: string[]): void;
  /** why the plan is as it is */
  openIssues(): void;
  /** the view, brought to where this can be asked of it (a list's add, edit, text…) */
  askView(view: ViewId, ask: string): void;
  askDates(view: DatesView, ask: DatesAsk): void;
  /** Review at that part */
  openReview(part: ReviewPart): void;
  /** the dates Review covers: a preset, `next`, `prev`, or `pick` */
  reviewDates(ask: string): void;
  askGive(ask: GiveAsk): void;
  copyReview(): void;
  /** Selection, or the Time range tab, brought into sight */
  ensureSelection(place?: Place): void;
  /** a section of a view, scrolled to */
  jumpTo(target: JumpTarget): void;
  editCycleName(eventId: string): void;
  /** Settings asks about what a rolling end would move */
  askRolling(): void;
  /** the rows of what the open task waits for, with the keys on them */
  focusWaits(): void;
  /** the menu of views for a new tab */
  openNewTab(): void;
  /** the keys in the focused panel */
  focusPanel(): void;
  /** Find in the view with the keys */
  find(id: string): void;
  renameLayout(): void;
  /** a command on Today's own block or time range, run by Today once it shows */
  askToday(id: string): void;
  /** the command on the open time range; false with none open */
  onRange(id: string): boolean;
  editPomodoroLength(): void;
  /** the first of the lengths of focus and rest there, to type over */
  editPomodoroLengths(): void;
  notifyPomodoro(on: boolean): void;
  moveArea(d: 1 | -1): void;
  focusTopBar(): void;
}

/** The app as a command finds it. */
export interface Running {
  planId?: string;
  inputs: PlanInput | null;
  sched: Schedule | null;
  log: LogEntry[];
  update: Update;
  record: RecordLog;
  resolve: () => void;
  undo: () => void;
  redo: () => void;
  /** the task Selection shows, and the block it was opened from */
  editing: string | null;
  editBlock?: Block;
  blockTime: BlockTime;
  blockActions: (workId: string, b: Block) => BlockAction[];
  ask: AskFor;
  screen: Screen;
}

/** A task's name, one that a repeat or an event makes included. */
export const nameIn = (inputs: PlanInput | null, sched: Schedule | null, id: string) => inputs?.work.find((w) => w.id === id)?.name ?? sched?.buckets.find((b) => b.id === id)?.name ?? "this task";

/** What a command that also takes a task made by a repeat or an event acts on by default. */
const anySelected = (r: Running) => [selectedTask(), r.editing, pickedRow()].find((x): x is string => !!x) ?? null;

/** The palette's list commands: the view each is for, and what that view is asked to do. */
const LIST_COMMANDS: Record<string, [ViewId, string]> = {
  "list-add-event": ["events", "add:events"],
  "list-add-marker": ["markers", "add:markers"],
  "list-add-reminder": ["markers", "add:reminders"],
  "list-add-change": ["markers", "add:changes"],
  "list-add-holiday": ["markers", "add:holidays"],
  "list-add-known": ["markers", "add:known"],
  "list-add-routine": ["routines", "add:routines"],
  "list-add-range": ["routines", "add:ranges"],
  "plan-text": ["text", "focus"],
  "plan-text-load": ["text", "load"],
  "plan-text-copy": ["text", "copy"],
  "tasks-text": ["tasks", "text"],
};
/** The views that are lists; "Edit / Delete the listed item" act on the one showing. */
export const LIST_VIEWS: ViewId[] = ["events", "markers", "routines", "archived"];
/** The layouts' commands, by place. */
const LAYOUT_COMMANDS = ["view-today", "view-plan", "view-schedule", "view-review"];

type Run = (r: Running, id: string) => void;
/** The same, for several commands. */
const each = (ids: string[], run: Run) => Object.fromEntries(ids.map((id) => [id, run]));
/** What comes after `prefix` in a command's id. */
const rest = <T extends string>(id: string, prefix: string) => id.slice(prefix.length) as T;

const undoing: Record<string, Run> = {
  // (the timer set right is the last thing done: that, not the plan's last change)
  undo: (r) => void (r.screen.undoText("undo") || undoFix(r) || r.undo()),
  redo: (r) => void (r.screen.undoText("redo") || r.redo()),
  // one undo for everything: edits, check-ins, Done, branches, imports (core/undo.ts). These work on the plan even from the palette's box
  "undo-plan": (r) => void (undoFix(r) || r.undo()),
  "redo-plan": (r) => r.redo(),
};

/** The parts waited for whose percentage is of another length now: all of them, one way. */
function settleParts({ inputs, update, screen }: Running, id: string) {
  const moved = partsMoved(inputs!.work);
  if (moved.length) update((d) => moved.forEach((m) => settlePart(d, m, id === "parts-keep")));
  else screen.openIssues();
}
const plan: Record<string, Run> = {
  replan(r) {
    const t = todayISO();
    if (r.inputs?.replanFrom !== t) r.update((p) => void (p.replanFrom = t));
    r.resolve();
  },
  "plan-end-rolling"({ inputs, update, screen }) {
    // with something to ask (the "Moving the end" review), Settings asks it; else at once
    if (inputs && !inputs.horizon.rolling) {
      if (endMoveReview(inputs, rollingEnd(todayISO(), inputs.horizon.start))) screen.askRolling();
      else update((d) => void (d.horizon.rolling = true));
    }
    screen.jumpTo("horizon");
  },
  "plan-end-fixed"({ inputs, update, screen }) {
    if (inputs?.horizon.rolling) update((d) => void ((d.horizon.end = fixedEndFor(d, todayISO())), delete d.horizon.rolling));
    screen.jumpTo("horizon");
  },
  ...each(["far-days-auto", "far-days-always", "far-days-off"], (r, id) => {
    const mode = rest<CoarseMode>(id, "far-days-");
    r.update((d) => void (mode === "auto" ? delete d.coarse : (d.coarse = mode)));
  }),
  "archive-after": (r) =>
    void (async () => {
      const v = await r.ask({
        title: "Archive finished work after",
        hint: "A number of days, or never. Archived work leaves the views and the planning; the Archived view brings it back.",
        fields: [{ label: "Days", value: String(r.inputs?.archiveAfter ?? ARCHIVE_DAYS), placeholder: "30, or never" }],
        check: ([x]) => (readArchiveAfter(x) ? null : "A number of days (1 or more), or never."),
        ok: "Set",
      });
      if (v) r.update((d) => setArchiveAfter(d, readArchiveAfter(v[0])!));
    })(),
  "stale-after": (r) =>
    void (async () => {
      const v = await r.ask({
        title: "List a task as going stale after",
        hint: "A number of days with no edit and no time logged, or never. Review lists them, to archive, keep or finish.",
        fields: [{ label: "Days", value: String(r.inputs ? staleAfter(r.inputs) : ""), placeholder: "15, or never" }],
        check: ([x]) => (readStaleAfter(x) ? null : "A number of days (1 or more), or never."),
        ok: "Set",
      });
      if (v) r.update((d) => setStaleAfter(d, readStaleAfter(v[0])!));
    })(),
  "cycle-new"({ inputs, update, screen }) {
    if (!inputs) return;
    const made = uid();
    update((d) => void newCycle(d, newCycleStart(inputs), () => made));
    screen.jumpTo("cycles");
    screen.editCycleName(made);
  },
  "parts-keep": settleParts,
  "parts-follow": settleParts,
  "overlap-waiting"({ inputs, sched, update, screen }) {
    const ids = waitingGroups(inputs!, sched, todayISO()).map((g) => g.id);
    if (ids.length) update((d) => letOverlap(d, ids));
    screen.openIssues();
  },
  "results-clear"({ inputs, sched, log, record }) {
    // every earlier day's result cleared, as its Clear: skipped there, still planned from today
    if (!inputs) return;
    const items = dayResults(inputs, sched, log, todayISO()).filter((r) => r.back).flatMap((r) => r.notDone.map((m) => ({ ...m, date: r.date })));
    if (items.length) record(items.map((m) => entry({ kind: "checkin", workId: m.workId, date: m.date, hours: 0, block: "day", outcome: "skipped" })));
  },
  "project-new": newProject,
  "tasks-fold-all": ({ planId, inputs }) => inputs && toggleFoldAll(planId ?? "", inputs.work),
  "plan-hours-only": (r) => void startWithHours({ ask: r.ask, update: r.update, today: todayISO() }).then((ok) => ok && showMode("today")),
  ...each(["plan-days-list", "plan-days-timeline"], ({ update }, id) => update((d) => setUsualKind(d, id === "plan-days-list" ? "list" : "timeline"))),
};

const settings: Record<string, Run> = {
  // the Plan tab's and the graph's setting, for this plan on this device (tree.ts)
  ...each(["show-done-on", "show-done-off"], (r, id) => setShowDone(r.planId ?? "", id === "show-done-on")),
  ...each(["instant-plan-on", "instant-plan-off"], (_, id) => instantPlan.set(id === "instant-plan-on")),
  ...each(["graph-follow-on", "graph-follow-off"], (_, id) => graphFollows.set(id === "graph-follow-on")),
  ...each(["progress-today-on", "progress-today-off"], (_, id) => progressInToday.set(id === "progress-today-on")),
  ...each(["progress-tasks-on", "progress-tasks-off"], (_, id) => progressInTasks.set(id === "progress-tasks-on")),
  ...each(["pace-line-on", "pace-line-off"], (_, id) => paceLine.set(id === "pace-line-on")),
  ...each(["pace-speeds-on", "pace-speeds-off"], (_, id) => paceSpeeds.set(id === "pace-speeds-on")),
  ...each(["day-percent-on", "day-percent-off"], (_, id) => listPercents.set(id === "day-percent-on")),
  ...each(["small-window-on", "small-window-off"], (_, id) => smallWindow.set(id === "small-window-on")),
  ...each(["small-window-left", "small-window-worked"], (_, id) => numberLeft.set(id === "small-window-left")),
  ...each(["timer-number-task", "timer-number-day"], (_, id) => numberDay.set(id === "timer-number-day")),
  "timer-number-next": (r) => turnNumber(r.inputs && nowOn({ ...r, inputs: r.inputs }, pomodoroRun(), Date.now())),
  ...each(["small-window-clearer", "small-window-solid"], (_, id) => smallWindowSee.set(smallWindowSee.get() + (id === "small-window-clearer" ? 2 : -2) * SEE.step)),
  ...each(["notify-over-on", "notify-over-off"], (_, id) => tellWhenOver.set(id === "notify-over-on")),
  ...each(["exam-link", "exam-none"], (r, id) => runExamCommand(id, { inputs: r.inputs, update: r.update, say: r.blockTime.say }, todayISO())),
  ...each(["exam-work-on", "exam-work-off"], (_, id) => remindExamWork.set(id === "exam-work-on")),
  ...each(["reminders-completed-on", "reminders-completed-off"], (_, id) => completedReminders.set(id === "reminders-completed-on")),
  ...Object.fromEntries(Object.entries(PLACES).flatMap(([place, { shows: s }]) => [`animation-${place}-on`, `animation-${place}-off`].map((id) => [id, () => s.set(id.endsWith("-on"))]))),
  ...each(["animation-moves-log", "animation-moves-live"], (_, id) => setMoves(id === "animation-moves-log")),
  ...each(["animation-corner-on", "animation-corner-off"], (_, id) => progressInCorner.set(id === "animation-corner-on")),
  ...each([EACH_DAY, ...ANIMATIONS.map((a) => a.id)].map((x) => `animation-day-${x}`), (_, id) => chooseForDays(id.slice("animation-day-".length) as DayChoice)),
  "animation-show-day": () => pickProject(null),
  "animation-show-project"(r) {
    const given = takeCommandTarget();
    const { inputs, sched, log } = r;
    const on = given ?? anySelected(r);
    if (!inputs) return;
    const project = on && projectOf(inputs.work, on)?.id;
    if (!project) return r.blockTime.say?.("Select a task of the project first.");
    showPictureOf(project, nowFor(inputs, sched, log), r.blockTime.say);
  },
  [ROUTINE_SHOW_ALL]: () => showAllCategories(),
};

const opening: Record<string, Run> = {
  search: ({ screen }) => screen.openPalette(),
  add: ({ screen }) => screen.openPalette({ create: true }),
  "browse-events": ({ screen }) => screen.openLister(""),
  "next-exam"({ inputs, screen }) {
    const [hit] = inputs ? findEvents("next exam", inputs, todayISO()).hits : [];
    if (hit) screen.openHit(hit);
    else screen.openLister("exam");
  },
  tutorial({ screen }) {
    showMode("plan");
    screen.startTour();
  },
  sync: ({ screen }) => screen.openSync(),
  // signed in and unlocked: ask, then clean; otherwise the Sync dialog, to get there first
  "sync-override": ({ screen }) => void (screen.cleanSync() || screen.openSync()),
  keys: () => showView("keys"),
  "keys-press": () => (showView("keys"), listenForKeys(true)),
  // the open event's editor focuses its field (week-pattern.tsx); Routine comes up if it's closed
  ...each(["event-routine", "event-copy-routine", "event-skip-routine"], () => showView("routine")),
  ...each(["calendar-days", "calendar-one-week"], (_, id) => {
    setDatesShape(id === "calendar-days" ? "month" : "week");
    showView("calendar");
  }),
  "area-next": ({ screen }) => screen.moveArea(1),
  "area-prev": ({ screen }) => screen.moveArea(-1),
  "area-topbar": ({ screen }) => screen.focusTopBar(),
};

const lists: Record<string, Run> = {
  ...each(Object.keys(LIST_COMMANDS), ({ screen }, id) => screen.askView(...LIST_COMMANDS[id])),
  // a row that isn't on screen isn't restored: the view opens first
  "archive-restore": ({ screen }) => screen.askView("archived", shows("archived") ? "show" : "focus"),
  ...each(["list-edit", "list-delete", "list-text", "list-show", "list-pick-all"], ({ screen }, id) => {
    // the list in the focused panel, else one that shows
    const view = showing().find((v) => LIST_VIEWS.includes(v));
    if (view && !(view === "archived" && id === "list-show")) screen.askView(view, rest(id, "list-"));
  }),
};

const review: Record<string, Run> = {
  ...each(REVIEW_SECTIONS.map(([p]) => `review-${p}`), ({ screen }, id) => screen.openReview(rest(id, "review-"))),
  "review-backlog"({ screen, planId }) {
    screen.openReview("backlog");
    setBacklogLooked(planId, todayISO());
  },
  "backlog-looked": ({ planId }) => setBacklogLooked(planId, todayISO()),
  "review-copy"({ screen }) {
    screen.openReview("summary");
    screen.copyReview();
  },
  ...each(REVIEW_PARTS.map((p) => `review-part-${p.id}`), ({ screen }, id) => screen.openReview(rest(id, "review-"))),
  ...each(REVIEW_PARTS.map((p) => `review-fold-${p.id}`), ({ screen }, id) => {
    const part: ReviewPartId = rest(id, "review-fold-");
    foldPart(part);
    screen.openReview(`part-${part}`);
  }),
  "review-empty"() {
    showView("review");
    showEmptySections(emptySections().size < REVIEW_PARTS.length);
  },
  "review-together"() {
    showView("review");
    toggleReviewTogether();
  },
};

const layouts: Record<string, Run> = {
  ...each(LAYOUT_COMMANDS, (_, id) => {
    // Alt+1…: the layout in that place
    const at = layoutAt(LAYOUT_COMMANDS.indexOf(id));
    if (at) chooseLayout(at);
  }),
  "tab-next": () => changeLayout((l) => cycleTab(l, 1)),
  "tab-prev": () => changeLayout((l) => cycleTab(l, -1)),
  "tab-move-next": () => changeLayout((l) => moveTabBy(l, 1)),
  "tab-move-prev": () => changeLayout((l) => moveTabBy(l, -1)),
  "panel-split-right": () => changeLayout((l) => split(l, focused(l).id, "right")),
  "panel-split-down": () => changeLayout((l) => split(l, focused(l).id, "down")),
  "tab-new": ({ screen }) => screen.openNewTab(),
  ...each(["tab-1", "tab-2", "tab-3", "tab-4"], ({ screen }, id) => {
    changeLayout((l) => {
      const p = focused(l);
      const v = p.tabs[Number(rest(id, "tab-")) - 1];
      return v ? activate(l, p.id, v) : l;
    });
    // the keys follow to the panel's new view
    screen.focusPanel();
  }),
  "panel-close-others": () => changeLayout(closeOtherPanels),
  "tab-close": () => changeLayout((l) => (focused(l).active ? closeTab(l, focused(l).active!) : l)),
  "layout-reset": () => resetLayout(),
  "layout-save": () => saveLayout(),
  "layout-next": () => cycleLayout(1),
  "layout-prev": () => cycleLayout(-1),
  ...each(["layout-new", "layout-duplicate"], ({ screen }, id) => {
    addLayout({ copy: id === "layout-duplicate" });
    screen.renameLayout();
  }),
  "layout-rename": ({ screen }) => screen.renameLayout(),
  "layout-remove": () => removeLayout(),
  "layout-defaults": () => restoreDefaultLayouts(),
  ...each(["find-in-view", "find-next", "find-prev", "find-match"], ({ screen }, id) => screen.find(id)),
};

/** The commands with an id of their own… */
const COMMAND: Record<string, Run> = { ...undoing, ...plan, ...settings, ...opening, ...lists, ...review, ...layouts, ...each(["today-from-now", "today-new-range", "today-log-time", "today-event", "trip-leave", "trip-set-off", "trip-home"], onToday) };

/** …and those that are many of a kind. */
const KINDS: [prefix: string, run: Run][] = [
  ["task-", (r, id) => runTaskCommand(id, r, takeCommandTarget())],
  ["block-", onBlock],
  ["pomodoro-", onPomodoro],
  ["marks-", onMarks],
  ["garage-", onGarage],
  ["day-sort-", (_, id) => setListSort(rest<ListSort>(id, "day-sort-"))],
  ["day-", onDay],
  ["timer-", onTimerDo],
  [
    "range-",
    (r, id) => {
      // with no time range open: a new one, which these act on
      if (!r.screen.onRange(id)) onToday(r, "today-new-range");
    },
  ],
  [
    "dates-",
    ({ screen }, id) => {
      const view = showing().find((v): v is DatesView => v === "calendar" || v === "timeline" || v === "week") ?? "calendar";
      showView(view);
      screen.askDates(view, rest<"today">(id, "dates-"));
    },
  ],
  [
    "give-",
    ({ screen }, id) => {
      screen.openReview("give");
      screen.askGive(rest(id, "give-"));
    },
  ],
  ["review-range-", ({ screen }, id) => screen.reviewDates(rest(id, "review-range-"))],
  [
    "open-",
    ({ screen }, id) => {
      const v = rest(id, "open-");
      if (!isView(v)) return;
      if (v === "selection" || v === "range") screen.ensureSelection(v);
      else showView(v);
    },
  ],
  // to one setting, with the keys on it (settings.ts). Desktop settings' dialog is the desktop app's to open (desktop-bridge.tsx)
  [
    "setting-",
    (_, id) => {
      const s = setting(rest(id, "setting-"));
      if (!s || s.go) return;
      if (s.where === "settings") showView("plan-settings");
      askSetting(s.where, s.id);
    },
  ],
  ["jump-", ({ screen }, id) => JUMP_SIDEBAR.includes(rest(id, "jump-")) && screen.jumpTo(rest(id, "jump-"))],
];

const runOf = (id: string): Run | undefined => COMMAND[id] ?? KINDS.find(([prefix]) => id.startsWith(prefix))?.[1];
/** Whether a command is one of these, not one that belongs elsewhere. */
export const carriesOut = (id: string) => !!runOf(id);
/** Runs a command (commands.ts). One that belongs elsewhere does nothing here. */
export const carryOut = (id: string, r: Running) => runOf(id)?.(r, id);

/** Today's time range (Focus has none): Today where it shows, else the Today layout. */
function onToday({ screen }: Running, id: string) {
  if (!shows("today")) showMode("today");
  screen.askToday(id);
}

/** Which kind the days are, and their hours; the rest is about the list itself, which Today has. */
function onDay(r: Running, id: string) {
  const { inputs, sched, log, update, resolve, ask, screen } = r;
  if (!inputs) return;
  const n = new Date();
  const today = todayISO(n);
  const p = { inputs, sched, log, update, resolve, ask, today, now: n.getHours() * 60 + n.getMinutes(), onTimer: pending(timerRun(), log, today, n.getTime())?.hours };
  const dates = daysOn(inputs, p.today);
  if (id === "day-list" || id === "day-hours") return void makeListDays(p, dates);
  if (id === "day-week-hours") {
    if (!dates.some((x) => hoursByWeek(inputs, x) !== null)) return r.blockTime.say?.("Its hours are your week's already, or it isn't a List day.");
    return followWeek(p, dates);
  }
  if (id === "day-timeline") return makeTimelineDays(p, dates);
  if (id === "day-usual") return daysAsUsual(p, dates);
  if (id === "day-keep-on" || id === "day-keep-off") return update((d) => setKeepHours(d, id === "day-keep-on"));
  if (id.startsWith("day-risk-")) {
    const risk = riskToday(p);
    if (!risk) return r.blockTime.say?.("No deadline is at risk today.");
    if (id === "day-risk-leave") return leaveRisk(risk.workId, today);
    if (id === "day-risk-deadline") return runTaskCommand("task-set-deadline", r, risk.workId.split("@")[0]);
    return void (makeRoom(p, risk) || r.blockTime.say?.("Today is too short for that: move the deadline, or other days get more."));
  }
  if (!shows("today", "focus") || (["day-add", "day-have"].includes(id) && !shows("today"))) showMode("today");
  screen.askToday(id);
}

function onBlock(r: Running, id: string) {
  const { sched, log, editing, editBlock, screen } = r;
  // the block picked where blocks show, else Selection's; else Today's: its marked row, or the one on now
  const p = shows("today", "week") ? pickedBlock() : null;
  const on =
    p && blockStands(sched, log, p.workId, p)
      ? { workId: p.workId, block: blockNow<Block>(sched, log, p.workId, blockOf(p)) }
      : selectionOwner() === "task" && editing && editBlock
        ? { workId: editing, block: editBlock }
        : null;
  if (on) {
    const a = r.blockActions(on.workId, on.block).find((x) => x.keys === `cmd:${id}`);
    return a ? a.run() : r.blockTime.say?.(blockSays(id, nameIn(r.inputs, sched, on.workId), on.block, blockStatus(log, on.workId, on.block)));
  }
  // Today or Focus where either shows (the one showing runs it), else the Today layout
  if (!shows("today", "focus")) showMode("today");
  screen.askToday(id);
}
const blockOf = (p: Block): Block => ({ date: p.date, start: p.start, end: p.end, ...(p.parts && { parts: p.parts }) });

/** The timer's commands; what it shows is in Today. */
function onTimerDo(r: Running, id: string, given = takeCommandTarget()) {
  const { inputs, sched, log, record, update, resolve, blockTime } = r;
  if (!inputs) return;
  const show = () => void (shows("today", "focus", "pomodoro") || showMode("today"));
  runTimer(id, { inputs, sched, log, record, update, resolve, name: (x) => nameIn(inputs, sched, x), target: given ?? (id === "timer-toggle" || id === "timer-add" || id === "timer-start" || id === "timer-focus" || id === "timer-open" ? anySelected(r) : null), show, another: () => r.screen.pickTimerTask(), say: blockTime.say });
}
/** Pomodoro is the timer with rests while a timer is on, and on a List day, which has no blocks to go through. */
const AS_TIMER: Record<string, string> = { "pomodoro-now": "timer-focus", "pomodoro-pause": "timer-pause", "pomodoro-skip": "timer-skip", "pomodoro-stop": "timer-stop", "pomodoro-split": "timer-focus", "pomodoro-whole": "timer-open", "pomodoro-done": "timer-log", "pomodoro-partly": "timer-log", "pomodoro-discard": "timer-discard" };

function onPomodoro(r: Running, id: string) {
  const given = takeCommandTarget();
  const { inputs, sched, log, record, update, resolve, editing, screen } = r;
  if (!inputs) return;
  const now = Date.now();
  if (id.startsWith("pomodoro-lengths")) {
    const preset = PRESETS.find((x) => id === `pomodoro-lengths-${x.id}`);
    if (preset) return setRhythmNow(preset.rhythm);
    showPomodoro();
    return screen.editPomodoroLengths();
  }
  if (id === "pomodoro-counts-on" || id === "pomodoro-counts-off") {
    pomodoroCounts.set(id === "pomodoro-counts-on");
    if (timerState(timerRun(), log, now) === "going") onTimerDo(r, id === "pomodoro-counts-on" ? "timer-counts-on" : "timer-counts-off", null);
    return;
  }
  const timing = timerState(timerRun(), log, now);
  // on or off from anywhere: nothing opens unless there is something to say there
  const quiet = id === "pomodoro-toggle";
  if (quiet) {
    if (isPomodoro(pomodoroRun(), now)) {
      if (!timing) return onPomodoro(r, "pomodoro-stop");
      onTimerDo(r, "timer-open", null);
      return r.blockTime.say?.("Pomodoro off: the timer goes on without rests. S stops it.");
    }
    id = "pomodoro-now";
  }
  /** the block to go through on a Timeline day; with none left, the pomodoro is the timer's, on what is selected or on nothing yet */
  const minute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const block = blockToDo(sched, viewLog(log), todayISO(), minute);
  // from anywhere: what is selected goes before a block that isn't on now
  const mine = given ?? anySelected(r);
  if (quiet && !timing && mine && !(block && block.block.start <= minute && minute < block.block.end) && !viewLog(log).done.has(mine) && !inputs.work.some((w) => w.parent === mine)) id = "pomodoro-start";
  /** nothing opened: what it is on is said */
  const said = () => {
    const run = pomodoroRun();
    if (quiet && isPomodoro(run, Date.now())) r.blockTime.say?.(run.timer && !onNow(run).length ? "Pomodoro on nothing yet: press a task when you know." : `Pomodoro on “${run.name}”.`);
  };
  const starts = id === "pomodoro-start" || id === "pomodoro-now";
  if (!id.startsWith("pomodoro-notify") && (timing || (starts && isListDay(inputs, todayISO())) || (id === "pomodoro-now" && !block))) {
    const on = mine;
    if (id === "pomodoro-start" && on) return void (startOn({ inputs, sched, log, record, update, resolve, name: (x) => nameIn(inputs, sched, x), show: showPomodoro, say: r.blockTime.say }, [on], "focus"), said());
    return AS_TIMER[id] ? (onTimerDo(r, AS_TIMER[id], on), said()) : showPomodoro();
  }
  // any task, one a repeat or an event makes included
  const target = mine;
  const p = pickedBlock();
  const picked = p?.workId === target ? p : editing === target ? r.editBlock : undefined;
  runPomodoro(id, {
    inputs,
    sched,
    log,
    record,
    update,
    resolve,
    name: (x) => nameIn(inputs, sched, x),
    target,
    picked: picked && blockOf(picked),
    show: quiet ? () => {} : showPomodoro,
    notify: screen.notifyPomodoro,
    editLength: screen.editPomodoroLength,
    say: r.blockTime.say,
  });
  // another one has time to settle first: that is asked there
  if (quiet && (pomodoroAsked() || !isPomodoro(pomodoroRun(), now))) showPomodoro();
  else said();
}

/** A project's progress animation in the large. */
function onGarage(r: Running, id: string) {
  const given = takeCommandTarget();
  const { inputs, sched, log } = r;
  if (!inputs) return;
  const on = given ?? anySelected(r);
  runGarage(id, { now: nowFor(inputs, sched, log), target: (on && projectOf(inputs.work, on)?.id) || given, given: !!given, say: r.blockTime.say });
}

function onMarks(r: Running, id: string) {
  const given = takeCommandTarget();
  if (!r.inputs) return;
  runMarks(id, {
    inputs: r.inputs,
    sched: r.sched,
    // any task, one a repeat or an event makes included
    selected: anySelected(r),
    given,
    ask: () => r.screen.openPalette({ query: "$" }),
    show: () => {
      if (!shown(currentLayout()).some((v) => v === "today" || v === "week" || v === "timeline" || v === "calendar")) showView("week");
    },
  });
}
