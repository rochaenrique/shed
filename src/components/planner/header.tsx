"use client";

import { CalendarArrowUp, Download, FileText, Search, Table2, GitBranch, GraduationCap, Loader2, Redo2, Undo2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayISO } from "@/core/dates";
import { EXAMPLES, emptyPlan } from "@/core/examples";
import * as H from "@/core/history";
import type { LogEntry } from "@/core/log";
import { mergePlanFiles } from "@/core/handoff";
import { exportPlanJSON, importPlanJSON } from "@/lib/db";
import { cn } from "@/lib/utils";
import { MENU_EVENT, OPEN_EVENT } from "@/lib/desktop-events";
import { inDesktopApp } from "@/lib/plan-store";
import { InfoTip } from "./fields";
import { InstallButton } from "./install-prompt";
import { PlanTextDialog } from "./plan-text-dialog";
import { CalendarExportDialog } from "./calendar-export-dialog";
import { NotionImportDialog } from "./notion-import-dialog";
import type { Schedule } from "@/core/schedule";
import { TutorialPrompt } from "./tour";
import type { Mutator } from "./use-planner";
import { Zone } from "./prof-zone";
import { useDraftText } from "./use-draft-text";
import { BranchesPanel } from "./branches-panel";
import { OPEN_BRANCHES_EVENT } from "./sync-bar";

