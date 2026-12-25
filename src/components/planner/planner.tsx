"use client";

import dynamic from "next/dynamic";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AvailabilityPanel } from "./availability-panel";
import { useKeylists } from "./roving";
import { WorkDetails, WorkPanel } from "./work-panel";
import { TaskEditor } from "./task-editor";
import { hasChildren, indentWorkSet, moveWorkSet, outdentWorkSet, placeWorkSet, removeWork } from "@/core/work";
import { Header } from "./header";
import { ModifierBar } from "./modifier-bar";
import { DayDetail, Explanation, Heatmap, IssuesBanner, WeeklyBars } from "./results";
import { SidebarResizer, useSidebarCollapsed, useSidebarWidth } from "./sidebar-resizer";
import { Timeline, type Brush } from "./timeline";
import { Tour } from "./tour";
import { tutorialSteps } from "./tutorial-steps";
import { usePlanner } from "./use-planner";
import { Zone } from "./prof-zone";
import { WeekView } from "./week-view";
import { TodayView } from "./today-view";
import { TaskBrowser } from "./task-browser";
import { DesktopBridge, type Reveal } from "./desktop-bridge";
import { MENU_EVENT } from "@/lib/desktop-events";
import { JUMP_SIDEBAR, runCommand } from "./commands";
import { actionOf } from "./keymap";
import { comboOf, hasCommandModifier, worksWhileTyping } from "@/core/keys";
import { KeysDialog } from "./keys-dialog";
import { focusSelected, selectTask, selectedTask, selectedTasks } from "./selection";
import { cycleArea } from "./areas";
import { entry, removeEntries, viewLog } from "@/core/log";
import { projectOf } from "@/core/projects";
import type { Work } from "@/core/schema";
import { PlaceDialog } from "./place-dialog";
import { addDays, todayISO } from "@/core/dates";
import { ReviewView } from "./review-view";
import { ScheduleView } from "./schedule-view";
import { cn } from "@/lib/utils";
import { applyFix } from "@/core/overcommit";
import { SyncBar } from "./sync-bar";
import { ConfirmHost } from "./confirm";
import { cleanSyncFromHere, SyncButton, SyncDialog } from "./sync-dialog";
import { useSync } from "./use-sync";
import { useAsk } from "./ask";
import { isListCommand, runListCommand } from "./list-commands";
import { TimerStrip } from "./timer-panel";
import { timerSaw } from "@/logic/timer";
import type { RecordLog } from "./use-planner";

type SideTab = "buckets" | "availability";
type View = "weeks" | "calendar" | "heatmap" | "explain" | "graph";

// React Flow + ELK load only when the Graph tab is opened
const GraphView = dynamic(() => import("./graph-view").then((m) => m.GraphView), {
  ssr: false,
  loading: () => <p className="p-4 text-sm text-muted-foreground">Loading graph…</p>,
});

const PROMPT_KEY = "shed.tutorialPrompt";
const MODE_KEY = "shed.mode";
type Mode = "today" | "plan" | "schedule" | "review";

