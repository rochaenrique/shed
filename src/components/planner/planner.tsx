"use client";

import dynamic from "next/dynamic";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AvailabilityPanel } from "./availability-panel";
import { WorkDetails, WorkPanel } from "./work-panel";
import { TaskEditor } from "./task-editor";
import { hasChildren } from "@/core/work";
import { Header } from "./header";
import { ModifierBar } from "./modifier-bar";
import { DayDetail, Explanation, Heatmap, IssuesBanner, WeeklyBars } from "./results";
import { SidebarResizer, useSidebarCollapsed, useSidebarWidth } from "./sidebar-resizer";
import { Timeline, type Brush } from "./timeline";
import { Tour } from "./tour";
import { tutorialSteps } from "./tutorial-steps";
import { usePlanner } from "./use-planner";
import { WeekView } from "./week-view";
import { TodayView } from "./today-view";
import { TaskBrowser } from "./task-browser";
import { DesktopBridge, type Reveal } from "./desktop-bridge";
import { MENU_EVENT } from "@/lib/desktop-events";
import { ReviewView } from "./review-view";
import { ScheduleView } from "./schedule-view";
import { cn } from "@/lib/utils";
import { applyFix } from "@/core/overcommit";
import * as H from "@/core/history";
import { SyncBar } from "./sync-bar";
import { SyncButton, SyncDialog } from "./sync-dialog";
import { useSync } from "./use-sync";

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
  const { tree, log, fullLog, inputs, sched, solving, solveError, update, act, record, replacePlan, resolve, storage, current, applyIncoming } = usePlanner();
  // sync between devices (use-sync.ts): the header shows it, the dialog sets it up
  const sync = useSync({ tree, fullLog, current, applyIncoming, replacePlan });
  const [syncOpen, setSyncOpen] = useState(false);
  const [firstRunSeen, setFirstRunSeen] = useState(false);
  // Plan (the workbench) or Today (the daily loop); phones start on Today
  const [mode, setModeState] = useState<Mode>(() =>
    typeof window === "undefined" ? "plan" : ((localStorage.getItem(MODE_KEY) as Mode | null) ?? (window.innerWidth < 768 ? "today" : "plan")),
  );
  // the task browser (Ctrl+K, /, or the search icon in the top bar)
  const [browserOpen, setBrowserOpenState] = useState(false);
  const [browserCreate, setBrowserCreate] = useState(false);
  const setBrowserOpen = (o: boolean | ((p: boolean) => boolean)) => {
    setBrowserOpenState(o);
    if (o === false) setBrowserCreate(false);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setBrowserOpen((o) => !o);
      } else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setBrowserOpen(true);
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
  const [sideTab, setSideTab] = useState<SideTab>("buckets");
  // work selected in the outline or the graph; `reveal` changes when the outline should scroll to it and open its details
  const [workFocus, setWorkFocus] = useState<{ id: string; reveal: number } | null>(null);
  const [graphFull, setGraphFull] = useState(false);
  const revealWork = (id: string) => {
    showSideTab("buckets");
    setWorkFocus((f) => ({ id, reveal: (f?.reveal ?? 0) + 1 }));
  };
  const [touring, setTouring] = useState(false);
  // a block Peek today asked to see (desktop app)
  const [reveal, setReveal] = useState<Reveal | null>(null);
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

  // the desktop app's menus (desktop-bridge.tsx); Import / Export are the header's
  const onMenu = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    onMenu.current = (id) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (id === "undo" || id === "redo") {
        // in a field it's the text's undo, as the keys are
        if (typing) document.execCommand(id);
        else act(id === "undo" ? H.undo : H.redo);
      } else if (id.startsWith("view-")) setMode(id.slice(5) as Mode);
      else if (id === "search") setBrowserOpen(true);
      else if (id === "add") {
        setBrowserCreate(true);
        setBrowserOpen(true);
      } else if (id === "tutorial") {
        setMode("plan");
        beginTour();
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
      <Header
        tree={tree}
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
      />
      <SyncDialog open={syncOpen} onOpenChange={setSyncOpen} sync={sync} planName={inputs.name} />
      <SyncBar tree={tree} act={act} />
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
      {mode === "today" && (
        <div className="flex-1 overflow-y-auto">
          <TodayView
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
          />
        </div>
      )}
      {mode === "schedule" && (
        <div className="flex-1 overflow-y-auto">
          <ScheduleView inputs={inputs} update={update} onUndo={() => act(H.undo)} tab={scheduleTab} onTab={setScheduleTab} focus={scheduleFocus} />
        </div>
      )}
      {mode === "review" && (
        <div className="flex-1 overflow-y-auto">
          <ReviewView inputs={inputs} sched={sched} log={log} update={update} record={record} onOpen={setEditing} />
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
              <WorkPanel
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
                onSelect={(id) => setWorkFocus((f) => ({ id, reveal: f?.reveal ?? 0 }))}
                onOpenWeek={() => {
                  setScheduleTab("week");
                  setMode("schedule");
                }}
                sched={sched}
                onEdit={setEditing}
                onShowDay={showDay}
              />
            </TabsContent>
            <TabsContent value="availability">
              <AvailabilityPanel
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
              />
            </TabsContent>
          </Tabs>
        </aside>
        {!sidebarCollapsed && <SidebarResizer width={sidebarWidth} onChange={setSidebarWidth} />}

        <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:overflow-y-auto">
          {!(graphFull && view === "graph") && (
            <>
              <div data-tour="modifiers">
                <ModifierBar inputs={inputs} update={update} />
              </div>
              <div data-tour="issues">
                <IssuesBanner sched={sched} solveError={solveError} onFix={(fix) => update((d) => applyFix(d, fix))} />
              </div>
              <section data-tour="timeline" className="rounded-lg border border-border/70 p-3">
                <Timeline inputs={inputs} sched={sched} update={update} brush={brush} setBrush={setBrush} selected={selected} onSelect={setSelected} />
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
                    <WeeklyBars sched={sched} />
                  </TabsContent>
                  <TabsContent value="calendar">
                    {view === "calendar" && <WeekView inputs={inputs} sched={sched} log={log} update={update} resolve={resolve} focusDate={selected} onSelectDay={setSelected} onOpenTask={setEditing} highlight={highlight} />}
                  </TabsContent>
                  <TabsContent value="heatmap">
                    <Heatmap sched={sched} selected={selected} onSelect={setSelected} />
                  </TabsContent>
                  <TabsContent value="explain">
                    <Explanation sched={sched} />
                  </TabsContent>
                  <TabsContent value="graph">
                    {view === "graph" && (
                      <GraphView
                        inputs={inputs}
                        sched={sched}
                        update={update}
                        selectedWork={workFocus?.id ?? null}
                        onSelectWork={revealWork}
                        expanded={graphFull}
                        onToggleExpand={() => setGraphFull((v) => !v)}
                      />
                    )}
                  </TabsContent>
                </Tabs>
              </section>
              <section data-tour="day" className={`rounded-lg border border-border/70 p-3 ${view === "graph" ? "hidden" : ""}`}>
                {selected ? <DayDetail sched={sched} date={selected} inputs={inputs} update={update} log={log} record={record} /> : <p className="text-sm text-muted-foreground">Click a day on the timeline to see its 15-minute sessions and log what happened.</p>}
              </section>
            </div>
          )}
        </main>
      </div>

      <DesktopBridge
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        onReveal={(r) => {
          setEditing(null);
          setMode("today");
          setReveal(r);
        }}
      />
      <TaskBrowser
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
        startCreating={browserCreate}
      />
      {editing && (
        <TaskEditor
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
        />
      )}
      <Tour open={touring} onClose={() => setTouring(false)} steps={tutorialSteps({ setSideTab: showSideTab, setView, setSelected, sched })} />
    </div>
  );
}
