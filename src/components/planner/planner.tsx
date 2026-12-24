"use client";

import "@/lib/device";
import { setDay } from "@/core/date-ref";
import { seriesOf, setStop, stopAt } from "@/core/repeat-stop";
import { findEvents, hitRef, type Hit } from "@/core/event-query";
import { EventLister } from "./event-lister";
import { confirmDelete } from "./confirm";
import { ConfirmHost } from "./confirm";
import dynamic from "next/dynamic";
import { startTransition, useEffect, useRef, useState, type ComponentProps } from "react";
import { AvailabilityPanel, type AvailabilityPart } from "./availability-panel";
import { setDatesShape } from "@/logic/calendar-shape";
import { ROUTINE_SHOW_ALL, showAllCategories } from "@/logic/routine-filter";
import { RoutinesPanel } from "./routines-section";
import { EventsView, MarkersView, RoutinesView } from "./list-views";
import type { ListRequest } from "./lister-view";
import { PlanTextView } from "./text-view";

const SETTINGS_PARTS: AvailabilityPart[] = ["horizon", "approximate"];
/** Where each section (`data-jump`) is, for the palette's "go to". */
const JUMP_VIEWS: Record<(typeof JUMP_SIDEBAR)[number], ViewId> = {
  horizon: "plan-settings",
  approximate: "plan-settings",
  places: "places",
  cycles: "routine",
  colours: "calendar",
  recurring: "routines",
  "typical-week": "routines",
  events: "events",
  markers: "markers",
  "known-changes": "markers",
};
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
};
/** The views that are lists; "Edit / Delete the listed item" act on the one showing. */
const LIST_VIEWS: ViewId[] = ["events", "markers", "routines", "archived"];
import { useKeylists } from "./roving";
import { RENAME_EVENT, WorkDetails, WorkPanel } from "./work-panel";
import { setMoreSettings, TaskEditor } from "./task-editor";
import { setShowDone, showDoneIn } from "@/logic/tree";
import { addBelow, addPart, groupWorkSet, hasChildren, indentWorkSet, moveWorkSet, outdentWorkSet, placeWorkSet, removeWork } from "@/core/work";
import { PALETTE, uid } from "./fields";
import { useAsk } from "./ask";
import { Header } from "./header";
import { ModifierBar } from "./modifier-bar";
import { DayDetail, Explanation, IssuesBanner } from "./results";
import type { Brush } from "./timeline";
import { TimelineView } from "./timeline-view";
import { Tour } from "./tour";
import { tutorialSteps } from "./tutorial-steps";
import { usePlanner } from "./use-planner";
import { type RecordLog } from "@/logic/session";
import { Zone } from "./prof-zone";
import { WeekView } from "./week-view";
import { TodayView } from "./today-view";
import { useNow, useToday } from "./use-now";
import { catchUpLists, dayOverview, dayResults } from "@/core/today";
import { FreeNote } from "./free-note";
import type { FreeAnswer } from "@/logic/free-check";
import { TaskBrowser } from "./task-browser";
import { DesktopBridge, type Reveal } from "./desktop-bridge";
import { MENU_EVENT } from "@/lib/desktop-events";
import { newCycle } from "@/core/cycle";
import { focusCycleName, newCycleStart } from "./cycle-editor";
import { JUMP_SIDEBAR, runCommand, setCommandTarget, takeCommandTarget } from "@/logic/commands";
import { actionOf } from "@/logic/keymap";
import { comboOf, hasCommandModifier, worksWhileTyping } from "@/core/keys";
import { KeysView } from "./keys-dialog";
import { blockNow, useBlockTime } from "./use-block-time";
import { rangeCommand } from "./slot-bar";
import { blockSays, blockStands, blockStatus, useBlockActions, type Block } from "./block-actions";
import { BranchesPanel } from "./branches-panel";
import { markJustMade } from "@/logic/just-made";
import { focusSelected, pickedRow, pickRow, selectedTask, selectedTasks, selectTask } from "@/logic/selection";
import { usePickedRow, useSelectedTask } from "./use-stores";
import { cycleArea, focusTopBar } from "./areas";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { acceptEntry, changesSinceAccepted } from "@/core/accept";
import { completedReminders, graphFollows, instantPlan } from "@/logic/switches";
import { noteBlock, onPickBlock, pickedBlock, runMarks } from "@/logic/marks";
import { MarkBar } from "./mark-bar";
import { runPomodoro } from "./pomodoro-actions";
import { PomodoroNotifier, PomodoroView } from "./pomodoro-view";
import { MarkPlan } from "./mark-find";
import { ARCHIVE_DAYS, archiveProblem, archiveWork, isArchived, onWholePlan, readArchiveAfter } from "@/core/archive";
import { ArchiveView, setArchiveAfter } from "./archive-view";
import type { CoarseMode } from "@/core/coarse";
import { endMoveReview } from "@/core/end-move";
import { fixedEndFor, rollingEnd } from "@/core/horizon";
import { fieldInfo, fieldProblem, fieldText, readField, type TaskField } from "@/core/task-fields";
import { projectOf } from "@/core/projects";
import { countsFromDone, doneToday, setFromDone, toggleDoneToday } from "@/core/reminders";
import type { PlanInput, Work } from "@/core/schema";
import { fmtH, type Schedule } from "@/core/schedule";
import { PlaceDialog } from "./place-dialog";
import { MoveNote, useEdits } from "./move-note";
import { addDays, daysBetweenInclusive, formatShort, todayISO } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { askDates, type DatesView } from "./date-nav";
import { setBacklogLooked } from "@/logic/backlog-looked";
import { askGive, type GiveAsk } from "./review-gives";
import { ReviewView } from "./review-view";
import { toggleReviewTogether } from "@/logic/review-together";
import { WaitingGroups } from "./waiting-note";
import { letOverlap, waitingGroups } from "@/core/waiting";
import { presetRange, stepRange, type ReviewPreset, type ReviewRange } from "@/core/review";
import { ScheduleView } from "./schedule-view";
import { applyFix } from "@/core/overcommit";
import { SyncBar } from "./sync-bar";
import { cleanSyncFromHere, SyncButton, SyncDialog } from "./sync-dialog";
import { useSync } from "./use-sync";
import { LiveDock, openNewTabMenu } from "./dock";
import { FIND_COMMANDS, FIND_VIEWS, findInView, focusSearch, type FindView } from "./view-find";
import { KeyHints, viewHints } from "./key-hints";
import { cn } from "@/lib/utils";
import { PlacesSection } from "./places-section";
import { activate, closeOtherPanels, closeTab, cycleTab, focused, isPin, isView, type Layout, moveTabBy, openView, panelOf, pinOf, shown, split, type ViewId, viewTitle } from "@/logic/dock";
import { addLayout, changeLayout, chooseLayout, currentLayout, cycleLayout, hasLayout, layoutAt, layoutWith, removeLayout, resetLayout, restoreDefaultLayouts, saveLayout } from "@/logic/layouts";
import { useLayoutFact } from "./use-layouts";
import { LAYOUT_KEYS, startLayoutRename } from "./layout-tabs";
import { claimSelection, onClaimSelection, releaseSelection, selectionOwner, SelectionTarget, useSelectionOwner, type Place } from "./selection-slot";

type SideTab = "buckets" | "availability";
// the old Plan tabs, as the tour and commands still name them
type View = "weeks" | "calendar" | "heatmap" | "explain" | "graph";

// React Flow + ELK load only when the Graph tab is opened
const GraphView = dynamic(() => import("./graph-view").then((m) => m.GraphView), {
  ssr: false,
  loading: () => <p className="p-4 text-sm text-muted-foreground">Loading graph…</p>,
});

/** (Out here because of its `try`: with it in the planner, the React Compiler skips the whole planner, and every view renders on every change.) */
function openSwatch(el: HTMLInputElement) {
  el.focus();
  try {
    el.showPicker();
  } catch {
    // the browser wants a key or a click of its own: the swatch has the keys
  }
}

/** Tasks and the graph with the row they mark: they listen for it themselves, so picking another one renders them alone. */
function TasksOutline(props: Omit<ComponentProps<typeof WorkPanel>, "selectedId">) {
  const selected = useSelectedTask();
  const picked = usePickedRow();
  return <WorkPanel {...props} selectedId={selected ?? picked} />;
}
function GraphOnPicked(props: Omit<ComponentProps<typeof GraphView>, "selectedWork">) {
  return <GraphView {...props} selectedWork={usePickedRow()} />;
}

/** (The planner can't read the date itself: its page is prepared when the app is built.) */
function TodaysLister(props: Omit<ComponentProps<typeof EventLister>, "today">) {
  return <EventLister {...props} today={useToday()} />;
}

const PROMPT_KEY = "shed.tutorialPrompt";
type Mode = "today" | "plan" | "schedule" | "review";

/** The app is the window: while it's open the page never scrolls, even when a popover sticks out past an edge. */
function useNoPageScroll() {
  useEffect(() => {
    const els = [document.documentElement, document.body];
    const before = els.map((e) => e.style.overflow);
    els.forEach((e) => (e.style.overflow = "hidden"));
    return () => els.forEach((e, i) => (e.style.overflow = before[i]));
  }, []);
}

