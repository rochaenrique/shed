"use client";

import { Check, Flag, LocateFixed, Search, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addDays, formatShort, todayISO } from "@/core/dates";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { deadlineOf } from "@/core/markers";
import { projectOf } from "@/core/projects";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { hasChildren, inherited, removeWork } from "@/core/work";
import { cn } from "@/lib/utils";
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
 * The task browser: every task in one searchable, filterable list (Ctrl+K or
 * the search icon). From a row: Big 3 today, find it in the plan, mark it
 * done or reopen it, change its status, or delete it.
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
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  record: RecordLog;
  onFind: (workId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("open");
  const [project, setProject] = useState("");
  const [active, setActive] = useState(0);
  const today = todayISO();
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const di = sched?.days.findIndex((d) => d.date === today) ?? -1;
  const isDone = (w: Work) => {
    for (let x: Work | undefined = w; x; x = x.parent ? inputs.work.find((y) => y.id === x!.parent) : undefined) if (v.done.has(x.id)) return true;
    return false;
  };
  const projects = inputs.work.filter((w) => !w.parent && hasChildren(inputs.work, w.id));

  const rows = inputs.work
    .filter((w) => !hasChildren(inputs.work, w.id) || (w.demand.kind === "fixed" && w.demand.hours > 0))
    .map((w) => {
      const bi = sched?.buckets.findIndex((b) => b.id === w.id) ?? -1;
      const b = bi >= 0 ? sched!.buckets[bi] : null;
      const p = projectOf(inputs.work, w.id);
      const status = inherited(inputs.work, w.id).status ?? "next";
      const deadline = deadlineOf(inputs, w) ?? inherited(inputs.work, w.id).deadline ?? null;
      return {
        w,
        project: p && p.id !== w.id ? p : null,
        status,
        done: isDone(w),
        deadline,
        left: b && b.mode === "fixed" ? Math.max(0, b.demand - (logged.get(w.id) ?? 0)) : null,
        today: b && di >= 0 ? sched!.alloc[bi][di] : 0,
        shortfall: b?.shortfall ?? 0,
      };
    })
    .filter((r) => {
      if (project && r.project?.id !== project && r.w.id !== project) return false;
      const k = q.trim().toLowerCase();
      if (k && !`${r.w.name} ${r.project?.name ?? ""} ${r.w.notes ?? ""}`.toLowerCase().includes(k)) return false;
      const open = !r.done && r.status === "next";
      switch (show) {
        case "open":
          return open;
        case "today":
          return r.today > 0 || r.w.today === today;
        case "overdue":
          return open && r.deadline !== null && r.deadline < today;
        case "week":
          return open && r.deadline !== null && r.deadline >= today && r.deadline <= addDays(today, 7);
        case "inbox":
        case "backlog":
        case "dropped":
          return !r.done && r.status === show;
        case "done":
          return r.done;
        default:
          return true;
      }
    })
    .sort((a, b) => (a.project?.name ?? "").localeCompare(b.project?.name ?? "") || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.w.name.localeCompare(b.w.name));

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tasks</DialogTitle>
          <DialogDescription>Search and filter every task. Enter finds the highlighted one in the plan.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(rows.length - 1, a + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                } else if (e.key === "Enter" && rows[active]) find(rows[active].w.id);
              }}
              placeholder="Search tasks, projects, notes"
              aria-label="Search tasks"
              className="h-9 pl-8"
            />
          </div>
          <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className="h-9 rounded-md border border-border bg-transparent px-2 text-sm">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Show">
          {SHOWS.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={show === s.key}
              onClick={() => {
                setShow(s.key);
                setActive(0);
              }}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", show === s.key ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {s.label}
            </button>
          ))}
        </div>
        <ul className="-mx-1 flex max-h-[55vh] flex-col gap-1 overflow-y-auto px-1" aria-label="Task list">
          {rows.map((r, i) => {
            const onBig3 = r.w.today === today;
            return (
              <li
                key={r.w.id}
                onMouseEnter={() => setActive(i)}
                className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm", i === active ? "border-foreground/40 bg-muted/40" : "border-border/60")}
              >
                <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: r.w.color }} />
                <button type="button" onClick={() => find(r.w.id)} className={cn("min-w-0 flex-1 text-left break-words hover:underline", r.done && "text-muted-foreground line-through")} title="Find in plan">
                  {r.project && <span className="mr-1.5 rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground">{r.project.name}</span>}
                  {r.w.name}
                </button>
                <span className="flex flex-wrap justify-end gap-x-2 text-[11px] text-muted-foreground tabular-nums">
                  {r.status !== "next" && !r.done && <span className="text-amber-200/80">{r.status}</span>}
                  {r.left !== null && !r.done && <span>{r.left > 0 ? `${fmtH(r.left)} left` : "estimate used"}</span>}
                  {r.deadline && <span className={cn(!r.done && r.deadline < today && "text-red-300")}>due {formatShort(r.deadline)}</span>}
                  {r.today > 0 && <span className="text-emerald-300/80">{fmtH(r.today)} today</span>}
                  {r.shortfall >= 0.25 && <span className="text-red-300">{fmtH(r.shortfall)} short</span>}
                </span>
                <span className="flex basis-full justify-end gap-0.5 sm:basis-auto">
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
                  <Button size="icon-xs" variant="ghost" aria-label={`Find ${r.w.name} in the plan`} title="Find in plan" onClick={() => find(r.w.id)}>
                    <LocateFixed />
                  </Button>
                  <Button size="icon-xs" variant="ghost" aria-label={r.done ? `Reopen ${r.w.name}` : `Mark ${r.w.name} done`} title={r.done ? "Reopen" : "Mark done"} onClick={() => toggleDone(r.w)} className={r.done ? "text-emerald-300" : ""}>
                    {r.done ? <Check /> : <Flag />}
                  </Button>
                  <select
                    aria-label={`Status of ${r.w.name}`}
                    value={r.w.status ?? "next"}
                    onChange={(e) => setStatus(r.w, e.target.value as Work["status"])}
                    className="h-6 rounded border border-border bg-transparent px-1 text-[11px]"
                    title="Status"
                  >
                    <option value="next">planned</option>
                    <option value="inbox">inbox</option>
                    <option value="backlog">backlog</option>
                    <option value="dropped">dropped</option>
                  </select>
                  <Button size="icon-xs" variant="ghost" aria-label={`Delete ${r.w.name}`} title="Delete" onClick={() => remove(r.w)} className="hover:text-red-300">
                    <Trash2 />
                  </Button>
                </span>
              </li>
            );
          })}
          {rows.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">No tasks{q ? ` match "${q}"` : " here"}.</li>}
        </ul>
        <p className="text-[11px] text-muted-foreground">
          {rows.length} task{rows.length === 1 ? "" : "s"} · Ctrl+K or / opens this anywhere · ↑↓ to move · Enter to find in plan
        </p>
      </DialogContent>
    </Dialog>
  );
}
