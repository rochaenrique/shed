"use client";

import { GitBranch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLayoutFact } from "./use-layouts";
import type { VersionTree } from "@/core/history";
import { todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { cn } from "@/lib/utils";
import { MENU_EVENT, OPEN_EVENT } from "@/lib/desktop-events";
import { inDesktopApp } from "@/lib/plan-store";
import { InstallButton } from "./install-prompt";
import { CalendarExportDialog } from "./calendar-export-dialog";
import { CalendarImportDialog } from "./calendar-import-dialog";
import { NotionImportDialog } from "./notion-import-dialog";
import type { Schedule } from "@/core/schedule";
import { TutorialPrompt } from "./tour";
import { runCommand } from "@/logic/commands";
import type { Mutator } from "@/logic/session";
import { isMain } from "@/logic/branches";
import { clearedPlan, exampleInPlace, exportName, openPlanText, planAsRead, wholePlanText } from "@/logic/plan-files";
import { Zone } from "./prof-zone";
import { LayoutTabs } from "./layout-tabs";
import { MenuBar } from "./menu-bar";
import { WindowControls } from "./window-controls";
import { useDraftText } from "./use-draft-text";
import { OPEN_BRANCHES_EVENT } from "./sync-bar";

export function Header({
  tree,
  canUndo,
  canRedo,
  update,
  log,
  fullLog,
  replacePlan,
  sched,
  onOpenBranches,
  showTutorialPrompt,
  onBeginTutorial,
  onDismissTutorialPrompt,
  syncButton,
}: {
  tree: VersionTree;
  /** one undo for everything (core/undo.ts): whether there is a step each way */
  canUndo: boolean;
  canRedo: boolean;
  update: (m: Mutator, key?: string) => void;
  /** this branch's view of the log (its accepted plan) */
  log: LogEntry[];
  /** every entry, every branch's accepts: what's exported and merged */
  fullLog: LogEntry[];
  replacePlan: (t: VersionTree, log?: LogEntry[]) => void;
  sched: Schedule | null;
  /** shows the Branches tab (the "branches" view) */
  onOpenBranches: () => void;
  showTutorialPrompt: boolean;
  onBeginTutorial: () => void;
  /** sync's status (sync-dialog.tsx), shown in every layout */
  syncButton?: React.ReactNode;
  onDismissTutorialPrompt: () => void;
}) {
  // as read: a rolling end computed from today (core/horizon.ts)
  const inputs = planAsRead(tree.nodes[tree.head].inputs, todayISO());
  // the first-run prompt is for the Plan layout (read here: a layout switch needn't render the planner, dock.tsx)
  const onPlanLayout = useLayoutFact((id) => id === "plan");
  const fileRef = useRef<HTMLInputElement>(null);
  // the name reaches the plan after a pause in typing (use-draft-text.ts)
  const planName = useDraftText(inputs.name, (v) => update((d) => void (d.name = v), "plan-name"));
  const [icsOpen, setIcsOpen] = useState(false);
  const [icsIn, setIcsIn] = useState(false);
  const [dropped, setDropped] = useState<File | null>(null);
  const [notionOpen, setNotionOpen] = useState(false);
  const branch = tree.currentBranch;
  const offMain = !isMain(branch);

  // a plan file's text (picked with Import, opened in the desktop app, or from its File menu)
  const importText = (text: string) => openPlanText(text, { tree, log: fullLog }, replacePlan);
  const exportFile = () => download(exportName(inputs.name, tree, inDesktopApp() ? ".shed" : ".shed.json"), wholePlanText({ tree, log: fullLog }));
  // the desktop app's File menu and opened files (desktop-bridge.tsx)
  // File → Example and Clear (their undo brings the plan back)
  const loadExample = (id: string) => {
    const edit = exampleInPlace(id, inputs.horizon.start);
    if (edit) update(edit);
  };
  const clearPlan = () => update(clearedPlan(inputs.horizon.start));
  const latest = useRef({ importText, exportFile, onOpenBranches, loadExample, clearPlan });
  useEffect(() => {
    latest.current = { importText, exportFile, onOpenBranches, loadExample, clearPlan };
  });
  useEffect(() => {
    const onMenu = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id === "import") fileRef.current?.click();
      if (id === "export") latest.current.exportFile();
      // the command palette (commands.ts)
      if (id === "branches") latest.current.onOpenBranches();
      if (id === "ics") setIcsOpen(true);
      if (id === "ics-in") {
        setDropped(null);
        setIcsIn(true);
      }
      if (id === "notion") setNotionOpen(true);
      if (id === "plan-clear") latest.current.clearPlan();
      if (id.startsWith("example-")) latest.current.loadExample(id.slice(8));
    };
    const onOpen = (e: Event) => latest.current.importText((e as CustomEvent<string>).detail);
    const onBranches = () => latest.current.onOpenBranches();
    window.addEventListener(MENU_EVENT, onMenu);
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener(OPEN_BRANCHES_EVENT, onBranches);
    return () => {
      window.removeEventListener(OPEN_BRANCHES_EVENT, onBranches);
      window.removeEventListener(MENU_EVENT, onMenu);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  // a calendar's file dropped anywhere on the app (a browser would open it in the app's place, as any file dropped)
  useEffect(() => {
    const files = (e: DragEvent) => !e.defaultPrevented && !!e.dataTransfer?.types.includes("Files");
    const onOver = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    };
    const onDrop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      const f = [...e.dataTransfer!.files].find((x) => /\.(ics|ical)$/i.test(x.name) || x.type === "text/calendar");
      if (!f) return;
      setDropped(f);
      setIcsIn(true);
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    // the window's title bar too, in the desktop app (no system one, 13 Dec 2026, as raddbg and Delta): its empty
    // parts move the window, a double-click maximizes it
    <header data-area="Top bar" data-area-special data-tauri-drag-region className="flex h-6 shrink-0 items-center gap-1 border-b border-border/70 pl-2 select-none">
      <span data-tauri-drag-region className="pr-1 text-xs font-semibold tracking-tight">
        shed
      </span>
      <MenuBar canUndo={canUndo} canRedo={canRedo} />
      <span data-tauri-drag-region className="mx-1 h-4 w-px shrink-0 bg-border/70" />
      <LayoutTabs />
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center justify-center gap-1 px-2">
        <input
          className="h-5 w-56 min-w-16 shrink rounded-sm border border-transparent bg-transparent px-2 text-center text-xs text-foreground outline-none hover:border-border/70 focus:border-sky-500/60"
          value={planName.value}
          onChange={planName.onChange}
          onBlur={planName.onBlur}
          aria-label="Plan name"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={onOpenBranches}
          title={branch ? (offMain ? `You're on the branch "${branch}", not main. Click to manage branches.` : "Branches: other versions of the plan to try things in") : "You're on no branch. Click to put this on one."}
          className={cn(
            "flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-[11px]",
            !branch ? "bg-amber-400/10 text-amber-200" : offMain ? "text-amber-200 hover:bg-muted" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <GitBranch className="size-3" />
          <span className="max-w-32 truncate">{branch ?? "no branch"}</span>
        </button>
      </div>
      <Zone id="Header/syncButton">{syncButton}</Zone>
      <Zone id="Header/InstallButton"><InstallButton /></Zone>
      {/* the first visit's offer of the tour (Help → Tour later) */}
      <div className="relative self-stretch">{showTutorialPrompt && onPlanLayout && <TutorialPrompt onBegin={onBeginTutorial} onHours={() => (onDismissTutorialPrompt(), runCommand("plan-hours-only"))} onDismiss={onDismissTutorialPrompt} />}</div>
      <WindowControls />
      <Zone id="Header/CalendarExportDialog"><CalendarExportDialog open={icsOpen} onOpenChange={setIcsOpen} inputs={inputs} sched={sched} log={log} /></Zone>
      <Zone id="Header/CalendarImportDialog"><CalendarImportDialog open={icsIn} onOpenChange={setIcsIn} file={dropped} inputs={inputs} onImport={(m) => update(m)} /></Zone>
      <Zone id="Header/NotionImportDialog"><NotionImportDialog open={notionOpen} onOpenChange={setNotionOpen} onImport={(m) => update(m)} /></Zone>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json,.shed"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) importText(await f.text());
        }}
      />
    </header>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