/** narrow screens (below lg): one panel with the layout's tabs (dock.tsx) */
function useNarrow() {
  const q = "(max-width: 1023px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return !!narrow;
}

/** The app: a header, the window as panels of views (dock.ts, the layouts in logic/layouts.ts), a status bar. */
export function Planner() {
  const { tree, log, fullLog, inputs, sched, free, solving, refining, solveError, update: change, act, record, replacePlan, resolve, storage, damaged, allInputs, archived, current, applyIncoming, undo, redo, canUndo, canRedo } = usePlanner();
  // every edit is counted, for the note on a task moved to a project it's at odds with (move-note.tsx)
  const [update, edits] = useEdits(change);
  // what can be done to a block picked in any view, in Selection and by the block commands' keys
  const nameOf = (id: string) => inputs?.work.find((w) => w.id === id)?.name ?? sched?.buckets.find((b) => b.id === id)?.name ?? "this task";
  // a block's day, start and length, changed from any view, by a command or by `$ +30m` (use-block-time.tsx)
  const blockTime = useBlockTime({
    inputs,
    sched,
    log,
    update,
    resolve,
    undo,
    name: nameOf,
    // Selection stays on the block where it is now
    onChanged: (id, from, to) => {
      setEditFrom((f) => (f?.block && editing === id && f.block.date === from.date && f.block.start === from.start ? { block: { date: to.date, start: to.start, end: to.end } } : f));
      const at = pickedBlock();
      if (at?.workId === id && at.date === from.date && at.start === from.start) noteBlock({ workId: id, ...to });
    },
  });
  const blockActions = useBlockActions({
    time: blockTime.time,
    inputs,
    sched,
    log,
    record,
    update,
    resolve,
    name: nameOf,
  });
  // sync between devices (use-sync.ts): the header shows it, the dialog sets it up
  const sync = useSync({ tree, fullLog, current, applyIncoming, replacePlan });
  // Up and Down between the rows of every list (Today's agenda, Review, Schedule's lists)
  useKeylists();
  const [syncOpen, setSyncOpen] = useState(false);
  const [firstRunSeen, setFirstRunSeen] = useState(false);
  // the layout (Today, Plan, Setup, Review or one of yours) and its panels
  const narrow = useNarrow();
  useNoPageScroll();
  // the task browser (Ctrl+K, /, or the search icon in the top bar)
  const [browserOpen, setBrowserOpenState] = useState(false);
  const [browserCreate, setBrowserCreate] = useState(false);
  // what the palette's search starts with: ">" from Ctrl+Shift+P
  const [browserQuery, setBrowserQuery] = useState("");
  // Move the task to… (the command): the task being placed
  // Move to…: the task, or the selected set (they land one after another)
  const [placingIds, setPlacingIds] = useState<string[] | null>(null);
  // the lister of events and markers: what it starts from, and the task date the pick is for
  const [lister, setLister] = useState<{ query: string; pickFor?: { workId: string; field: "deadline" | "start" } } | null>(null);
  const setBrowserOpen = (o: boolean | ((p: boolean) => boolean)) => {
    setBrowserOpenState(o);
    if (o === false) {
      setBrowserCreate(false);
      setBrowserQuery("");
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      // keys from the keymap (keymap.ts; changed in Keyboard shortcuts): undo and redo are in use-planner.ts
      // a row or the palette's tree used the key already (its own task moves)
      if (e.defaultPrevented) return;
      const id = actionOf(e, "global", typing);
      // a command on the task while typing in another field would surprise (the outline and the tree have their
      // own moves); Rename (F2) works there too: in the task's own name field it selects the name
      if (typing && id?.startsWith("cmd:task-") && id !== "cmd:task-rename") return;
      // a single letter while a dialog is open (Sync, Keyboard shortcuts…) is meant for the dialog, not the task
      if ((id?.startsWith("cmd:task-") || id?.startsWith("cmd:marks-")) && !worksWhileTyping(comboOf(e) ?? "") && document.querySelector('[data-slot="dialog-content"]')) return;
      // nor is a search of the view behind it, the browser's own (Ctrl+F, F3) included
      if (id?.startsWith("cmd:find-") && document.querySelector('[data-slot="dialog-content"]')) return e.preventDefault();
      if (id === "palette-commands") {
        e.preventDefault();
        setBrowserQuery(">");
        setBrowserOpen(true);
      } else if (id === "palette-task") {
        e.preventDefault();
        setBrowserQuery("$");
        setBrowserOpen(true);
      } else if (id === "palette-open") {
        e.preventDefault();
        setBrowserQuery("");
        // a key without Ctrl/Alt ("/") only opens; Ctrl+K also closes
        setBrowserOpen((o) => (hasCommandModifier(comboOf(e) ?? "") ? !o : true));
      } else if (id?.startsWith("cmd:")) {
        e.preventDefault();
        runCommand(id.slice(4));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // the old modes: the starting layout of that name while you have it, else the mode's main view wherever it is
  const MODE_VIEW = { today: "today", plan: "tasks", schedule: "calendar", review: "review" } as const;
  const setMode = (m: Mode) => {
    const id = m === "schedule" ? "setup" : m;
    if (hasLayout(id)) chooseLayout(id);
    else showView(MODE_VIEW[m]);
  };
  /** Show a view: where it is in this layout, else in the layout it's from. Selection, when missing, opens beside the focused panel. */
  const showView = (v: ViewId) => {
    if (!panelOf(currentLayout(), v)) {
      if (v === "selection") return changeLayout((l) => split(l, focused(l).id, "right", "selection"));
      const home = isPin(v) ? null : layoutWith(v);
      if (home) chooseLayout(home);
    }
    changeLayout((l) => openView(l, v));
  };
  /** Pomodoro where it is in this layout, else as a tab beside Selection: starting one doesn't leave the layout */
  const showPomodoro = () => changeLayout((l) => openView(l, "pomodoro", panelOf(l, "selection")?.id));
  const [brush, setBrush] = useState<Brush>({ on: false, value: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const setView = (v: View) => (v === "explain" ? openIssues() : showView(v === "calendar" ? "week" : v === "graph" ? "graph" : "timeline"));
  // a class (from the ↻ on a generated task) or a day to open on the Calendar
  const [scheduleFocus, setScheduleFocus] = useState<{ eventId?: string; date: string; n: number } | null>(null);
  const [routinePick, setRoutinePick] = useState<{ routine: string; n: number } | null>(null);
  // what a palette command asks of a list view (lister-view.tsx) or the plan text
  const [viewRequest, setViewRequest] = useState<{ view: ViewId; id: string; n: number } | null>(null);
  const askView = (view: ViewId, id: string) => {
    showView(view);
    setViewRequest({ view, id, n: Date.now() });
  };
  const requestFor = (view: ViewId): ListRequest => (viewRequest?.view === view ? viewRequest : null);
  const requestDone = () => setViewRequest(null);
  const [routineFocus, setRoutineFocus] = useState<{ eventId: string; n: number } | null>(null);
  // the palette asked to make the end rolling: Plan settings opens its review
  const [askRolling, setAskRolling] = useState<number>();
  // changes when Tasks should scroll to the row picked last (selection.ts) and open its details
  const [reveals, setReveals] = useState(0);
  /**
   * Rename (F2): the task's name field with the name selected, where it shows (its panel, else its row
   * in Tasks), or its panel opened for it.
   */
  const renameTask = (id: string) => {
    const field = () =>
      [`[data-task-name="${CSS.escape(id)}"]`, `input[data-work-name="${CSS.escape(id)}"]`]
        .map((q) => document.querySelector<HTMLInputElement>(q))
        .find((el) => el && el.offsetParent !== null);
    const go = (tries: number, again = false) => {
      const el = field();
      if (el) {
        // a box that just opened took the focus with its name selected; selecting it again would drop a letter typed since
        if (!again || document.activeElement !== el) {
          el.focus();
          el.select();
        }
        const was = el.value;
        // a dialog closing (the palette) hands focus back a moment later: take it again
        setTimeout(() => {
          if (document.activeElement !== el && el.isConnected) {
            el.focus();
            if (el.value === was) el.select();
          }
        }, 250);
      } else if (tries > 0) requestAnimationFrame(() => go(tries - 1, again));
    };
    if (field()) return go(0);
    // its row in Tasks turns into a name box (work-panel.tsx)
    const row = [...document.querySelectorAll<HTMLElement>(`button[data-work-name="${CSS.escape(id)}"]`)].find((el) => el.offsetParent !== null);
    if (row) {
      row.dispatchEvent(new CustomEvent(RENAME_EVENT, { bubbles: true }));
      return go(10, true);
    }
    setEditing(id);
    go(10);
  };
  // a task shown in Tasks: its row scrolled to and picked, the task in Selection (where its details were)
  const revealWork = (id: string) => {
    showSideTab("buckets");
    pickRow(id);
    setReveals((n) => n + 1);
    if (inputs?.work.some((w) => w.id === id)) setEditing(id);
  };
  const [touring, setTouring] = useState(false);
  // a block Peek today asked to see (desktop app)
  const [reveal, setReveal] = useState<Reveal | null>(null);
  // a command on Today's current block (block-*), run by Today once it shows today
  const [blockCommand, setBlockCommand] = useState<{ id: string; n: number } | null>(null);
  // the task being edited (from the task browser, Projects or the calendar; Today has its own): the Selection view shows it
  const [editing, setEditingRaw] = useState<string | null>(null);
  // the block it was opened from (Today) and its name with a ↻ chip, shown at the editor's top
  // the block picked with the task, in any view: Selection is then that block's (block-actions.tsx)
  const [editFromRaw, setEditFrom] = useState<{ block?: Block } | null>(null);
  // the same block as the plan has it now: an Undo or a time range may have changed its length since
  const editFrom = editFromRaw?.block && editing ? { block: blockNow(sched, log, editing, editFromRaw.block) } : editFromRaw;
  // what the Selection view shows (selection-slot.tsx): the task being edited, the picked day, why the plan doesn't
  // fit, or a view's own details (Dates, Routine, Today's time range)
  const selKind = useSelectionOwner();
  const rangeKind = useSelectionOwner("range");
  // a value for a field of the selected tasks (the commands task-set-*)
  const askField = useAsk();
  // (the selected task isn't read here: each view that marks it listens for itself, so the next row doesn't render the planner)
  /** Selection showing: its tab picked where it is (focus stays put), or opened beside the focused panel */
  const ensureSelection = (place: Place = "selection") => {
    if (place === "range") {
      // beside Selection, reused when it's already there
      const sel = panelOf(currentLayout(), "selection");
      if (!panelOf(currentLayout(), "range") && !sel) return changeLayout((l) => split(l, focused(l).id, "right", "range"));
      return changeLayout((l) => {
        const there = panelOf(l, "range");
        if (there) return there.active === "range" ? l : { ...activate(l, there.id, "range"), focus: narrow ? there.id : l.focus };
        const at = panelOf(l, "selection")!;
        return { ...openView(l, "range", at.id), focus: narrow ? at.id : l.focus };
      });
    }
    if (!panelOf(currentLayout(), "selection")) return showView("selection");
    changeLayout((l) => {
      const p = panelOf(l, "selection")!;
      return p.active === "selection" ? l : { ...activate(l, p.id, "selection"), focus: narrow ? p.id : l.focus };
    });
  };
  // views claim Selection (selection-slot.tsx); this brings it into sight
  useEffect(() => {
    // the range's tab goes with the range; its neighbour (Selection) shows again
    onClaimSelection(ensureSelection, (place) => {
      if (place === "range" && panelOf(currentLayout(), "range")) changeLayout((l) => ({ ...closeTab(l, "range"), focus: l.focus }));
    });
  });
  // an open Selection follows the block picked: it's what the block commands act on
  useEffect(() => {
    onPickBlock(({ workId, date, start, end, parts }) => {
      if (selectionOwner() !== "task" || !panelOf(currentLayout(), "selection")) return;
      startTransition(() => {
        setEditingRaw(workId);
        setEditFrom({ block: { date, start, end, ...(parts && { parts }) } });
      });
    });
    return () => onPickBlock(null);
  }, []);
  // taken away only with the planner: a view's effect runs between this effect's runs, and would find no one
  useEffect(() => () => onClaimSelection(null), []);
  const setEditing = (id: string | null, from: { block?: Block } | null = null) => {
    if (id && from?.block) noteBlock({ workId: id, ...from.block });
    setEditingRaw(id);
    setEditFrom(from);
    if (id) claimSelection("task");
    else releaseSelection("task");
  };
  const pickDay = (d: string | null) => {
    setSelected(d);
    if (d) claimSelection("day");
  };
  const openIssues = () => claimSelection("issues");
  // the status bar's behind, overdue and free hours: the Review view, at that part
  const openReview = (part: "behind" | "overdue" | "free" | "inbox" | "backlog" | "summary" | "where" | "kept" | "stages" | "off" | "give") => {
    showView("review");
    // once Review is drawn: on a busy computer that takes longer than any fixed wait. A part that isn't there (nothing overdue): its top
    const from = performance.now();
    const go = () => {
      const view = document.querySelector<HTMLElement>('[data-testid="review-view"]');
      const shown = !!view?.getClientRects().length;
      const at = shown ? view!.querySelector<HTMLElement>(`[data-catchup="${part}"]`) : null;
      const waited = performance.now() - from;
      if (!at && waited < (shown ? 500 : 5000)) return void setTimeout(go, 40);
      const el = at ?? view;
      el?.scrollIntoView({ block: "start" });
      el?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    };
    setTimeout(go, 80);
  };
  // the dates Review covers: this week, until others are asked for
  const [reviewRange, setReviewRange] = useState<ReviewRange | null>(null);
  const reviewed = () => reviewRange ?? presetRange("this-week", todayISO(), inputs!.horizon);
  const reviewDates = (ask: string) => {
    showView("review");
    if (ask !== "pick") setTimeout(() => document.querySelector('[data-testid="review-view"]')?.scrollIntoView({ block: "start" }), 80);
    if (ask === "next" || ask === "prev") setReviewRange(stepRange(reviewed(), ask === "next" ? 1 : -1));
    else if (ask !== "pick") setReviewRange(presetRange(ask as ReviewPreset, todayISO(), inputs!.horizon));
    // the palette gives the focus back as it closes; then the first date has it
    else setTimeout(() => document.querySelector<HTMLElement>("[data-review-dates] button")?.focus(), 200);
  };
  // what task commands act on by default: the selected task, else the one in Selection, else the one picked in Tasks
  const selectionTarget = () => [selectedTask(), editing, pickedRow()].find((x): x is string => !!x && !!inputs?.work.some((w) => w.id === x)) ?? null;
  useEffect(() =>
    setCommandTarget(() => {
      const id = selectionTarget();
      return id ? { id, name: inputs?.work.find((w) => w.id === id)?.name ?? id } : null;
    }),
  );
  // a task whose blocks the calendar highlights ("where it ended up")
  const [highlight, setHighlight] = useState<string | null>(null);
  const showDay = (date: string, workId?: string) => {
    setView("calendar");
    setSelected(date);
    if (workId) setHighlight(workId);
    // the same day asked for again, after going elsewhere, lands on it too
    askDates("week", { date });
  };
  /** the old sidebar's tabs: Projects is the Tasks view, its Schedule tab is Plan settings (for now) */
  const showSideTab = (t: SideTab) => showView(t === "buckets" ? "tasks" : "plan-settings");
  const [showPrompt, setShowPrompt] = useState(() => typeof window !== "undefined" && localStorage.getItem(PROMPT_KEY) !== "dismissed");

  const dismissPrompt = () => {
    setShowPrompt(false);
    localStorage.setItem(PROMPT_KEY, "dismissed");
  };
  const beginTour = () => {
    dismissPrompt();
    setBrush((b) => ({ ...b, on: false }));
    setTouring(true);
  };

  /** A day on the Calendar. */
  const openDay = (date: string) => {
    showView("calendar");
    setScheduleFocus({ date, n: Date.now() });
  };
  /** An event where it's defined, every week. */
  const openInRoutine = (eventId: string) => {
    showView("routine");
    setRoutineFocus({ eventId, n: Date.now() });
  };
  const openEvent = (eventId: string, date: string | null) => {
    if (!inputs) return;
    // a repeating event (a class, a meal, a routine) opens where it's defined: the Weekly routine; a one-off one, or
    // one changed on that date (moved, cancelled, replaced), on its date, where "Edit every week →" leads there
    const ev = inputs.events.find((e) => e.id === eventId);
    const changed = !!date && inputs.eventChanges.some((c) => c.eventId === eventId && (c.date === date || (c.day === date && !c.cancel)));
    if (ev && (ev.weekdays?.length || ev.everyDays || ev.follows) && !ev.date && !changed) {
      openInRoutine(eventId);
    } else {
      showView("calendar");
      if (date) setScheduleFocus({ eventId, date, n: Date.now() });
    }
  };
  /** A pick of the events' search or lister: the event, or the marker's day. */
  const openHit = (h: Hit) => (h.kind === "event" ? openEvent(h.id, h.date) : showDay(h.date));

  /** A section (`data-jump`): open the view that holds it, scroll to it and flash it. */
  const jumpTo = (target: string) => {
    if (!(JUMP_SIDEBAR as readonly string[]).includes(target)) return;
    const t = target as (typeof JUMP_SIDEBAR)[number];
    showView(JUMP_VIEWS[t]);
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-jump="${target}"]`);
      if (!el) return;
      // a folded section opens, and takes the keys
      if (el instanceof HTMLDetailsElement) el.open = true;
      // later than the palette's closing, which hands the focus back to where it was
      const focus =
        target === "colours" || target === "cycles"
          ? "summary, [data-cycle-name], [data-cycle-new]"
          : target === "events" || target === "markers" || target === "known-changes"
            ? "[data-list-search]"
            : null;
      if (focus) setTimeout(() => el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }), 250);
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.animate([{ boxShadow: "0 0 0 2px rgb(56 189 248 / 0.8)" }, { boxShadow: "0 0 0 2px rgb(56 189 248 / 0)" }], { duration: 1600, easing: "ease-out" });
    }, 80);
  };
  // the desktop app's menus (desktop-bridge.tsx); Import / Export are the header's
  const onMenu = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    onMenu.current = (id) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (id === "undo" || id === "redo") {
        // in a field it's the text's undo, as the keys are
        if (typing) document.execCommand(id);
        else if (id === "undo") undo();
        else redo();
      } else if (id.startsWith("view-")) {
        // Alt+1…: the layout in that place
        const at = layoutAt(LAYOUT_KEYS.indexOf(`cmd:${id}`));
        if (at) chooseLayout(at);
      }
      else if (id === "search") setBrowserOpen(true);
      else if (id === "browse-events") setLister({ query: "" });
      else if (id === "next-exam") {
        const [hit] = inputs ? findEvents("next exam", inputs, todayISO()).hits : [];
        if (hit) openHit(hit);
        else setLister({ query: "exam" });
      }
      else if (id === "add") {
        setBrowserCreate(true);
        setBrowserOpen(true);
      } else if (id === "tutorial") {
        setMode("plan");
        beginTour();
      }
      // the command palette (commands.ts): its undo works on the plan even from the palette's box
      // one undo for everything: edits, check-ins, Done, branches, imports (core/undo.ts)
      else if (id === "undo-plan") undo();
      else if (id === "redo-plan") redo();
      else if (id === ROUTINE_SHOW_ALL) showAllCategories();
      else if (id === "calendar-days" || id === "calendar-one-week") {
        setDatesShape(id === "calendar-days" ? "month" : "week");
        showView("calendar");
      } else if (id.startsWith("dates-")) {
        const layout = currentLayout();
        const view = [focused(layout).active, ...shown(layout)].find((v): v is DatesView => v === "calendar" || v === "timeline" || v === "week") ?? "calendar";
        showView(view);
        askDates(view, id.slice("dates-".length) as "today" | "month-pick" | "month-next" | "month-prev");
      // a row that isn't on screen isn't restored: the view opens first
      } else if (id === "archive-restore") askView("archived", shown(currentLayout()).includes("archived") ? "show" : "focus");
      else if (id in LIST_COMMANDS) askView(...LIST_COMMANDS[id]);
      else if (id === "list-edit" || id === "list-delete" || id === "list-text" || id === "list-show") {
        // the list in the focused panel, else one that shows
        const layout = currentLayout();
        const view = [focused(layout).active, ...shown(layout)].find((v): v is ViewId => !!v && LIST_VIEWS.includes(v));
        if (view && !(view === "archived" && id === "list-show")) askView(view, id.slice(5));
      } else if (id === "review-overdue") openReview("overdue");
      else if (id === "review-inbox") openReview("inbox");
      else if (id === "review-backlog") {
        openReview("backlog");
        setBacklogLooked(tree?.planId, todayISO());
      } else if (id === "backlog-looked") setBacklogLooked(tree?.planId, todayISO());
      else if (id === "review-summary" || id === "review-where" || id === "review-kept" || id === "review-stages" || id === "review-free" || id === "review-off" || id === "review-give") openReview(id.slice("review-".length) as "summary" | "where" | "kept" | "stages" | "free" | "off" | "give");
      else if (id.startsWith("give-")) {
        openReview("give");
        // once Review is up and the palette has given the focus back
        setTimeout(() => askGive(id.slice("give-".length) as GiveAsk), 200);
      }
      else if (id === "review-copy") {
        openReview("summary");
        // once Review is up and the palette has given the focus back (the clipboard needs the page focused)
        setTimeout(() => document.querySelector<HTMLElement>("[data-review-copy]")?.click(), 200);
      }
      else if (id === "review-together") {
        showView("review");
        toggleReviewTogether();
      } else if (id === "overlap-waiting") {
        const ids = waitingGroups(inputs!, sched, todayISO()).map((g) => g.id);
        if (ids.length) update((d) => letOverlap(d, ids));
        openIssues();
      } else if (id.startsWith("review-range-")) reviewDates(id.slice("review-range-".length));
      else if (id.startsWith("open-")) {
        const v = id.slice(5);
        if (isView(v)) {
          if (v === "selection") ensureSelection();
          else if (v === "range") ensureSelection("range");
          else showView(v);
        }
      } else if (id === "tab-next" || id === "tab-prev") changeLayout((l) => cycleTab(l, id === "tab-next" ? 1 : -1));
      else if (id === "tab-move-next" || id === "tab-move-prev") changeLayout((l) => moveTabBy(l, id === "tab-move-next" ? 1 : -1));
      else if (id === "panel-split-right" || id === "panel-split-down") changeLayout((l) => split(l, focused(l).id, id === "panel-split-right" ? "right" : "down"));
      else if (id === "tab-new") openNewTabMenu();
      else if (/^tab-[1-4]$/.test(id)) {
        changeLayout((l) => {
          const p = focused(l);
          const v = p.tabs[Number(id.slice(4)) - 1];
          return v ? activate(l, p.id, v) : l;
        });
        // the keys follow to the panel's new view
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-panel][data-focused]")?.focus());
      } else if (id in FIND_COMMANDS) {
        const layout = currentLayout();
        const view = focused(layout).active;
        const panel = document.querySelector<HTMLElement>("[data-panel][data-focused]");
        // the views with rows to narrow; the lists have their own search box; anywhere else, the palette
        if (view && FIND_VIEWS.includes(view)) findInView(view as FindView, FIND_COMMANDS[id]);
        // next, previous and the match are of a search only
        else if (id !== "find-in-view") return;
        else if (view === "range") panel?.querySelector<HTMLElement>('input[placeholder="Find a task to put here"]')?.focus();
        else if (panel?.querySelector("[data-list-search]")) {
          // at once, so what's typed right after lands in it; a list shown as text goes back to its rows first
          const box = () => panel.querySelector<HTMLInputElement>("[data-list-search]");
          focusSearch(box);
          if (view && LIST_VIEWS.includes(view)) askView(view, "focus");
        }
        else setBrowserOpen(true);
      }
      else if (id === "panel-close-others") changeLayout(closeOtherPanels);
      else if (id === "tab-close") changeLayout((l: Layout) => (focused(l).active ? closeTab(l, focused(l).active!) : l));
      else if (id === "layout-reset") resetLayout();
      else if (id === "layout-save") saveLayout();
      else if (id === "layout-next" || id === "layout-prev") cycleLayout(id === "layout-next" ? 1 : -1);
      else if (id === "layout-new" || id === "layout-duplicate") {
        addLayout({ copy: id === "layout-duplicate" });
        requestAnimationFrame(startLayoutRename);
      } else if (id === "layout-rename") requestAnimationFrame(startLayoutRename);
      else if (id === "layout-remove") removeLayout();
      else if (id === "layout-defaults") restoreDefaultLayouts();
      else if (id.startsWith("jump-")) jumpTo(id.slice(5));
      else if (id === "cycle-new") {
        if (!inputs) return;
        const made = uid();
        update((d) => void newCycle(d, newCycleStart(inputs), () => made));
        jumpTo("cycles");
        // after the jump, and the focus it gives: the new one's name, to type over
        setTimeout(() => focusCycleName(made), 450);
      }
      // the open event's editor focuses its field (week-pattern.tsx); Routine comes up if it's closed
      else if (id === "event-routine" || id === "event-copy-routine" || id === "event-skip-routine") showView("routine");
      else if (id === "replan") {
        const t = todayISO();
        if (inputs?.replanFrom !== t) update((p) => void (p.replanFrom = t));
        resolve();
      } else if (id === "plan-end-rolling") {
        // with something to ask (the "Moving the end" review), Plan settings asks it; else at once
        if (inputs && !inputs.horizon.rolling) {
          if (endMoveReview(inputs, rollingEnd(todayISO(), inputs.horizon.start))) setAskRolling(Date.now());
          else update((d) => void (d.horizon.rolling = true));
        }
        jumpTo("horizon");
      } else if (id === "plan-end-fixed") {
        if (inputs?.horizon.rolling) update((d) => void ((d.horizon.end = fixedEndFor(d, todayISO())), delete d.horizon.rolling));
        jumpTo("horizon");
      } else if (id === "show-done-on" || id === "show-done-off") {
        // the Plan tab's and the graph's setting, for this plan on this device (use-tree-state.ts)
        setShowDone(tree?.planId ?? "", id === "show-done-on");
      } else if (id === "far-days-auto" || id === "far-days-always" || id === "far-days-off") {
        const mode = id.slice("far-days-".length) as CoarseMode;
        update((d) => void (mode === "auto" ? delete d.coarse : (d.coarse = mode)));
      } else if (id === "archive-after") {
        void (async () => {
          const v = await askField.ask({
            title: "Archive finished work after",
            hint: "A number of days, or never. Archived work leaves the views and the planning; the Archived view brings it back.",
            fields: [{ label: "Days", value: String(inputs?.archiveAfter ?? ARCHIVE_DAYS), placeholder: "30, or never" }],
            check: ([x]) => (readArchiveAfter(x) ? null : "A number of days (1 or more), or never."),
            ok: "Set",
          });
          if (v) update((d) => setArchiveAfter(d, readArchiveAfter(v[0])!));
        })();
      } else if (id === "instant-plan-on" || id === "instant-plan-off") instantPlan.set(id === "instant-plan-on");
      else if (id === "graph-follow-on" || id === "graph-follow-off") graphFollows.set(id === "graph-follow-on");
      else if (id === "reminders-completed-on" || id === "reminders-completed-off") completedReminders.set(id === "reminders-completed-on");
      else if (id.startsWith("marks-")) {
        const given = takeCommandTarget();
        if (!inputs) return;
        // any task, one a repeat or an event makes included
        const selected = [selectedTask(), editing, pickedRow()].find((x): x is string => !!x) ?? null;
        runMarks(id, {
          inputs,
          sched,
          selected,
          given,
          ask: () => (setBrowserQuery("$"), setBrowserOpen(true)),
          show: () => {
            if (!shown(currentLayout()).some((v) => v === "today" || v === "week" || v === "timeline" || v === "calendar")) showView("week");
          },
        });
      } else if (id.startsWith("pomodoro-")) {
        const given = takeCommandTarget();
        if (!inputs) return;
        // any task, one a repeat or an event makes included
        const target = given ?? [selectedTask(), editing, pickedRow()].find((x): x is string => !!x) ?? null;
        const p = pickedBlock();
        const picked = p?.workId === target ? p : editing === target ? editFrom?.block : undefined;
        runPomodoro(id, { inputs, sched, log, record, update, resolve, name: nameOf, target, picked: picked && { date: picked.date, start: picked.start, end: picked.end, ...(picked.parts && { parts: picked.parts }) }, show: showPomodoro, say: blockTime.time.say });
      } else if (id.startsWith("block-")) {
        // the block picked where blocks show, else Selection's; else Today's: its marked row, or the one on now
        const views = shown(currentLayout());
        const p = views.includes("today") || views.includes("week") ? pickedBlock() : null;
        const on = p && blockStands(sched, log, p.workId, p) ? { workId: p.workId, block: blockNow<Block>(sched, log, p.workId, { date: p.date, start: p.start, end: p.end, ...(p.parts && { parts: p.parts }) }) } : selectionOwner() === "task" && editing && editFrom?.block ? { workId: editing, block: editFrom.block } : null;
        if (on) {
          const a = blockActions.actionsFor(on.workId, on.block).find((x) => x.keys === `cmd:${id}`);
          return a ? a.run() : blockTime.time.say?.(blockSays(id, nameOf(on.workId), on.block, blockStatus(log, on.workId, on.block)));
        }
        // Today or Focus where either shows (the one showing runs it), else the Today layout
        if (!shown(currentLayout()).some((v) => v === "today" || v === "focus")) setMode("today");
        setBlockCommand({ id, n: Date.now() });
      } else if (id.startsWith("range-")) {
        // with no time range open: a new one, which these act on
        if (rangeCommand(id)) return;
        if (!shown(currentLayout()).includes("today")) setMode("today");
        setBlockCommand({ id: "today-new-range", n: Date.now() });
      } else if (id === "today-from-now" || id === "today-new-range" || id === "today-log-time" || id === "today-event") {
        // Today's time range (Focus has none): Today where it shows, else the Today layout
        if (!shown(currentLayout()).includes("today")) setMode("today");
        setBlockCommand({ id, n: Date.now() });
      } else if (id === "results-clear") {
        // every earlier day's result cleared, as its Clear: skipped there, still planned from today
        if (!inputs) return;
        const t = todayISO();
        const items = dayResults(inputs, sched, log, t).filter((r) => r.back).flatMap((r) => r.notDone.map((m) => ({ ...m, date: r.date })));
        if (items.length) record(items.map((m) => entry({ kind: "checkin", workId: m.workId, date: m.date, hours: 0, block: "day", outcome: "skipped" })));
      } else if (id === "sync") setSyncOpen(true);
      // signed in and unlocked: ask, then clean; otherwise the Sync dialog, to get there first
      else if (id === "sync-override") {
        if (sync.canOverride) void cleanSyncFromHere(sync, inputs?.name ?? "");
        else setSyncOpen(true);
      }
      else if (id === "keys") showView("keys");
      else if (id === "tasks-text") askView("tasks", "text");
      else if (id === "project-new") {
        const pid = uid();
        update((d) => {
          const top = d.work.filter((w) => w.parent === undefined).length;
          d.work.push({ id: pid, name: `Project ${top + 1}`, color: PALETTE[top % PALETTE.length], demand: { kind: "fixed", hours: 0 } });
        });
        selectTask(pid);
        revealWork(pid);
        renameTask(pid);
      }
      // commands on the task: the selected one (selection.ts), else the one open in its panel or picked in Tasks
      else if (id.startsWith("task-")) {
        // a task named with the command (the palette's "project of thesis"), else the selection
        const given = takeCommandTarget();
        // a repeating task's stop (core/repeat-stop.ts): also from one of its occurrences, which is no task of the plan
        if (id.startsWith("task-repeat-") && inputs) {
          const occ = [selectedTask(), editing].find((x) => x && seriesOf(inputs.work, x));
          const s = !given && occ ? seriesOf(inputs.work, occ) : null;
          if (id === "task-repeat-stop") {
            const target = s?.template.id ?? given ?? selectionTarget();
            if (!target) return;
            setMoreSettings(true);
            setEditing(target);
            // one that doesn't repeat yet: its Repeats field
            setTimeout(() => (document.querySelector<HTMLElement>("[data-stop-text]") ?? document.querySelector<HTMLElement>('[aria-label="Repeats"]'))?.focus(), 150);
          } else if (s) {
            const stop = stopAt(s.template, inputs.horizon.start, id === "task-repeat-cut" ? addDays(s.date, -1) : s.date);
            if (stop) update((d) => setStop(d, s.template.id, stop));
          }
          return;
        }
        const t = given ?? selectionTarget();
        const w = t ? inputs?.work.find((x) => x.id === t) : undefined;
        if (!t || !w || !inputs) return;
        const today = todayISO();
        // several selected (selection.ts): the commands that make sense on many run on all of them, as one step (one Undo)
        const set = selectedTasks().filter((x) => inputs.work.some((y) => y.id === x));
        const many = !given && set.length > 1 && set.includes(t) ? set : [t];
        const each = (fn: (x: Work) => void) =>
          update((d) => {
            for (const x of d.work) if (many.includes(x.id)) fn(x);
          });
        if (id === "task-group") {
          const gid = uid();
          update((d) => void (d.work = groupWorkSet(d.work, many, { id: gid, name: "New group" })));
          selectTask(gid);
          revealWork(gid);
          renameTask(gid);
        } else if (id === "task-add-part") {
          const pid = uid();
          update((d) => void (d.work = addPart(d.work, t, pid)));
          selectTask(pid);
          revealWork(pid);
          renameTask(pid);
        } else if (id === "task-add-below") {
          const nid = uid();
          update((d) => void (d.work = addBelow(d.work, t, nid, PALETTE)));
          markJustMade(nid);
          selectTask(nid);
          revealWork(nid);
          renameTask(nid);
        } else if (id === "task-color") {
          // the root's swatch in Tasks, opened as a click on it
          let root: Work | undefined = w;
          for (let n = 0; root?.parent !== undefined && n <= inputs.work.length; n++) root = inputs.work.find((x) => x.id === root!.parent) ?? undefined;
          if (!root) return;
          revealWork(root.id);
          const rootId = root.id;
          setTimeout(() => {
            const el = document.querySelector<HTMLInputElement>(`input[data-color="${CSS.escape(rootId)}"]`);
            if (el) openSwatch(el);
          }, 120);
        } else if (id === "task-move-to") setPlacingIds(many);
        else if (id === "task-rename") renameTask(t);
        else if (id === "task-open") setEditing(t);
        else if (id === "task-details") {
          // the panel with More settings unfolded (the Plan tab's old sliders button)
          setMoreSettings(true);
          setEditing(t);
        }
        else if (id === "task-find") {
          revealWork(t);
        } else if (id === "task-project") {
          const p = projectOf(inputs.work, t);
          if (!p || p.id === t) return;
          selectTask(p.id);
          revealWork(p.id);
        } else if (id === "task-did-earlier") {
          // Today's results: the task's time not done on earlier days, logged as done on those days
          const items = dayResults(inputs, sched, log, today).flatMap((r) => r.notDone.filter((m) => many.includes(m.workId)).map((m) => ({ ...m, date: r.date })));
          if (items.length) record(items.map((m) => entry({ kind: "checkin", workId: m.workId, date: m.date, hours: m.hours, block: "day", outcome: "done" })));
        } else if (id === "task-done" || id === "task-done-today") {
          // a reminder is done for today (a repeating one is ticked for the day, a one-off marked done: core/reminders.ts),
          // so D never ends a repeating reminder for good; Finish in its panel still does (user's go-ahead, 14 Dec 2026)
          const v = viewLog(log);
          const rems = many.map((x) => inputs.work.find((y) => y.id === x)).filter((x): x is Work => !!x?.reminder);
          const rest = id === "task-done" ? many.filter((x) => !rems.some((r) => r.id === x)) : [];
          // all done already: take that back; else mark the rest done
          const allRems = rems.every((x) => doneToday(x, today, v));
          const allRest = rest.every((x) => v.done.has(x));
          record([
            ...rems.filter((x) => allRems || !doneToday(x, today, v)).flatMap((x) => toggleDoneToday(log, x, today)),
            ...(allRest ? removeEntries(log, (e) => e.kind === "done" && rest.includes(e.workId)) : rest.filter((x) => !v.done.has(x)).map((x) => entry({ kind: "done", workId: x, date: today }))),
          ]);
        } else if (id.startsWith("task-status-")) {
          const s = id.slice(12) as "next" | "inbox" | "backlog" | "dropped";
          each((x) => {
            if (s === "next") delete x.status;
            else x.status = s;
          });
        } else if (id.startsWith("task-set-")) {
          const field = id.slice(9) as TaskField;
          const info = fieldInfo(field);
          const all = inputs.work.filter((x) => many.includes(x.id));
          // on several, those that can have it (a group's length comes from its parts)
          const fit = all.filter((x) => !fieldProblem(field, x, inputs.work));
          const values = new Set(fit.map((x) => fieldText(field, x)));
          void (async () => {
            const v = await askField.ask({
              title: fit.length > 1 ? `${info.label} of ${fit.length} tasks` : `${info.label} of ${(fit[0] ?? w).name}`,
              hint: `${info.hint}${field === "length" ? "" : " “none” clears it."}${fit.length && fit.length < all.length ? ` Left out: ${all.length - fit.length} that can't have one.` : ""}`,
              fields: [{ label: info.label, value: values.size === 1 ? [...values][0] : "", placeholder: info.example }],
              check: ([text]) => {
                if (!fit.length) return fieldProblem(field, w, inputs.work);
                for (const x of fit) {
                  const r = readField(field, text, { input: inputs, today }, x.id);
                  if (!r.ok) return r.error;
                }
                return null;
              },
              ok: "Set",
            });
            if (!v) return;
            const r = readField(field, v[0], { input: inputs, today });
            const ids = new Set(fit.map((x) => x.id));
            if (r.ok) update((d) => d.work.forEach((x) => ids.has(x.id) && r.apply(x)));
          })();
        } else if (id === "task-deadline-week")
          each((x) => {
            setDay(x, "deadline", addDays(today, 7));
          });
        else if (id === "task-essential") {
          // all the same way: the opposite of the current one's
          const to = !(w.essential ?? !!w.setTime);
          each((x) => void (x.essential = to));
        } else if (id === "task-from-done") {
          // only reminders every N days can (core/reminders.ts); all the same way: the opposite of the first one's
          const fit = inputs.work.filter((x) => many.includes(x.id) && x.reminder && x.repeat && !x.repeat.weekdays?.length);
          if (!fit.length) return blockTime.time.say?.(`“${w.name}” isn't a reminder every so many days.`);
          const to = !countsFromDone(fit[0]);
          each((x) => void (fit.some((f) => f.id === x.id) && setFromDone(x, to)));
          blockTime.time.say?.(to ? "The next one counts from the day you tick it." : "It stays on its dates, ticked late or not.");
        } else if (id === "task-archive") {
          const why = archiveProblem(inputs, log, t);
          if (why) return blockTime.time.say?.(why);
          update(onWholePlan((d) => archiveWork(d, t, today)));
          blockTime.time.say?.(`“${w.name}” is archived. Undo, or Restore in the Archived view, brings it back.`);
        } else if (id === "task-delete") {
          // one task goes at once (Undo brings it back); one with parts, or several, asks first
          const parts = many.some((x) => hasChildren(inputs.work, x));
          void (async () => {
          if ((many.length > 1 || parts) && !(await confirmDelete(w.name, parts, many.length))) return;
          update((d) => {
            for (const x of many) {
              const { work, removed } = removeWork(d.work, x);
              d.work = work;
              d.locks = d.locks.filter((l) => !removed.has(l.workId));
            }
          });
          if (editing && many.includes(editing)) setEditing(null);
          selectTask(null);
          })();
        } else {
          // a loose task steps over the done ones Tasks doesn't show, as its row's keys do
          const unseen = showDoneIn(tree?.planId ?? "") ? undefined : new Set([...viewLog(log).done.keys(), ...(sched?.buckets ?? []).filter((b) => b.doneOn).map((b) => b.id)]);
          update((d) => {
            d.work = id === "task-move-up" ? moveWorkSet(d.work, many, -1, unseen) : id === "task-move-down" ? moveWorkSet(d.work, many, 1, unseen) : id === "task-nest" ? indentWorkSet(d.work, many) : outdentWorkSet(d.work, many);
          });
        }
      }
      else if (id === "area-next" || id === "area-prev") cycleArea(id === "area-next" ? 1 : -1);
      else if (id === "area-topbar") focusTopBar();
    };
  });
  useEffect(() => {
    const h = (e: Event) => onMenu.current((e as CustomEvent<string>).detail);
    window.addEventListener(MENU_EVENT, h);
    return () => window.removeEventListener(MENU_EVENT, h);
  }, []);

  if (!tree || !inputs) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading…</div>;
  // what Find looks in for a task by what it is, not only its name (mark-find.tsx)
  const markPlan = { inputs, sched };
  // Projects' details for a task, folded under "More settings" in its editor
  const more = (id: string) => {
    const w = inputs.work.find((x) => x.id === id);
    return w ? <WorkDetails work={w} inputs={inputs} update={update} isParent={hasChildren(inputs.work, id)} result={sched?.buckets.find((b) => b.id === id)} log={log} record={record} inEditor /> : null;
  };

  const taskEditor = (id: string) => (
    <Zone id="TaskEditor"><TaskEditor
      key={`${id}|${editFrom?.block?.date ?? ""}|${editFrom?.block?.start ?? ""}`}
      docked
      block={editFrom?.block && { ...editFrom.block, status: blockStatus(log, id, editFrom.block) }}
      blockActions={editFrom?.block && blockActions.actionsFor(id, editFrom.block)}
      workId={id}
      inputs={inputs}
      sched={sched}
      log={log}
      update={update}
      record={record}
      onClose={() => setEditing(null)}
      onPin={() => pin(id)}
      onShowDay={(d) => showDay(d, id)}
      onJump={(x) => revealWork(x)}
      more={more(id)}
    /></Zone>
  );
  // a pinned copy of Selection: below Selection, on this task, until its tab closes
  const pin = (id: string) => {
    const v = pinOf(id);
    setEditing(null);
    changeLayout((l) => {
      if (panelOf(l, v)) return openView(l, v);
      const sel = panelOf(l, "selection");
      return sel ? split(l, sel.id, "down", v) : openView(l, v);
    });
  };
  const pinned = (v: ViewId) => {
    const id = v.slice(4);
    if (!inputs.work.some((w) => w.id === id) && !sched?.buckets.some((b) => b.id === id)) return <p className="p-4 text-sm text-muted-foreground">This task is gone. Close the tab.</p>;
    return (
      <Zone id="PinnedEditor"><TaskEditor
        docked
        workId={id}
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        record={record}
        onClose={() => changeLayout((l) => closeTab(l, v))}
        onShowDay={(d) => showDay(d, id)}
        onJump={(x) => revealWork(x)}
        more={more(id)}
      /></Zone>
    );
  };
  const tabTitle = (v: ViewId) => (isPin(v) ? `Pin: ${inputs.work.find((w) => w.id === v.slice(4))?.name ?? sched?.buckets.find((b) => b.id === v.slice(4))?.name ?? "Pinned"}` : viewTitle(v));
  const solvingNote = <p className="p-4 text-sm text-muted-foreground">{solveError ? `Could not schedule: ${solveError}` : "Solving…"}</p>;
  /** what the Selection view shows, when it isn't a view's own details */
  const selectionBody = (): React.ReactNode => {
    if (selKind === "task" && editing && (inputs.work.some((w) => w.id === editing) || sched?.buckets.some((b) => b.id === editing))) return taskEditor(editing);
    if (selKind === "day" && selected && sched)
      return (
        <div data-tour="day" className="p-3">
          <Zone id="DayDetail"><DayDetail sched={sched} date={selected} inputs={inputs} update={update} log={log} record={record} /></Zone>
        </div>
      );
    if (selKind === "issues")
      return (
        <div className="flex flex-col gap-4 p-3">
          <Zone id="WaitingGroups"><WaitingGroups inputs={inputs} sched={sched} update={update} /></Zone>
          <Zone id="IssuesBanner"><IssuesBanner sched={sched} solveError={solveError} onFix={(fix) => update((d) => applyFix(d, fix))} /></Zone>
          {sched && <Zone id="Explanation"><Explanation sched={sched} /></Zone>}
        </div>
      );
    if (selKind) return null;
    return (
      <div data-tour="day" className="flex flex-col gap-2 p-4 text-sm text-muted-foreground">
        <p>Nothing selected.</p>
        <p>Open a task (O on its row), click a day on the Timeline or the Week, or the status at the bottom to see why the plan is as it is.</p>
      </div>
    );
  };
  /** each view (dock.ts): today's screens, wrapped */
  // a block command runs in one view: Today when it shows, else Focus
  const renderView = (v: ViewId): React.ReactNode => {
    if (isPin(v)) return pinned(v);
    switch (v) {
      case "today":
      case "focus":
        return (
          <Zone id={v === "today" ? "TodayView" : "FocusView"}><BlockCommandView
            focus={v === "focus"}
            inputs={inputs}
            sched={sched}
            log={log}
            update={update}
            record={record}
            resolve={resolve}
            blockTime={blockTime.time}
            undo={undo}
            canUndo={canUndo}
            onJump={(id) => revealWork(id)}
            renderMore={more}
            reveal={v === "today" ? reveal : null}
            blockCommand={blockCommand}
            onCommandDone={() => setBlockCommand(null)}
            onOpenTask={(t) => setEditing(t.workId, t.block ? { block: t.block } : null)}
            onSource={(s) => {
              if (s.kind === "event") {
                showView("calendar");
                setScheduleFocus({ eventId: s.eventId, date: s.date, n: Date.now() });
              } else revealWork(s.workId);
            }}
          /></Zone>
        );
      case "pomodoro":
        return <Zone id="PomodoroView"><PomodoroView inputs={inputs} sched={sched} log={log} onOpenTask={setEditing} /></Zone>;
      case "selection":
        return (
          <>
            {/* a view's own details land here (Dates, Routine, Today's time range) */}
            <SelectionTarget />
            {selectionBody()}
          </>
        );
      case "range":
        return (
          <>
            <SelectionTarget place="range" />
            {!rangeKind && <p className="p-4 text-sm text-muted-foreground">No time range. Tick blocks in Today, or drag on empty time in the Week.</p>}
          </>
        );
      case "tasks":
        return (
          <div data-tour="tasks-view" className="p-3">
            <Zone id="WorkPanel"><TasksOutline
              inputs={inputs}
              update={update}
              results={sched?.buckets}
              log={log}
              record={record}
              onNewTask={() => {
                setBrowserCreate(true);
                setBrowserOpen(true);
              }}
              reveal={reveals}
              textAsk={requestFor("tasks")?.n}
              onTextAsked={requestDone}
              onSelect={(id, keep) => {
                if (keep) focusSelected(id);
                else selectTask(id);
                pickRow(id);
              }}
              onOpenWeek={() => showView("routine")}
              sched={sched}
              onEdit={setEditing}
              onEditDetails={(id) => setEditing(id)}
              onShowDay={showDay}
              planId={tree?.planId}
            /></Zone>
          </div>
        );
      case "week":
        return sched ? (
          <div data-tour="week-view" className="p-3">
            <Zone id="WeekView"><WeekView blockTime={blockTime.time} undo={undo} canUndo={canUndo} inputs={inputs} sched={sched} log={log} update={update} resolve={resolve} focusDate={selected} onSelectDay={pickDay} onOpenTask={(id, block) => setEditing(id, block ? { block } : null)} highlight={highlight} /></Zone>
          </div>
        ) : (
          solvingNote
        );
      case "timeline":
        return <TimelineView inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={pickDay} solving={solvingNote} />;
      case "graph":
        return sched ? (
          <div data-tour="graph" className="h-full p-3">
            <Zone id="GraphView"><GraphOnPicked inputs={inputs} sched={sched} update={update} onSelectWork={revealWork} planId={tree?.planId} /></Zone>
          </div>
        ) : (
          solvingNote
        );
      case "calendar":
        return (
          <Zone id="ScheduleView"><ScheduleView inputs={inputs} sched={sched} log={log} update={update} onUndo={undo} focus={scheduleFocus} onRoutine={openInRoutine} /></Zone>
        );
      case "routine":
        return (
          <Zone id="WeeklyRoutine">
            <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-3 p-4">
              <span className="text-xs text-muted-foreground">What repeats every week: work window, classes, events, routines and their rules, the daily checklist. The Calendar shows how it falls on each date.</span>
              <RoutinesPanel inputs={inputs} update={update} focus={routineFocus} pick={routinePick} />
            </div>
          </Zone>
        );
      case "events":
        return (
          <Zone id="EventsView"><EventsView inputs={inputs} update={update} onUndo={undo} request={requestFor("events")} onRequestDone={requestDone} onShow={openEvent} onBrowse={(query) => setLister({ query })} /></Zone>
        );
      case "markers":
        return (
          <Zone id="MarkersView"><MarkersView inputs={inputs} update={update} onUndo={undo} request={requestFor("markers")} onRequestDone={requestDone} onShowDay={openDay} /></Zone>
        );
      case "routines":
        return (
          <Zone id="RoutinesView"><RoutinesView
            inputs={inputs}
            update={update}
            onUndo={undo}
            request={requestFor("routines")}
            onRequestDone={requestDone}
            onOpenWeek={(routine) => {
              setRoutinePick({ routine, n: Date.now() });
              showView("routine");
            }}
            onOpenEvent={(id) => openEvent(id, null)}
            onShowDay={openDay}
          /></Zone>
        );
      case "text":
        return (
          <Zone id="PlanTextView"><PlanTextView inputs={inputs} onLoad={(p) => update(() => p)} request={requestFor("text")} onRequestDone={requestDone} /></Zone>
        );
      case "places":
        return (
          <div className="p-4">
            <Zone id="PlacesSection"><PlacesSection inputs={inputs} update={update} /></Zone>
          </div>
        );
      case "plan-settings":
        return (
          <div data-tour="plan-settings-view" className="flex flex-col gap-4 p-4">
            <div data-tour="modifiers">
              <Zone id="ModifierBar"><ModifierBar inputs={inputs} update={update} /></Zone>
            </div>
            <Zone id="AvailabilityPanel"><AvailabilityPanel inputs={inputs} update={update} parts={SETTINGS_PARTS} askRolling={askRolling} onAskedRolling={() => setAskRolling(undefined)} /></Zone>
          </div>
        );
      case "keys":
        return <KeysView />;
      case "branches":
        return <BranchesPanel tree={tree} act={act} sched={sched} fullLog={fullLog} update={update} />;
      case "archived":
        return <Zone id="ArchiveView"><ArchiveView inputs={allInputs!} log={log} update={update} onUndo={undo} request={requestFor("archived")} onRequestDone={requestDone} /></Zone>;
      case "review":
        return <Zone id="ReviewView"><ReviewView inputs={allInputs!} sched={sched} free={free} log={log} update={update} record={record} resolve={resolve} onOpen={(id) => (isArchived(archived ?? new Set(), id) ? askView("archived", "focus") : setEditing(id))} range={reviewed()} onRange={setReviewRange} tree={tree ?? undefined} /></Zone>;
    }
  };

  return (
    // pinned to the window: the page itself never scrolls, only the views inside panels do
    <div className="fixed inset-0 flex flex-col overflow-hidden overscroll-none">
      <Zone id="Header"><Header
        tree={tree}
        canUndo={canUndo}
        canRedo={canRedo}
        update={update}
        log={log}
        fullLog={fullLog}
        replacePlan={replacePlan}
        onOpenBranches={() => showView("branches")}
        sched={sched}
        showTutorialPrompt={showPrompt && !touring}
        onBeginTutorial={beginTour}
        onDismissTutorialPrompt={dismissPrompt}
        syncButton={<SyncButton status={sync.status} onClick={() => setSyncOpen(true)} />}
      /></Zone>
      <SyncDialog open={syncOpen} onOpenChange={setSyncOpen} sync={sync} planName={inputs.name} />
      <Zone id="SyncBar"><SyncBar tree={tree} act={act} /></Zone>
      {storage?.kind === "file" && storage.fresh && !firstRunSeen && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-sky-500/10 px-4 py-2 text-xs text-sky-100">
          <span className="min-w-0 flex-1">
            The desktop app keeps its plans in files, apart from the browser: this is an example plan. To bring yours over, use <b>Export</b> in the browser, then <b>Import</b> here (both in the header). Your files are in <code className="break-all">{storage.where}</code>.
          </span>
          <button type="button" className="underline hover:text-white" onClick={() => setFirstRunSeen(true)}>
            Got it
          </button>
        </div>
      )}
      {damaged.length > 0 && (
        <div role="status" className="border-b border-border bg-amber-500/10 px-4 py-2 text-xs text-amber-100">
          {damaged.length === 1 ? "An older version" : `${damaged.length} older versions`} of this plan can&apos;t be read ({damaged[0].error}
          {damaged.length > 1 ? ", …" : ""}). The current plan is fine; {damaged.length === 1 ? "that version is" : "those versions are"} kept in the file as they were, and history can&apos;t open {damaged.length === 1 ? "it" : "them"}.
        </div>
      )}
      <MarkPlan.Provider value={markPlan}>
        <LiveDock render={renderView} narrow={narrow} titleOf={tabTitle} />
      </MarkPlan.Provider>
      {blockActions.dialog}
      {blockTime.dialog}
      <MoveNote inputs={inputs} edits={edits} onUndo={undo} />
      {askField.dialog}
      <ConfirmHost />
      <Zone id="MarkBar"><MarkBar inputs={inputs} sched={sched} /></Zone>
      <StatusBar inputs={inputs} onReview={openReview} sched={sched} free={free} solving={solving} refining={refining} solveError={solveError} onIssues={openIssues} log={log} record={record} />

      <PomodoroNotifier />
      <Zone id="DesktopBridge"><DesktopBridge
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        onReveal={(r) => {
          setEditing(r.start === undefined ? r.workId : null);
          setMode("today");
          setReveal(r);
        }}
      /></Zone>
      <Zone id="TaskBrowser"><TaskBrowser
        planId={tree?.planId}
        blockTime={blockTime.time}
        settled={!solving && !refining}
        open={browserOpen}
        onOpenChange={setBrowserOpen}
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        record={record}
        onUndo={undo}
        moveNote={<MoveNote inline inputs={inputs} edits={edits} onUndo={undo} />}
        onFind={(id) => {
          revealWork(id);
        }}
        onEdit={setEditing}
        onShowDay={showDay}
        onOpenEvent={openEvent}
        onBrowse={(query, pickFor) => setLister({ query, pickFor })}
        startCreating={browserCreate}
        startQuery={browserQuery}
      /></Zone>
      <Zone id="Tour"><Tour open={touring} onClose={() => setTouring(false)} steps={tutorialSteps({ setSideTab: showSideTab, setView, setSelected: pickDay, sched })} /></Zone>
      <Zone id="EventLister">
        <TodaysLister
          open={!!lister}
          onOpenChange={(o) => !o && setLister(null)}
          plan={inputs}
          initialQuery={lister?.query}
          picking={!!lister?.pickFor}
          title={lister?.pickFor ? `${lister.pickFor.field === "deadline" ? "Deadline" : "Start"} of ${inputs.work.find((w) => w.id === lister.pickFor!.workId)?.name ?? "the task"}: follow an event or marker` : undefined}
          onPick={(h) => {
            const to = lister?.pickFor;
            setLister(null);
            if (!to) return openHit(h);
            update((d) => {
              const w = d.work.find((x) => x.id === to.workId);
              if (w) setDay(w, to.field, h.date, hitRef(h, d));
            });
          }}
        />
      </Zone>
      {placingIds && (
        <PlaceDialog
          open
          onOpenChange={(o) => !o && setPlacingIds(null)}
          work={inputs.work}
          id={placingIds[0]}
          ids={placingIds}
          name={inputs.work.find((w) => w.id === placingIds[0])?.name ?? ""}
          onPlace={(parent, before) => update((d) => void (d.work = placeWorkSet(d.work, placingIds, parent, before)))}
        />
      )}
    </div>
  );
}