export function Header({
  tree,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  update,
  act,
  log,
  fullLog,
  replacePlan,
  mode,
  onMode,
  sched,
  onOpenBrowser,
  solving,
  solveMs,
  showTutorialPrompt,
  onBeginTutorial,
  onDismissTutorialPrompt,
  syncButton,
}: {
  tree: H.VersionTree;
  /** one undo for everything (core/undo.ts): whether there is a step each way, and taking it */
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  update: (m: Mutator, key?: string) => void;
  act: (fn: (t: H.VersionTree) => H.VersionTree) => void;
  /** this branch's view of the log (its accepted plan) */
  log: LogEntry[];
  /** every entry, every branch's accepts: what's exported and merged */
  fullLog: LogEntry[];
  replacePlan: (t: H.VersionTree, log?: LogEntry[]) => void;
  mode: "plan" | "today" | "schedule" | "review";
  onMode: (m: "plan" | "today" | "schedule" | "review") => void;
  sched: Schedule | null;
  onOpenBrowser: () => void;
  solving: boolean;
  solveMs: number | undefined;
  showTutorialPrompt: boolean;
  onBeginTutorial: () => void;
  /** sync's status (sync-dialog.tsx), shown in every mode */
  syncButton?: React.ReactNode;
  onDismissTutorialPrompt: () => void;
}) {
  const inputs = H.headNode(tree).inputs;
  const fileRef = useRef<HTMLInputElement>(null);
  // the name reaches the plan after a pause in typing (use-draft-text.ts)
  const planName = useDraftText(inputs.name, (v) => update((d) => void (d.name = v), "plan-name"));
  const [textOpen, setTextOpen] = useState(false);
  const [icsOpen, setIcsOpen] = useState(false);
  const [notionOpen, setNotionOpen] = useState(false);
  const nodeCount = Object.keys(tree.nodes).length;
  const [branchesOpen, setBranchesOpen] = useState(false);
  const branch = tree.currentBranch;
  const offMain = branch !== H.MAIN;

  // a plan file's text (picked with Import, opened in the desktop app, or from its File menu)
  const importText = (text: string) => {
    try {
      const file = importPlanJSON(text);
      // the same plan from another device merges (phone ↔ laptop handoff); a different plan replaces this one
      if (file.tree.planId === tree.planId) {
        const r = mergePlanFiles({ tree, log: fullLog }, file);
        replacePlan(r.file.tree, r.file.log);
        window.alert(r.message);
      } else if (window.confirm("This file is a different plan. Replace the current plan with it? (Export this one first to keep it.)")) replacePlan(file.tree, file.log);
    } catch (err) {
      window.alert((err as Error).message);
    }
  };
  const exportFile = () => download(exportName(inputs.name, tree, inDesktopApp() ? ".shed" : ".shed.json"), exportPlanJSON({ tree, log: fullLog }));
  // the desktop app's File menu and opened files (desktop-bridge.tsx)
  const latest = useRef({ importText, exportFile });
  useEffect(() => {
    latest.current = { importText, exportFile };
  });
  useEffect(() => {
    const onMenu = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id === "import") fileRef.current?.click();
      if (id === "export") latest.current.exportFile();
      // the command palette (commands.ts)
      if (id === "branches") setBranchesOpen(true);
      if (id === "plan-text") setTextOpen(true);
      if (id === "ics") setIcsOpen(true);
      if (id === "notion") setNotionOpen(true);
    };
    const onOpen = (e: Event) => latest.current.importText((e as CustomEvent<string>).detail);
    const onBranches = () => setBranchesOpen(true);
    window.addEventListener(MENU_EVENT, onMenu);
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener(OPEN_BRANCHES_EVENT, onBranches);
    return () => {
      window.removeEventListener(OPEN_BRANCHES_EVENT, onBranches);
      window.removeEventListener(MENU_EVENT, onMenu);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  return (
    <header data-area="Header" className="flex flex-wrap items-center gap-3 border-b border-border/70 px-4 py-2.5">
      <span className="text-sm font-semibold tracking-tight">shed</span>
      <div className="flex rounded-md bg-muted p-0.5 text-xs" role="tablist" aria-label="Mode">
        {(["today", "plan", "schedule", "review"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => onMode(m)}
            className={`rounded px-2.5 py-1 ${mode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {m === "today" ? "Today" : m === "plan" ? "Plan" : m === "schedule" ? "Schedule" : "Review"}
          </button>
        ))}
      </div>
      <Button size="icon-sm" variant="ghost" aria-label="Search tasks" title="Search tasks (Ctrl+K or /)" onClick={onOpenBrowser}>
        <Search />
      </Button>
      <Input className={`h-7 w-full max-w-sm min-w-40 px-2 text-sm sm:w-80 ${mode !== "plan" ? "hidden sm:block" : ""}`} value={planName.value} onChange={planName.onChange} onBlur={planName.onBlur} aria-label="Plan name" />

      {(mode === "plan" || offMain) && (
        <button
          type="button"
          onClick={() => setBranchesOpen((o) => !o)}
          aria-expanded={branchesOpen}
          title={branch ? (offMain ? `You're on the branch "${branch}", not main. Click to manage branches.` : "Branches: other versions of the plan to try things in") : "You're on no branch. Click to put this on one."}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs",
            !branch ? "border-amber-400/60 bg-amber-400/10 text-amber-200" : offMain ? "border-amber-400/40 text-amber-200" : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          <GitBranch className="size-3.5" />
          <span className="max-w-40 truncate">{branch ?? "no branch"}</span>
        </button>
      )}
      {branchesOpen && <BranchesPanel tree={tree} act={act} onClose={() => setBranchesOpen(false)} sched={sched} fullLog={fullLog} update={update} />}

      <div data-tour="history" className={mode !== "plan" ? "hidden" : "flex items-center gap-3"}>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Button size="icon-sm" variant="ghost" disabled={!canUndo} onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
            <Undo2 />
          </Button>
          <Button size="icon-sm" variant="ghost" disabled={!canRedo} onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
            <Redo2 />
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums" title="Versions in the history tree">
            {nodeCount} versions
          </span>
        </div>

      </div>

      <div data-tour="replan" className={mode !== "plan" ? "hidden" : "flex items-center gap-1 text-xs text-muted-foreground"}>
        {inputs.planAhead ? "Planning past days too" : todayISO() > inputs.horizon.start ? "Planning from today" : null}
        {(inputs.planAhead || todayISO() > inputs.horizon.start) && (
          <InfoTip label="How the past is planned">
            {inputs.planAhead
              ? "Past days are planned like any other (what-if). Turn it off in Schedule → Horizon to plan from today, with past days set by what you logged."
              : "Days before today are what you logged; every change plans from today on, so nothing new lands in the past. Missed work shows in Today's Catch up to tick or skip. To plan past days too, see Schedule → Horizon."}
          </InfoTip>
        )}
      </div>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
        <span className="mr-2 hidden items-center gap-1 text-xs text-muted-foreground tabular-nums sm:flex">
          {solving ? <Loader2 className="size-3 animate-spin" /> : null}
          {solving ? "solving…" : solveMs !== undefined ? `solved in ${Math.round(solveMs)} ms` : ""}
        </span>
        <Zone id="Header/syncButton">{syncButton}</Zone>
        <Zone id="Header/InstallButton"><InstallButton /></Zone>
        <div data-tour="file" className="flex flex-wrap items-center justify-end gap-1">
          {/* picking an example replaces the plan as a new version, so undo brings yours back */}
          <select
            hidden={mode !== "plan"}
            aria-label="Load an example"
            title="Load an example plan (undo brings yours back)"
            value=""
            onChange={(e) => {
              const ex = EXAMPLES.find((x) => x.id === e.target.value);
              if (ex) update(() => ex.make(inputs.horizon.start));
            }}
            className="h-6 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <option value="" disabled hidden>
              Examples
            </option>
            {EXAMPLES.map((x) => (
              <option key={x.id} value={x.id} className="bg-popover">
                {x.label}
              </option>
            ))}
          </select>
          <Button size="xs" variant="ghost" className={mode !== "plan" ? "hidden" : ""} onClick={() => update(() => emptyPlan(inputs.horizon.start))}>
            Clear
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Export"
            title={`Export plan, history and log (JSON) as version ${versionNumber(tree)}. Import it on another device to merge.`}
            onClick={exportFile}
          >
            <Download />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Import" title="Import a plan (JSON). The same plan from another device merges." onClick={() => fileRef.current?.click()}>
            <Upload />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Plan as text" title="Copy or paste the whole plan as text" onClick={() => setTextOpen(true)}>
            <FileText />
          </Button>
          <Zone id="Header/PlanTextDialog"><PlanTextDialog open={textOpen} onOpenChange={setTextOpen} inputs={inputs} onLoad={(p) => update(() => p)} /></Zone>
          <Button size="icon-sm" variant="ghost" aria-label="Send to calendar" title="Send to your calendar (.ics)" onClick={() => setIcsOpen(true)}>
            <CalendarArrowUp />
          </Button>
          <Zone id="Header/CalendarExportDialog"><CalendarExportDialog open={icsOpen} onOpenChange={setIcsOpen} inputs={inputs} sched={sched} log={log} /></Zone>
          <Button size="icon-sm" variant="ghost" aria-label="Import from Notion" title="Import tasks from a Notion CSV export" onClick={() => setNotionOpen(true)}>
            <Table2 />
          </Button>
          <Zone id="Header/NotionImportDialog"><NotionImportDialog open={notionOpen} onOpenChange={setNotionOpen} onImport={(m) => update(m)} /></Zone>
        </div>
        <div className={mode !== "plan" ? "hidden" : "relative ml-1"}>
          <Button size="sm" variant={showTutorialPrompt ? "default" : "outline"} onClick={onBeginTutorial} title="Guided tour of the app">
            <GraduationCap /> Tutorial
          </Button>
          {showTutorialPrompt && <TutorialPrompt onBegin={onBeginTutorial} onDismiss={onDismissTutorialPrompt} />}
        </div>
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
      </div>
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

/**
 * The current version's number: its place among all versions in the order
 * they were made (1 = the first). Fixed for each version, so undoing to an
 * older one gives its old number, and newer edits always get higher ones.
 */
export function versionNumber(tree: H.VersionTree): number {
  const head = tree.nodes[tree.head];
  return Object.values(tree.nodes).filter((n) => n.createdAt < head.createdAt || (n.createdAt === head.createdAt && n.id <= head.id)).length;
}

/** "My plan v23.shed.json" (with the branch when it isn't main), so saved files say which is newer. The desktop app saves ".shed" (it opens those). */
export function exportName(name: string, tree: H.VersionTree, ext = ".shed.json"): string {
  const n = versionNumber(tree);
  const branch = tree.currentBranch;
  const safe = (name || "plan").replace(/[\\/:*?"<>|]+/g, "-").trim() || "plan";
  return `${safe}${branch && branch !== "main" ? ` (${branch})` : ""} v${n}${ext}`;
}
