"use client";

import { Check, Flag, LocateFixed, Star, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Capture } from "@/core/capture";
import { addDays, todayISO } from "@/core/dates";
import { isGenerated } from "@/core/gen-name";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { isProject, projectOf } from "@/core/projects";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { matches, similarTask, taskRows, type TaskRow } from "@/core/task-rows";
import { hasChildren, removeWork } from "@/core/work";
import { parseQuery } from "@/core/task-query";
import { cn } from "@/lib/utils";
import { QuickCapture, type QuickCaptureHandle } from "./quick-capture";
import { useSearchMode } from "./search-mode";
import { TaskList } from "./task-list";
import type { Mutator, RecordLog } from "./use-planner";

type Show = "open" | "today" | "overdue" | "week" | "inbox" | "backlog" | "done" | "dropped" | "all";
const SHOWS: { key: Show; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "today", label: "Planned today" },
  { key: "overdue", label: "Overdue" },
  { key: "week", label: "Due in 7 days" },
  { key: "inbox", label: "Inbox" },
  { key: "backlog", label: "Backlog" },
  { key: "done", label: "Done" },
  { key: "dropped", label: "Dropped" },
  { key: "all", label: "All" },
];

/**
 * The task browser: find any task, act on it, or create it if it isn't
 * there (Ctrl+K, / or the search icon). Uses the shared task list; creating
 * uses Add a task, pre-filled from the search text and the most similar
 * existing task (its length, project and essential flag).
 */