/**
 * Today and Focus: a block command runs in the one that shows (Today when it does, else Focus). Which shows is read
 * here, so a layout switch doesn't render the planner and every view again (dock.tsx).
 */
function BlockCommandView({ blockCommand, focus, ...rest }: Omit<ComponentProps<typeof TodayView>, "command"> & { blockCommand: { id: string; n: number } | null }) {
  const todayShown = useLayoutFact((_, l) => shown(l).includes("today"));
  const inToday = todayShown || !!blockCommand?.id.startsWith("today-");
  return <TodayView {...rest} focus={focus} command={focus === !inToday ? blockCommand : null} />;
}

/** The focused panel's view: its keys show in the middle, as Blick's status bar does (read here: a switch doesn't render the whole bar). */
function FocusedKeyHints({ className }: { className: string }) {
  const view = useLayoutFact((_, l) => focused(l).active);
  return <KeyHints hints={viewHints(view)} className={className} />;
}

/** The bottom line: whether everything fits, and by how many hours it doesn't (click: why, in Selection), the solve. */
function StatusBar({
  inputs,
  onReview,
  sched,
  free,
  solving,
  refining = false,
  solveError,
  onIssues,
  log,
  record,
}: {
  /** an instant plan is shown and the solver is refining it (planning/speed/README.md §6) */
  refining?: boolean;
  inputs: PlanInput;
  /** behind, overdue or free hours clicked: the Review view, at that part */
  onReview: (part: "behind" | "overdue" | "free") => void;
  /** the solver's word on free time */
  free: FreeAnswer;
  sched: Schedule | null;
  solving: boolean;
  solveError: string | null;
  onIssues: () => void;
  log: LogEntry[];
  record: RecordLog;
}) {
  const n = (solveError ? 1 : 0) + (sched?.issues.length ?? 0) + (sched?.overcommit ? 1 : 0);
  // the plan you accepted, and Accept (as in Today and Review): always in sight
  const today = useToday();
  // how days before today are planned, once the plan has started (it was in the top bar until 13 Dec 2026)
  const past = inputs.planAhead ? "ahead" : today > inputs.horizon.start ? "today" : null;
  const accepted = viewLog(log).accepted;
  const changed = sched ? changesSinceAccepted(sched, accepted, today).length : 0;
  // the day it was accepted, on this device's clock ("sv" writes YYYY-MM-DD)
  const ago = accepted ? Math.max(0, daysBetweenInclusive(new Date(accepted.at).toLocaleDateString("sv"), today) - 1) : 0;
  const alarm = !!solveError || !!sched?.overcommit;
  // what to catch up on (as Today's Catch up): past their deadline, planned on earlier days and not logged, today off the plan
  const now = useNow();
  const lists = catchUpLists(inputs, sched, log, today, now);
  const overdue = lists.overdue.length;
  const behind = dayOverview(inputs, sched, log, today, now, today).behind?.hours ?? 0;
  return (
    // the bar takes the state's colour when something's wrong, as raddbg's turns red on a breakpoint
    <footer
      data-alarm={alarm || undefined}
      className={cn("flex shrink-0 flex-wrap items-center gap-x-4 border-t px-3 py-1 text-xs text-muted-foreground", alarm ? "border-red-500/50 bg-red-950/60" : "border-border/70")}
    >
      <button type="button" data-tour="issues" onClick={onIssues} title="Why the plan is as it is" className={n ? "text-amber-300 hover:text-amber-200" : "text-emerald-300 hover:text-emerald-200"}>
        {!sched && !solveError ? "…" : n ? `▲ ${n} ${n === 1 ? "issue" : "issues"}` : "● everything fits"}
      </button>
      {/* the hours over (as the banner above the old Plan timeline said): always in sight */}
      {sched?.overcommit && (
        <button type="button" data-testid="hours-over" onClick={onIssues} title="Ways to fit it, in Selection" className="font-medium text-red-300 tabular-nums hover:text-red-200">
          {fmtH(sched.overcommit.total)} more than you have
          {sched.overcommit.byWhen ? `, first by ${withTime(formatShort(sched.overcommit.byWhen), sched.overcommit.byTime)}` : ""}
        </button>
      )}
      {behind > 0 && (
        <button type="button" data-testid="behind" onClick={() => onReview("behind")} title="Today off the plan (not checked in, skipped, done outside it): what to do, in Review" className="font-medium text-amber-300 tabular-nums hover:text-amber-200">
          {fmtH(behind)} behind
        </button>
      )}
      {/* no "missed" here (the user's ask, 14 Dec 2026): what wasn't done on earlier days is back in the plan and
          shows as each day's result in Today; if it doesn't fit, "more than you have" says so */}
      {/* what can be taken off today, and before the critical deadline (the user's ask, 23 Dec 2026) */}
      {sched && !sched.overcommit && (
        <FreeNote inputs={inputs} sched={sched} log={log} today={today} minute={Math.floor(now / 15) * 15} answer={free} onClick={() => onReview("free")} />
      )}
      {overdue > 0 && (
        <button type="button" data-testid="overdue" onClick={() => onReview("overdue")} title="Past their deadline and not done: decide what to do with them, in Review" className="font-medium text-amber-300 tabular-nums hover:text-amber-200">
          {overdue} overdue
        </button>
      )}
      <span data-testid="solve-state" className="tabular-nums" title={sched?.solverStatus.startsWith("Instant") ? "Planned by the quick planner (Instant plan); the solver found nothing clearly better" : undefined}>
        {solving ? "solving…" : sched?.solveMs !== undefined ? `${sched.solverStatus.startsWith("Instant") ? "planned" : "solved"} in ${Math.round(sched.solveMs)} ms` : ""}
      </span>
      {refining && !solving && (
        <span data-testid="refining" className="animate-pulse text-muted-foreground/70" title="This plan came at once; the solver is checking for a better one. It replaces this plan only if it fits more work, or is clearly better.">
          refining…
        </span>
      )}
      {past && (
        <span
          data-tour="replan"
          className="shrink-0"
          title={
            past === "ahead"
              ? "Past days are planned like any other (what-if). Turn it off in Plan settings → Horizon to plan from today, with past days set by what you logged."
              : "Days before today are what you logged; every change plans from today on, so nothing new lands in the past. Missed work shows in Today's Catch up to tick or skip. To plan past days too, see Plan settings → Horizon."
          }
        >
          {past === "ahead" ? "planning past days too" : "planning from today"}
        </span>
      )}
      <FocusedKeyHints className="hidden min-w-0 flex-1 flex-nowrap overflow-hidden text-[11px] lg:flex" />
      <span className="ml-auto flex items-center gap-2">
        <span>{accepted ? `accepted ${ago === 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}${changed ? ` · ${changed} ${changed === 1 ? "task" : "tasks"} moved since` : ""}` : "not accepted yet"}</span>
        {sched && (changed > 0 || !accepted) && (
          <button type="button" onClick={() => record([acceptEntry(sched, today)])} title="Keep this plan: later re-plans move as little of it as they can" className="rounded border border-border px-1.5 text-foreground hover:bg-muted">
            {accepted ? "Accept changes" : "Accept this plan"}
          </button>
        )}
      </span>
    </footer>
  );
}