/** Timeline-centred workbench: inspector on the left, shared axis + results on the right. */
export function Planner() {
  const { tree, log, fullLog, inputs, sched, solving, solveError, update, act, record: write, replacePlan, resolve, storage, damaged, current, applyIncoming, undo, redo, canUndo, canRedo } = usePlanner();
  // the timer goes on with what's next when the task it is on is finished, from whatever view
  const record: RecordLog = (entries, opts) => {
    write(entries, opts);
    const finished = entries.flatMap((e) => (e.kind === "done" ? [e.workId] : []));
    if (finished.length && inputs) timerSaw({ inputs, sched, log, name: (id) => sched?.buckets.find((b) => b.id === id)?.name ?? inputs.work.find((w) => w.id === id)?.name ?? "a task" }, finished);
  };
  const { ask, dialog: askDialog } = useAsk();
  // a line about what a command did, or why it did nothing; it goes by itself
  const [note, setNote] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!note) return;
    const h = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(h);
  }, [note]);
  // sync between devices (use-sync.ts): the header shows it, the dialog sets it up
  const sync = useSync({ tree, fullLog, current, applyIncoming, replacePlan });
  // Up and Down between the rows of every list (Today's agenda, Review, Schedule's lists)
  useKeylists();
  const [syncOpen, setSyncOpen] = useState(false);
  const [firstRunSeen, setFirstRunSeen] = useState(false);
  // Plan (the workbench) or Today (the daily loop); phones start on Today
  const [mode, setModeState] = useState<Mode>(() =>
    typeof window === "undefined" ? "plan" : ((localStorage.getItem(MODE_KEY) as Mode | null) ?? (window.innerWidth < 768 ? "today" : "plan")),
  );
  // the task browser (Ctrl+K, /, or the search icon in the top bar)
  const [browserOpen, setBrowserOpenState] = useState(false);
  const [browserCreate, setBrowserCreate] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  // what the palette's search starts with: ">" from Ctrl+Shift+P
  const [browserQuery, setBrowserQuery] = useState("");
  // Move the task to… (the command): the task being placed
  // Move to…: the task, or the selected set (they land one after another)
  const [placingIds, setPlacingIds] = useState<string[] | null>(null);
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
      // keys from the keymap (keymap.ts; changed in Keyboard shortcuts): undo and redo are use-planner's
      // a row or the palette's tree used the key already (its own task moves)
      if (e.defaultPrevented) return;
      const id = actionOf(e, "global", typing);
      // a command on the task while typing in another field would surprise (the outline and the tree have their
      // own moves); Rename (F2) works there too: in the task's own name field it selects the name
      if (typing && id?.startsWith("cmd:task-") && id !== "cmd:task-rename") return;
      // a single letter while a dialog is open (Sync, Keyboard shortcuts…) is meant for the dialog, not the task
      if (id?.startsWith("cmd:task-") && !worksWhileTyping(comboOf(e) ?? "") && document.querySelector('[data-slot="dialog-content"]')) return;
      if (id === "palette-commands") {
        e.preventDefault();
        setBrowserQuery(">");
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
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem(MODE_KEY, m);
  };
  const [brush, setBrush] = useState<Brush>({ on: false, value: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<View>("weeks");
  const [scheduleTab, setScheduleTab] = useState<"dates" | "week">("dates");
  // a class to open in Schedule → Dates (from the ↻ on a generated task)
  const [scheduleFocus, setScheduleFocus] = useState<{ eventId: string; date: string; n: number } | null>(null);
  const [routineFocus, setRoutineFocus] = useState<{ eventId: string; n: number } | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("buckets");
  // work selected in the outline or the graph; `reveal` changes when the outline should scroll to it and open its details
  const [workFocus, setWorkFocus] = useState<{ id: string; reveal: number } | null>(null);
  const [graphFull, setGraphFull] = useState(false);
  /**
   * Rename (F2): the task's name field with the name selected, where it shows (its panel, else its row
   * in Plan → Projects), or its panel opened for it.
   */
  const renameTask = (id: string) => {
    const field = () =>
      [`[data-task-name="${CSS.escape(id)}"]`, `[data-work-name="${CSS.escape(id)}"]`]
        .map((q) => document.querySelector<HTMLInputElement>(q))
        .find((el) => el && el.offsetParent !== null);
    const go = (tries: number) => {
      const el = field();
      if (el) {
        el.focus();
        el.select();
        // a dialog closing (the palette) hands focus back a moment later: take it again
        setTimeout(() => {
          if (document.activeElement !== el && el.isConnected) {
            el.focus();
            el.select();
          }
        }, 250);
      } else if (tries > 0) requestAnimationFrame(() => go(tries - 1));
    };
    if (field()) return go(0);
    setEditing(id);
    go(10);
  };
  const revealWork = (id: string) => {
    showSideTab("buckets");
    setWorkFocus((f) => ({ id, reveal: (f?.reveal ?? 0) + 1 }));
  };
  const [touring, setTouring] = useState(false);
  // a block Peek today asked to see (desktop app)
  const [reveal, setReveal] = useState<Reveal | null>(null);
  // a command on Today's current block (block-*), run by Today once it shows today
  const [blockCommand, setBlockCommand] = useState<{ id: string; n: number } | null>(null);
  // the task being edited (from the task browser, Projects or the calendar; Today has its own)
  const [editing, setEditing] = useState<string | null>(null);
  // a task whose blocks the calendar highlights ("where it ended up")
  const [highlight, setHighlight] = useState<string | null>(null);
  const showDay = (date: string, workId?: string) => {
    setEditing(null);
    setMode("plan");
    setView("calendar");
    setSelected(date);
    if (workId) setHighlight(workId);
  };
  // not rendered until the plan loads (client only), so reading storage here can't cause a hydration mismatch
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed();
  /** switch the sidebar tab, unfolding the sidebar if needed */
  const showSideTab = (t: SideTab) => {
    setSidebarCollapsed(false);
    setSideTab(t);
  };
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

  /** A sidebar section (`data-jump`): open the Plan's Schedule tab, scroll to it and flash it. */
  const jumpTo = (target: string) => {
    if (!(JUMP_SIDEBAR as readonly string[]).includes(target)) return;
    setMode("plan");
    showSideTab("availability");
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-jump="${target}"]`);
      if (!el) return;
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
      } else if (id.startsWith("view-")) setMode(id.slice(5) as Mode);
      else if (id === "search") setBrowserOpen(true);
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
      else if (id.startsWith("go-plan-")) {
        setMode("plan");
        setView(({ weeks: "weeks", calendar: "calendar", days: "heatmap", explain: "explain", graph: "graph" } as const)[id.slice(8) as "weeks"] ?? "weeks");
      } else if (id === "go-schedule-dates" || id === "go-schedule-week") {
        setScheduleTab(id === "go-schedule-week" ? "week" : "dates");
        setMode("schedule");
      } else if (id === "go-side-projects" || id === "go-side-schedule") {
        setMode("plan");
        showSideTab(id === "go-side-projects" ? "buckets" : "availability");
      } else if (id.startsWith("jump-")) jumpTo(id.slice(5));
      else if (id === "replan") {
        const t = todayISO();
        if (inputs?.replanFrom !== t) update((p) => void (p.replanFrom = t));
        resolve();
      } else if (isListCommand(id)) {
        if (!inputs) return;
        const show = () => setMode("today");
        runListCommand(id, { inputs, sched, log, update, record, resolve, ask, say: (text) => setNote({ text }), show, today: (id) => (show(), setBlockCommand({ id, n: Date.now() })), open: setEditing });
      } else if (id.startsWith("block-")) {
        setMode("today");
        setBlockCommand({ id, n: Date.now() });
      } else if (id === "sync") setSyncOpen(true);
      // signed in and unlocked: ask, then clean; otherwise the Sync dialog, to get there first
      else if (id === "sync-override") {
        if (sync.canOverride) void cleanSyncFromHere(sync, inputs?.name ?? "");
        else setSyncOpen(true);
      }
      else if (id === "keys") setKeysOpen(true);
      // commands on the task: the selected one (selection.ts), else the one open in its panel or picked in Plan → Projects
      else if (id.startsWith("task-")) {
        const t = [selectedTask(), editing, workFocus?.id].find((x) => x && inputs?.work.some((w) => w.id === x));
        const w = t ? inputs?.work.find((x) => x.id === t) : undefined;
        if (!t || !w || !inputs) return;
        const today = todayISO();
        // several selected (selection.ts): the commands that make sense on many run on all of them, as one step (one Undo)
        const set = selectedTasks().filter((x) => inputs.work.some((y) => y.id === x));
        const many = set.length > 1 && set.includes(t) ? set : [t];
        const each = (fn: (x: Work) => void) =>
          update((d) => {
            for (const x of d.work) if (many.includes(x.id)) fn(x);
          });
        if (id === "task-move-to") setPlacingIds(many);
        else if (id === "task-rename") renameTask(t);
        else if (id === "task-open") setEditing(t);
        else if (id === "task-find") {
          setMode("plan");
          revealWork(t);
        } else if (id === "task-project") {
          const p = projectOf(inputs.work, t);
          if (!p || p.id === t) return;
          selectTask(p.id);
          setMode("plan");
          revealWork(p.id);
        } else if (id === "task-done") {
          // all done already: reopen them; else mark the rest done
          const done = viewLog(log).done;
          record(many.every((x) => done.has(x)) ? removeEntries(log, (e) => e.kind === "done" && many.includes(e.workId)) : many.filter((x) => !done.has(x)).map((x) => entry({ kind: "done", workId: x, date: today })));
        } else if (id === "task-big3") {
          const on = inputs.work.filter((x) => x.today === today).map((x) => x.id);
          if (many.every((x) => on.includes(x))) each((x) => void delete x.today);
          // the Big 3 holds three: as many as fit, in their order
          else {
            const add = many.filter((x) => !on.includes(x)).slice(0, Math.max(0, 3 - on.length));
            if (add.length) update((d) => void d.work.forEach((x) => add.includes(x.id) && (x.today = today)));
          }
        } else if (id.startsWith("task-status-")) {
          const s = id.slice(12) as "next" | "inbox" | "backlog" | "dropped";
          each((x) => {
            if (s === "next") delete x.status;
            else x.status = s;
          });
        } else if (id === "task-deadline-week")
          each((x) => {
            delete x.deadlineMarker;
            x.deadline = addDays(today, 7);
          });
        else if (id === "task-essential") {
          // all the same way: the opposite of the current one's
          const to = !(w.essential ?? !!w.setTime);
          each((x) => void (x.essential = to));
        } else if (id === "task-delete") {
          // one task goes at once (Undo brings it back); one with parts, or several, asks first
          const parts = many.some((x) => hasChildren(inputs.work, x));
          if (many.length > 1 ? !window.confirm(`Delete these ${many.length} tasks${parts ? " and everything inside them" : ""}? Undo brings them back.`) : parts && !window.confirm(`Delete "${w.name}" and everything inside it? Undo brings it back.`)) return;
          update((d) => {
            for (const x of many) {
              const { work, removed } = removeWork(d.work, x);
              d.work = work;
              d.locks = d.locks.filter((l) => !removed.has(l.workId));
            }
          });
          if (editing && many.includes(editing)) setEditing(null);
          selectTask(null);
        } else
          update((d) => {
            d.work = id === "task-move-up" ? moveWorkSet(d.work, many, -1) : id === "task-move-down" ? moveWorkSet(d.work, many, 1) : id === "task-nest" ? indentWorkSet(d.work, many) : outdentWorkSet(d.work, many);
          });
      }
      else if (id === "area-next" || id === "area-prev") cycleArea(id === "area-next" ? 1 : -1);
      else if (id === "toggle-sidebar") {
        setMode("plan");
        setSidebarCollapsed(!sidebarCollapsed);
      }
    };
  });
  useEffect(() => {
    const h = (e: Event) => onMenu.current((e as CustomEvent<string>).detail);
    window.addEventListener(MENU_EVENT, h);
    return () => window.removeEventListener(MENU_EVENT, h);
  }, []);

  if (!tree || !inputs) return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading…</div>;
  // Projects' details for a task, folded under "More settings" in its editor
  const more = (id: string) => {
    const w = inputs.work.find((x) => x.id === id);
    return w ? <WorkDetails work={w} inputs={inputs} update={update} isParent={hasChildren(inputs.work, id)} result={sched?.buckets.find((b) => b.id === id)} log={log} record={record} inEditor /> : null;
  };

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <Zone id="Header"><Header
        tree={tree}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        update={update}
        act={act}
        log={log}
        fullLog={fullLog}
        replacePlan={replacePlan}
        solving={solving}
        solveMs={sched?.solveMs}
        mode={mode}
        onMode={setMode}
        sched={sched}
        onOpenBrowser={() => setBrowserOpen(true)}
        showTutorialPrompt={showPrompt && !touring && mode === "plan"}
        onBeginTutorial={beginTour}
        onDismissTutorialPrompt={dismissPrompt}
        syncButton={<SyncButton status={sync.status} onClick={() => setSyncOpen(true)} />}
      /></Zone>
      <ConfirmHost />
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
      {mode === "today" && (
        <div data-area="Today" className="flex-1 overflow-y-auto">
          <Zone id="TodayView"><TodayView
            inputs={inputs}
            sched={sched}
            log={log}
            update={update}
            record={record}
            resolve={resolve}
            onJump={(id) => {
              setMode("plan");
              revealWork(id);
            }}
            renderMore={more}
            reveal={reveal}
            command={blockCommand}
            onCommandDone={() => setBlockCommand(null)}
            onSource={(s) => {
              if (s.kind === "event") {
                setScheduleTab("dates");
                setScheduleFocus({ eventId: s.eventId, date: s.date, n: Date.now() });
                setMode("schedule");
              } else {
                setMode("plan");
                revealWork(s.workId);
              }
            }}
          /></Zone>
        </div>
      )}
      {mode === "schedule" && (
        <div data-area="Schedule" className="flex-1 overflow-y-auto">
          <Zone id="ScheduleView"><ScheduleView inputs={inputs} update={update} onUndo={undo} tab={scheduleTab} onTab={setScheduleTab} focus={scheduleFocus} routineFocus={routineFocus} /></Zone>
        </div>
      )}
      {mode === "review" && (
        <div data-area="Review" className="flex-1 overflow-y-auto">
          <Zone id="ReviewView"><ReviewView inputs={inputs} sched={sched} log={log} update={update} record={record} onOpen={setEditing} /></Zone>
        </div>
      )}
      {/* below lg: sidebar stacks on top and the whole page scrolls */}
      <div className={cn("flex flex-1 flex-col lg:min-h-0 lg:flex-row", mode !== "plan" && "hidden")}>
        {sidebarCollapsed && (
          // folded: a thin rail (a bar on narrow screens) with the way back
          <aside className="flex shrink-0 items-center gap-2 border-b border-border/70 px-4 py-2 lg:w-11 lg:flex-col lg:border-r lg:border-b-0 lg:px-0 lg:py-3">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="flex items-center gap-2 rounded-md p-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Show sidebar"
              title="Show sidebar"
            >
              <PanelLeftOpen className="size-4" />
              <span className="lg:hidden">Show projects and schedule</span>
            </button>
            {(["buckets", "availability"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => showSideTab(t)}
                className="hidden rounded-md px-1.5 py-2 text-xs text-muted-foreground [writing-mode:vertical-rl] hover:bg-muted hover:text-foreground lg:block"
              >
                {t === "buckets" ? "Projects" : "Schedule"}
              </button>
            ))}
          </aside>
        )}
        {/* kept mounted while folded, so open details and collapsed rows survive */}
        <aside
          data-area="Sidebar"
          data-tour="sidebar"
          hidden={sidebarCollapsed}
          style={{ "--sidebar-w": `${sidebarWidth}px` } as React.CSSProperties}
          className="w-full border-b border-border/70 p-4 lg:w-(--sidebar-w) lg:shrink-0 lg:overflow-y-auto lg:border-b-0"
        >
          <Tabs value={sideTab} onValueChange={(v) => setSideTab(v as SideTab)}>
            <div className="mb-4 flex items-center gap-1">
              <TabsList className="flex-1">
                <TabsTrigger value="buckets">Projects</TabsTrigger>
                <TabsTrigger value="availability">Schedule</TabsTrigger>
              </TabsList>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Hide sidebar"
                title="Hide sidebar"
              >
                <PanelLeftClose className="size-4" />
              </button>
            </div>
            <TabsContent value="buckets">
              <Zone id="WorkPanel"><WorkPanel
                inputs={inputs}
                update={update}
                results={sched?.buckets}
                log={log}
                record={record}
                onNewTask={() => {
                  setBrowserCreate(true);
                  setBrowserOpen(true);
                }}
                selectedId={workFocus?.id ?? null}
                reveal={workFocus?.reveal ?? 0}
                onSelect={(id, keep) => {
                  if (keep) focusSelected(id);
                  else selectTask(id);
                  setWorkFocus((f) => ({ id, reveal: f?.reveal ?? 0 }));
                }}
                onOpenWeek={() => {
                  setScheduleTab("week");
                  setMode("schedule");
                }}
                sched={sched}
                onEdit={setEditing}
                onShowDay={showDay}
              /></Zone>
            </TabsContent>
            <TabsContent value="availability">
              <Zone id="AvailabilityPanel"><AvailabilityPanel
                inputs={inputs}
                update={update}
                onOpenCalendar={() => {
                  setScheduleTab("dates");
                  setMode("schedule");
                }}
                onOpenWeek={() => {
                  setScheduleTab("week");
                  setMode("schedule");
                }}
              /></Zone>
            </TabsContent>
          </Tabs>
        </aside>
        {!sidebarCollapsed && <SidebarResizer width={sidebarWidth} onChange={setSidebarWidth} />}

        <main data-area="Plan" className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:overflow-y-auto">
          {!(graphFull && view === "graph") && (
            <>
              <div data-tour="modifiers">
                <Zone id="ModifierBar"><ModifierBar inputs={inputs} update={update} /></Zone>
              </div>
              <div data-tour="issues">
                <Zone id="IssuesBanner"><IssuesBanner sched={sched} solveError={solveError} onFix={(fix) => update((d) => applyFix(d, fix))} /></Zone>
              </div>
              <section data-tour="timeline" className="rounded-lg border border-border/70 p-3">
                <Zone id="Timeline"><Timeline inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={setSelected} /></Zone>
              </section>
            </>
          )}

          {sched && (
            <div className="grid min-h-0 gap-4 xl:grid-cols-[1fr_22rem]">
              <section data-tour="results" className={`min-w-0 rounded-lg border border-border/70 p-3 ${view === "graph" ? "xl:col-span-2" : ""}`}>
                <Tabs value={view} onValueChange={(v) => setView(v as View)}>
                  <TabsList className="mb-3">
                    <TabsTrigger value="weeks">Weeks</TabsTrigger>
                    <TabsTrigger value="calendar">Calendar</TabsTrigger>
                    <TabsTrigger value="heatmap">Days</TabsTrigger>
                    <TabsTrigger value="explain">Explanation</TabsTrigger>
                    <TabsTrigger value="graph" data-tour="graph-tab">
                      Graph
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="weeks">
                    <Zone id="WeeklyBars"><WeeklyBars sched={sched} /></Zone>
                  </TabsContent>
                  <TabsContent value="calendar">
                    {view === "calendar" && <Zone id="WeekView"><WeekView inputs={inputs} sched={sched} log={log} update={update} resolve={resolve} focusDate={selected} onSelectDay={setSelected} onOpenTask={setEditing} highlight={highlight} /></Zone>}
                  </TabsContent>
                  <TabsContent value="heatmap">
                    <Zone id="Heatmap"><Heatmap sched={sched} selected={selected} onSelect={setSelected} /></Zone>
                  </TabsContent>
                  <TabsContent value="explain">
                    <Zone id="Explanation"><Explanation sched={sched} /></Zone>
                  </TabsContent>
                  <TabsContent value="graph">
                    {view === "graph" && (
                      <Zone id="GraphView"><GraphView
                        inputs={inputs}
                        sched={sched}
                        update={update}
                        selectedWork={workFocus?.id ?? null}
                        onSelectWork={revealWork}
                        expanded={graphFull}
                        onToggleExpand={() => setGraphFull((v) => !v)}
                      /></Zone>
                    )}
                  </TabsContent>
                </Tabs>
              </section>
              <section data-tour="day" className={`rounded-lg border border-border/70 p-3 ${view === "graph" ? "hidden" : ""}`}>
                {selected ? <Zone id="DayDetail"><DayDetail sched={sched} date={selected} inputs={inputs} update={update} log={log} record={record} /></Zone> : <p className="text-sm text-muted-foreground">Click a day on the timeline to see its 15-minute sessions and log what happened.</p>}
              </section>
            </div>
          )}
        </main>
      </div>

      {/* the timer while Today, which has it, isn't in sight */}
      <div className="sticky bottom-0 z-20 bg-background empty:hidden">
        <TimerStrip log={log} hidden={mode === "today"} />
      </div>
      {note && (
        <div role="status" className="fixed inset-x-2 bottom-3 z-50 mx-auto w-fit max-w-[calc(100%-1rem)] rounded-md border border-border bg-popover px-3 py-2 text-sm shadow-xl">
          {note.text}
        </div>
      )}
      {askDialog}

      <Zone id="DesktopBridge"><DesktopBridge
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        onReveal={(r) => {
          setEditing(null);
          setMode("today");
          setReveal(r);
        }}
      /></Zone>
      <Zone id="TaskBrowser"><TaskBrowser
        open={browserOpen}
        onOpenChange={setBrowserOpen}
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        record={record}
        onFind={(id) => {
          setMode("plan");
          revealWork(id);
        }}
        onEdit={setEditing}
        onShowDay={showDay}
        onOpenEvent={(eventId, date) => {
          // a repeating event (a class, a meal, a routine) opens where it's defined: Routine; a one-off one, or one
          // changed on that date (moved, cancelled, replaced), on its date, where "Edit every week →" leads to Routine
          const ev = inputs.events.find((e) => e.id === eventId);
          const changed = !!date && inputs.eventChanges.some((c) => c.eventId === eventId && (c.date === date || (c.day === date && !c.cancel)));
          if (ev && (ev.weekdays?.length || ev.follows) && !ev.date && !changed) {
            setScheduleTab("week");
            setRoutineFocus({ eventId, n: Date.now() });
          } else {
            setScheduleTab("dates");
            if (date) setScheduleFocus({ eventId, date, n: Date.now() });
          }
          setMode("schedule");
        }}
        startCreating={browserCreate}
        startQuery={browserQuery}
      /></Zone>
      {editing && (
        <Zone id="TaskEditor"><TaskEditor
          key={editing}
          workId={editing}
          inputs={inputs}
          sched={sched}
          log={log}
          update={update}
          record={record}
          onClose={() => setEditing(null)}
          onShowDay={(d) => showDay(d, editing)}
          onJump={(id) => {
            setEditing(null);
            setMode("plan");
            revealWork(id);
          }}
          more={more(editing)}
        /></Zone>
      )}
      <Zone id="Tour"><Tour open={touring} onClose={() => setTouring(false)} steps={tutorialSteps({ setSideTab: showSideTab, setView, setSelected, sched })} /></Zone>
      <KeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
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