export function TaskBrowser({
  open,
  onOpenChange,
  inputs,
  sched,
  log,
  update,
  record,
  onFind,
  onEdit,
  startCreating,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  onFind: (workId: string) => void;
  /** open a task's editor (click or Enter on a task) */
  onEdit?: (workId: string) => void;
  /** open straight into Add a task (e.g. from + Task in Plan) */
  startCreating?: boolean;
}) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("open");
  const [project, setProject] = useState("");
  const [mode] = useSearchMode();
  // add mode: the search box is Add a task's input (Ctrl+Enter, or automatically when nothing matches)
  const [creating, setCreating] = useState(false);
  const captureRef = useRef<QuickCaptureHandle>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCreating(!!startCreating);
      setAdded(null);
    }
  }
  const today = todayISO();
  const now = new Date();
  const v = viewLog(log);
  const projects = inputs.work.filter((w) => isProject(inputs.work, w));

  // a search that says which tasks by state ("done", "overdue", "backlog") decides that itself
  const byState = !creating && q.trim() !== "" && parseQuery(q, today, mode).status;
  const rows = taskRows(inputs, sched, log, today, { generated: true }).filter((r) => {
    if (project && r.project?.id !== project) return false;
    if (!creating && !matches(r, q, mode, today)) return false;
    const live = !r.done && r.status === "next";
    switch (byState ? "all" : show) {
      case "open":
        return live;
      case "today":
        return r.today > 0 || r.w.today === today;
      case "overdue":
        return live && r.deadline !== null && r.deadline < today;
      case "week":
        return live && r.deadline !== null && r.deadline >= today && r.deadline <= addDays(today, 7);
      case "inbox":
      case "backlog":
      case "dropped":
        return !r.done && r.status === show;
      case "done":
        return r.done;
      default:
        return true;
    }
  });

  // pre-fill a new task from the closest existing one (same project first)
  const like = q.trim() ? similarTask(inputs, q, project || null) : null;
  const likeProject = like ? projectOf(inputs.work, like.id) : undefined;
  const prefill: Partial<Capture> = {
    ...(like?.demand.kind === "fixed" && like.demand.hours > 0 && { hours: like.demand.hours }),
    ...(project ? { parentRef: inputs.work.find((w) => w.id === project)?.name } : likeProject && likeProject.id !== like?.id ? { parentRef: likeProject.name } : {}),
    ...(like?.essential && { essential: true }),
  };

  const big3 = inputs.work.filter((w) => w.today === today).length;
  const set = (id: string, fn: (w: Work) => void) => update((d) => fn(d.work.find((x) => x.id === id)!));
  const toggleBig3 = (w: Work) =>
    set(w.id, (x) => {
      if (x.today === today) delete x.today;
      else x.today = today;
    });
  const toggleDone = (w: Work) =>
    record(v.done.has(w.id) ? removeEntries(log, (e) => e.kind === "done" && e.workId === w.id) : [entry({ kind: "done", workId: w.id, date: today })]);
  const setStatus = (w: Work, s: Work["status"]) =>
    set(w.id, (x) => {
      if (s === "next") delete x.status;
      else x.status = s;
    });
  const remove = (w: Work) => {
    // a repeat (or a task an event made) isn't stored: removing it hides it, and its source can bring it back
    if (isGenerated(w.id)) {
      update((d) => {
        d.dismissed = [...new Set([...(d.dismissed ?? []), w.id])];
      });
      return;
    }
    if (!window.confirm(`Delete "${w.name}"${hasChildren(inputs.work, w.id) ? " and everything inside it" : ""}? Undo brings it back.`)) return;
    update((d) => {
      const { work, removed } = removeWork(d.work, w.id);
      d.work = work;
      d.locks = d.locks.filter((l) => !removed.has(l.workId));
    });
  };
  const find = (id: string) => {
    onOpenChange(false);
    onFind(id);
  };
  const actions = (r: TaskRow) => {
    const onBig3 = r.w.today === today;
    // made when the plan is built (a repeat, or from an event): no Big 3 or status of its own
    const gen = isGenerated(r.w.id);
    return (
      <>
        {!gen && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={onBig3 ? `Remove ${r.w.name} from today's Big 3` : `Add ${r.w.name} to today's Big 3`}
            title={onBig3 ? "In today's Big 3 (click to remove)" : big3 >= 3 ? "Today's Big 3 is full" : "Add to today's Big 3"}
            disabled={!onBig3 && big3 >= 3}
            onClick={() => toggleBig3(r.w)}
            className={onBig3 ? "text-amber-300" : ""}
          >
            <Star />
          </Button>
        )}
        <Button size="icon-xs" variant="ghost" aria-label={`Find ${r.w.name} in the plan`} title="Find in plan" onClick={() => find(r.w.id)}>
          <LocateFixed />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label={r.done ? `Reopen ${r.w.name}` : `Mark ${r.w.name} done`} title={r.done ? "Reopen" : "Mark done"} onClick={() => toggleDone(r.w)} className={r.done ? "text-emerald-300" : ""}>
          {r.done ? <Check /> : <Flag />}
        </Button>
        {!gen && (
          <select aria-label={`Status of ${r.w.name}`} value={r.w.status ?? "next"} onChange={(e) => setStatus(r.w, e.target.value as Work["status"])} className="h-6 rounded border border-border bg-transparent px-1 text-[11px]" title="Status">
            <option value="next">planned</option>
            <option value="inbox">inbox</option>
            <option value="backlog">backlog</option>
            <option value="dropped">dropped</option>
          </select>
        )}
        <Button size="icon-xs" variant="ghost" aria-label={`Delete ${r.w.name}`} title={gen ? "Remove this one (its source can bring it back)" : "Delete"} onClick={() => remove(r.w)} className="hover:text-red-300">
          <Trash2 />
        </Button>
      </>
    );
  };

  // nothing matches: offer to add it right here, from the same box
  const adding = creating || (q.trim().length > 0 && rows.length === 0);
  const createPanel = adding ? (
    <div className="flex flex-col gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/5 p-2" aria-label="Create a task">
      <span className="text-xs text-muted-foreground">
        {creating ? "Add mode: the search box is the new task." : `No tasks match “${q.trim()}”.`} Enter adds it{creating ? "" : " as a new task"} · Ctrl+Enter {creating ? "goes back to searching" : "switches to add mode"}.
      </span>
      <QuickCapture
        key={`${project}|${creating}`}
        ref={captureRef}
        bare
        text={q}
        onText={setQ}
        inputs={inputs}
        sched={sched}
        log={log}
        update={update}
        today={today}
        nowMinute={now.getHours() * 60 + now.getMinutes()}
        initialExtra={prefill}
        onAdded={(name) => {
          setAdded(name);
          setCreating(false);
          setQ("");
        }}
      />
      {like && <p className="text-[11px] text-muted-foreground">Pre-filled from “{like.name}”.</p>}
    </div>
  ) : added ? (
    <span className="text-xs text-emerald-300">Added “{added}”.</span>
  ) : null;
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setCreating((c) => !c);
      return true;
    }
    if (!adding) return false;
    if (captureRef.current?.key(e)) return true;
    if (e.key === "Enter") {
      e.preventDefault();
      captureRef.current?.submit();
      return true;
    }
    return false;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tasks</DialogTitle>
          <DialogDescription>Find a task and act on it, or create it if it isn&apos;t there. Click a task (or Enter) to edit it: when, where, how long; each row says where it ended up.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Show">
          {SHOWS.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={show === s.key}
              onClick={() => setShow(s.key)}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", show === s.key ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {s.label}
            </button>
          ))}
          <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className="ml-auto h-6 rounded-md border border-border bg-transparent px-1.5 text-xs">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <TaskList
          rows={rows}
          query={q}
          onQuery={setQ}
          onPick={(r) => (onEdit ? (onOpenChange(false), onEdit(r.w.id)) : find(r.w.id))}
          actions={actions}
          top={createPanel}
          autoFocus
          today={today}
          className="max-h-[50vh]"
          onKey={onKey}
          hideRows={creating || rows.length === 0}
          readBack={!creating}
          removed={inputs.dismissed ?? []}
          onRestore={(ids) => update((d) => void ((d.dismissed = (d.dismissed ?? []).filter((x) => !ids.includes(x))), d.dismissed.length || delete d.dismissed))}
          placeholder={creating ? "New task: Call the bank 30m due Fri #Admin" : "Search: words, #project, overdue, next week… (Ctrl+Enter to add)"}
        />
        <p className="text-[11px] text-muted-foreground">
          {creating ? "Add mode" : `${rows.length} task${rows.length === 1 ? "" : "s"}`} · Ctrl+K or / opens this anywhere · ↑↓ to move · Enter to {adding ? "add" : onEdit ? "edit (when, where, length)" : "find in plan"} · Ctrl+Enter to {creating ? "search" : "add a task"}
        </p>
      </DialogContent>
    </Dialog>
  );
}
