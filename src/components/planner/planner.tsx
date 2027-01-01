"use client";

import "@/lib/device";
import type { Hit } from "@/core/event-query";
import { EventLister } from "./event-lister";
import { ConfirmHost } from "./confirm";
import dynamic from "next/dynamic";
import { startTransition, useEffect, useRef, useState, type ComponentProps } from "react";
import { SettingsView } from "./settings-view";
import { RoutinesPanel } from "./routines-section";
import { EventsView, MarkersView, RoutinesView } from "./list-views";
import type { ListRequest } from "./lister-view";
import { PlanTextView } from "./text-view";

/** Where each section (`data-jump`) is, for the palette's "go to". */
const JUMP_VIEWS: Record<JumpTarget, ViewId> = {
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
import { useKeylists } from "./roving";
import { RENAME_EVENT, WorkDetails, WorkPanel } from "./work-panel";
import { TaskEditor } from "./task-editor";
import { useAsk } from "./ask";
import { Header } from "./header";
import { askSetting } from "@/logic/settings";
import { DayDetail, Explanation, IssuesBanner } from "./results";
import type { Brush } from "./timeline";
import { TimelineView } from "./timeline-view";
import { Tour } from "./tour";
import { tutorialSteps } from "./tutorial-steps";
import { usePlanner } from "./use-planner";
import type { RecordLog } from "@/logic/session";
import { Zone } from "./prof-zone";
import { WeekView } from "./week-view";
import { TodayView } from "./today-view";
import { useNow, useToday } from "./use-now";
import { FreeNote } from "./free-note";
import type { FreeAnswer } from "@/logic/free-check";
import { TaskBrowser } from "./task-browser";
import { DesktopBridge, type Reveal } from "./desktop-bridge";
import { MENU_EVENT } from "@/lib/desktop-events";
import { focusCycleName } from "./cycle-editor";
import { runCommand, setCommandTarget } from "@/logic/commands";
import { actionOf, withModifier, worksInFields } from "@/logic/keymap";
import { KeysView } from "./keys-dialog";
import { blockNow } from "@/logic/block-time";
import { useBlockTime } from "./use-block-time";
import { rangeCommand } from "./slot-bar";
import { type Block, blockStatus } from "@/logic/blocks";
import { useBlockActions } from "./block-actions";
import { BranchesPanel } from "./branches-panel";
import { focusSelected, pickRow, selectTask } from "@/logic/selection";
import { usePickedRow, useSelectedTask } from "./use-stores";
import { cycleArea, focusTopBar } from "./areas";
import type { LogEntry } from "@/core/log";
import { noteBlock, onPickBlock, pickedBlock } from "@/logic/marks";
import { MarkBar } from "./mark-bar";
import { GarageLarge } from "./garage-large";
import { ProgressCorner } from "./progress-corner";
import { PomodoroChip } from "./pomodoro-face";
import { TimerStrip, TimerTaskDialog } from "./timer-panel";
import { PomodoroNotifier, PomodoroView } from "./pomodoro-view";
import { MarkPlan } from "./mark-find";
import { ArchiveView } from "./archive-view";
import type { PlanInput } from "@/core/schema";
import { fmtH, type Schedule } from "@/core/schedule";
import { PlaceDialog } from "./place-dialog";
import { ExamWorkDialog } from "./exam-work";
import { SplitStepsDialog } from "./steps-split";
import { MoveNote, useEdits } from "./move-note";
import { askDates } from "./date-nav";
import { askGive } from "./review-gives";
import { ReviewView } from "./review-view";
import { MovedParts, WaitingGroups } from "./waiting-note";
import type { ReviewRange } from "@/core/review";
import { ScheduleView } from "./schedule-view";
import { SyncBar } from "./sync-bar";
import { cleanSyncFromHere, SyncButton, SyncDialog } from "./sync-dialog";
import { useSync } from "./use-sync";
import { LiveDock, openNewTabMenu } from "./dock";
import { FIND_COMMANDS, FIND_VIEWS, findInView, focusSearch, type FindView } from "./view-find";
import { KeyHints, viewHints } from "./key-hints";
import { cn } from "@/lib/utils";
import { PlacesSection } from "./places-section";
import { closeTab, focused, isPin, panelOf, shown, type ViewId, viewTitle } from "@/logic/dock";
import { changeLayout, currentLayout } from "@/logic/layouts";
import { useLayoutFact } from "./use-layouts";
import { startLayoutRename } from "./layout-tabs";
import { claimSelection, onClaimSelection, type Place, releaseSelection, selectionOwner } from "@/logic/selection-owner";
import { setPomodoroNotify } from "@/lib/pomodoro";
import { inArchive } from "@/logic/archive";
import { eventPlace, followHit } from "@/logic/event-place";
import { fixPlan } from "@/logic/plan-edits";
import { showEmptySections } from "@/logic/review-empty";
import { askedRange, reviewedRange } from "@/logic/review-range";
import { carryOut, type JumpTarget, LIST_VIEWS, nameIn, type ReviewPart, type Screen } from "@/logic/run-command";
import { acceptPlan, planStatus } from "@/logic/status";
import { selectionTarget } from "@/logic/task-commands";
import { isGroup, placeTasks } from "@/logic/task-edits";
import { ensureSelection, showMode, showPin, showView } from "@/logic/views";
import { SelectionTarget, useSelectionOwner } from "./selection-slot";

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

/** The app is the window: while it's open the page never scrolls, even when a popover sticks out past an edge. */
/** The keys in a field once its view shows, what's in it picked to type over. */
const typeOver = (field: string) =>
  void setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>(field);
    el?.focus();
    el?.select();
  }, 200);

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
  const nameOf = (id: string) => nameIn(inputs, sched, id);
  // a block's day, start and length, changed from any view, by a command or by `$ +30m` (logic/block-time.ts)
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
  // another task for the timer's time, at Stop
  const [timerPick, setTimerPick] = useState(false);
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
      if ((id?.startsWith("cmd:task-") || id?.startsWith("cmd:marks-")) && !worksInFields(e) && document.querySelector('[data-slot="dialog-content"]')) return;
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
        setBrowserOpen((o) => (withModifier(e) ? !o : true));
      } else if (id?.startsWith("cmd:")) {
        e.preventDefault();
        runCommand(id.slice(4));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
  // the palette asked to make the end rolling: Settings opens its review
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
  // the block picked with the task, in any view: Selection is then that block's (logic/blocks.ts)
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
  const showSelection = (place: Place = "selection") => ensureSelection(place, narrow);
  // views claim Selection (selection-slot.tsx); this brings it into sight
  useEffect(() => {
    // the range's tab goes with the range; its neighbour (Selection) shows again
    onClaimSelection(showSelection, (place) => {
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
  const openReview = (part: ReviewPart) => {
    showView("review");
    // once Review is drawn: on a busy computer that takes longer than any fixed wait. A part that isn't there (nothing overdue): its top
    const from = performance.now();
    let cleared = false;
    const go = () => {
      const view = document.querySelector<HTMLElement>('[data-testid="review-view"]');
      const shown = !!view?.getClientRects().length;
      // a search there may have left the part out
      if (shown && !cleared) {
        cleared = true;
        findInView("review", "clear");
        return void setTimeout(go, 40);
      }
      const found = shown ? view!.querySelector<HTMLElement>(`[data-catchup="${part}"]`) : null;
      const at = found?.getClientRects().length ? found : null;
      // left out for having nothing to say: asked for, it shows
      if (!at && view?.querySelector(`[data-left-out="${part}"]`)) showEmptySections(true);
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
  const reviewed = () => reviewedRange(reviewRange, inputs!);
  const reviewDates = (ask: string) => {
    showView("review");
    if (ask !== "pick") setTimeout(() => document.querySelector('[data-testid="review-view"]')?.scrollIntoView({ block: "start" }), 80);
    if (ask !== "pick") setReviewRange(askedRange(ask, reviewed(), inputs!));
    // the palette gives the focus back as it closes; then the first date has it
    else setTimeout(() => document.querySelector<HTMLElement>("[data-review-dates] button")?.focus(), 200);
  };
  useEffect(() =>
    setCommandTarget(() => {
      const id = selectionTarget({ inputs, editing });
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
  /** the old sidebar's tabs: Projects is the Tasks view, its Schedule tab is Settings (for now) */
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
    if (eventPlace(inputs, eventId, date) === "routine") openInRoutine(eventId);
    else {
      showView("calendar");
      if (date) setScheduleFocus({ eventId, date, n: Date.now() });
    }
  };
  /** A pick of the events' search or lister: the event, or the marker's day. */
  const openHit = (h: Hit) => (h.kind === "event" ? openEvent(h.id, h.date) : showDay(h.date));

  /** A section (`data-jump`): open the view that holds it, scroll to it and flash it. */
  const jumpTo = (target: JumpTarget) => {
    showView(JUMP_VIEWS[target]);
    // a search there may have hidden it
    if (JUMP_VIEWS[target] === "plan-settings") askSetting("settings", null);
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
    // what a command asks of the page. The waits are for the palette, which gives the focus back as it closes, and for a view to be drawn
    const screen: Screen = {
      undoText(which) {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !(el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return false;
        document.execCommand(which);
        return true;
      },
      openPalette({ query, create } = {}) {
        if (query !== undefined) setBrowserQuery(query);
        if (create) setBrowserCreate(true);
        setBrowserOpen(true);
      },
      openLister: (query) => setLister({ query }),
      pickTimerTask: () => setTimerPick(true),
      openHit,
      startTour: beginTour,
      openSync: () => setSyncOpen(true),
      cleanSync() {
        if (sync.canOverride) void cleanSyncFromHere(sync, inputs?.name ?? "");
        return sync.canOverride;
      },
      edit: setEditing,
      reveal: revealWork,
      rename: renameTask,
      editRepeatStop: () => void setTimeout(() => (document.querySelector<HTMLElement>("[data-stop-text]") ?? document.querySelector<HTMLElement>('[aria-label="Repeats"]'))?.focus(), 150),
      openColor: (id) =>
        void setTimeout(() => {
          const el = document.querySelector<HTMLInputElement>(`input[data-color="${CSS.escape(id)}"]`);
          if (el) openSwatch(el);
        }, 120),
      place: setPlacingIds,
      openIssues,
      askView,
      askDates,
      openReview,
      reviewDates,
      askGive: (ask) => void setTimeout(() => askGive(ask), 200),
      // (the clipboard needs the page focused)
      copyReview: () => void setTimeout(() => document.querySelector<HTMLElement>("[data-review-copy]")?.click(), 200),
      ensureSelection: showSelection,
      jumpTo,
      editCycleName: (id) => void setTimeout(() => focusCycleName(id), 450),
      askRolling: () => setAskRolling(Date.now()),
      focusWaits: () => void setTimeout(() => document.querySelector<HTMLElement>("[data-waits] [data-row-pick][data-current]")?.focus(), 250),
      openNewTab: openNewTabMenu,
      focusPanel: () => void requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-panel][data-focused]")?.focus()),
      find(id) {
        const view = focused(currentLayout()).active;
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
        } else setBrowserOpen(true);
      },
      renameLayout: () => void requestAnimationFrame(startLayoutRename),
      askToday: (id) => setBlockCommand({ id, n: Date.now() }),
      onRange: rangeCommand,
      editPomodoroLength: () => typeOver("[data-pomodoro-length] input"),
      editPomodoroLengths: () => typeOver("[data-pomodoro-lengths] input"),
      notifyPomodoro: setPomodoroNotify,
      moveArea: cycleArea,
      focusTopBar,
    };
    onMenu.current = (id) =>
      carryOut(id, { planId: tree?.planId, inputs, sched, log, update, record, resolve, undo, redo, editing, editBlock: editFrom?.block, blockTime: blockTime.time, blockActions: blockActions.actionsFor, ask: askField.ask, screen });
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
    return w ? <WorkDetails work={w} inputs={inputs} update={update} isParent={isGroup(inputs, id)} result={sched?.buckets.find((b) => b.id === id)} log={log} record={record} inEditor /> : null;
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
  const pin = (id: string) => {
    setEditing(null);
    showPin(id);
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
          <Zone id="WaitingGroups"><WaitingGroups inputs={inputs} sched={sched} update={update} /><MovedParts inputs={inputs} update={update} /></Zone>
          <Zone id="IssuesBanner"><IssuesBanner sched={sched} solveError={solveError} onFix={(fix) => update((d) => fixPlan(d, fix))} /></Zone>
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
              <span className="text-xs text-muted-foreground">What repeats every week: work time, classes, events, routines and their rules, the daily checklist. The Calendar shows how it falls on each date.</span>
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
          <SettingsView inputs={inputs} update={update} planId={tree.planId} askRolling={askRolling} onAskedRolling={() => setAskRolling(undefined)} />
        );
      case "keys":
        return <KeysView />;
      case "branches":
        return <BranchesPanel tree={tree} act={act} sched={sched} fullLog={fullLog} update={update} />;
      case "archived":
        return <Zone id="ArchiveView"><ArchiveView inputs={allInputs!} log={log} update={update} onUndo={undo} request={requestFor("archived")} onRequestDone={requestDone} /></Zone>;
      case "review":
        return <Zone id="ReviewView"><ReviewView inputs={allInputs!} sched={sched} free={free} log={log} update={update} record={record} resolve={resolve} onOpen={(id) => (inArchive(archived, id) ? askView("archived", "focus") : setEditing(id))} range={reviewed()} onRange={setReviewRange} tree={tree ?? undefined} /></Zone>;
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
      {inputs && <ExamWorkDialog inputs={inputs} sched={sched} log={log} update={update} />}
      {inputs && <SplitStepsDialog inputs={inputs} log={log} update={update} record={record} />}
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
      <TimerLine log={log} />
      <StatusBar inputs={inputs} onReview={openReview} sched={sched} free={free} solving={solving} refining={refining} solveError={solveError} onIssues={openIssues} log={log} record={record} />

      <PomodoroNotifier />
      <Zone id="DesktopBridge"><DesktopBridge
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        record={record}
        resolve={resolve}
        onReveal={(r) => {
          setEditing(r.start === undefined ? r.workId : null);
          showMode("today");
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
      <Zone id="Tour"><Tour open={touring} onClose={() => setTouring(false)} steps={tutorialSteps({ setSideTab: showSideTab, setView, setSelected: pickDay, showEvents: () => showView("events"), sched })} /></Zone>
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
            update((d) => followHit(d, to.workId, to.field, h));
          }}
        />
      </Zone>
      <Zone id="TimerTasks"><TimerTaskDialog open={timerPick} onOpenChange={setTimerPick} inputs={inputs} sched={sched} log={log} /></Zone>
      <Zone id="Garage"><GarageLarge inputs={inputs} sched={sched} log={log} /></Zone>
      <Zone id="ProgressCorner"><ProgressCorner inputs={inputs} sched={sched} log={log} /></Zone>
      {placingIds && (
        <PlaceDialog
          open
          onOpenChange={(o) => !o && setPlacingIds(null)}
          work={inputs.work}
          id={placingIds[0]}
          ids={placingIds}
          name={inputs.work.find((w) => w.id === placingIds[0])?.name ?? ""}
          onPlace={(parent, before) => update((d) => placeTasks(d, placingIds, parent, before))}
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

/** The timer in a line, while no view that shows it is in sight. */
function TimerLine({ log }: { log: LogEntry[] }) {
  const inSight = useLayoutFact((_, l) => shown(l).some((v) => v === "today" || v === "focus" || v === "pomodoro"));
  return <TimerStrip log={log} hidden={inSight} />;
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
  // the plan you accepted, and Accept (as in Today and Review): always in sight
  const today = useToday();
  const now = useNow();
  const { issues: n, over, overText, past, accepted, moved: changed, overdue, behind } = planStatus(inputs, sched, log, solveError, today, now);
  const ago = accepted?.daysAgo;
  const alarm = !!solveError || over;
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
        <button type="button" data-testid="hours-over" onClick={onIssues} title={over ? "Ways to fit it, in Selection" : "The plan so far leaves some work out, but a better one may fit it all"} className={over ? "font-medium text-red-300 tabular-nums hover:text-red-200" : "text-amber-300 hover:text-amber-200"}>
          {overText}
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
              ? "Past days are planned like any other (what-if). Turn it off in Settings → Horizon to plan from today, with past days set by what you logged."
              : "Days before today are what you logged; every change plans from today on, so nothing new lands in the past. Missed work shows in Today's Catch up to tick or skip. To plan past days too, see Settings → Horizon."
          }
        >
          {past === "ahead" ? "planning past days too" : "planning from today"}
        </span>
      )}
      <PomodoroChip />
      <FocusedKeyHints className="hidden min-w-0 flex-1 flex-nowrap overflow-hidden text-[11px] lg:flex" />
      <span className="ml-auto flex items-center gap-2">
        <span>{accepted ? `accepted ${ago === 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}${changed ? ` · ${changed} ${changed === 1 ? "task" : "tasks"} moved since` : ""}` : "not accepted yet"}</span>
        {sched && (changed > 0 || !accepted) && (
          <button type="button" onClick={() => acceptPlan(record, sched, today)} title="Keep this plan: later re-plans move as little of it as they can" className="rounded border border-border px-1.5 text-foreground hover:bg-muted">
            {accepted ? "Accept changes" : "Accept this plan"}
          </button>
        )}
      </span>
    </footer>
  );
}
