"use client";

import { Check, CircleHelp, Flag, LocateFixed, Search, Star, Trash2 } from "lucide-react";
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
import { hasChildren, placeWorkSet, removeWork } from "@/core/work";
import { Input } from "@/components/ui/input";
import { parseQuery } from "@/core/task-query";
import { readPrefix } from "@/core/palette";
import type { ISODate } from "@/core/dates";
import { actionRows, eventActionRows, paletteRows, type PaletteCtx } from "./palette-rows";
import { cn } from "@/lib/utils";
import { QuickCapture, type QuickCaptureHandle } from "./quick-capture";
import { useSearchMode } from "./search-mode";
import { TaskList, type Visible } from "./task-list";
import type { Mutator, RecordLog } from "./use-planner";
import { actionOf, isKey, useKeymap } from "./keymap";
import { runCommand } from "./commands";
import { selectedTasks, selectTask } from "./selection";
import { WorkTree, type WorkTreeHandle } from "./work-tree";

type Show = "open" | "today" | "overdue" | "week" | "inbox" | "backlog" | "done" | "dropped" | "all";
const TREE_KEY = "shed.palette.tree";
/** The same key press, given as the browser's event or React's wrapper of it. */
const sameKey = (a: unknown, b: Event | null) => !!b && (a === b || (a as { nativeEvent?: Event } | null)?.nativeEvent === b);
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
 *
 * It is also the command palette (palette-rows.tsx): commands, projects and
 * events show with the tasks; `>` lists only commands (and takes schedule
 * lines), `/` only tasks, projects and events; Tab on a task or project
 * lists its actions (Shift+Tab, Backspace or Esc to go back).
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
  onShowDay,
  onOpenEvent,
  startCreating,
  startQuery,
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
  /** what the search starts with (">" for commands, Ctrl+Shift+P); empty otherwise */
  startQuery?: string;
  /** open a day in the calendar (and highlight a task there) */
  onShowDay?: (date: ISODate, workId?: string) => void;
  /** open an event in Schedule → Dates, on that day */
  onOpenEvent?: (eventId: string, date: ISODate | null) => void;
}) {
  const km = useKeymap(); // the hints below show the keys as they are now
  // tree mode: every task as Plan → Projects shows it; the search points instead of filtering
  const [treeMode, setTreeModeState] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem(TREE_KEY) === "1");
  const setTreeMode = (on: boolean) => {
    setTreeModeState(on);
    localStorage.setItem(TREE_KEY, on ? "1" : "0");
  };
  const treeRef = useRef<WorkTreeHandle>(null);
  const [found, setFound] = useState<[number, number]>([-1, 0]);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("open");
  const [project, setProject] = useState("");
  const [mode] = useSearchMode();
  // add mode: the search box is Add a task's input (Ctrl+Enter, or automatically when nothing matches)
  const [creating, setCreating] = useState(false);
  const captureRef = useRef<QuickCaptureHandle>(null);
  /** what the last quick add said: "Added “X”." or "Applied: …." */
  const [added, setAdded] = useState<string | null>(null);
  // a line of feedback from a palette action
  const [note, setNote] = useState<string | null>(null);
  // the task or project whose actions are listed (Tab on it)
  const [target, setTarget] = useState<string | null>(null);
  // how the box works, behind the ? next to the title
  const [help, setHelp] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCreating(!!startCreating);
      // a fresh search each time it opens (the user's choice, 9 Dec 2026)
      setQ(startQuery ?? "");
      setAdded(null);
      setNote(null);
      setTarget(null);
    }
  }
  const today = todayISO();
  const now = new Date();
  // always mounted (the planner keeps it for Ctrl+K): closed, it computes nothing
  const projects = open ? inputs.work.filter((w) => isProject(inputs.work, w)) : [];

  // ">" commands only, "/" tasks, projects and events only (palette); add mode reads the box as a task
  const { scope, text } = creating ? { scope: "all" as const, text: q.trim() } : readPrefix(q);
  const allRows = open ? taskRows(inputs, sched, log, today, { generated: true }) : [];
  // a generated task (a repeat, or one an event makes) isn't in the plan's own list, only in the rows
  const targetWork = target ? (inputs.work.find((w) => w.id === target) ?? allRows.find((r) => r.w.id === target)?.w) : undefined;
  // or an event's (Tab on an event row): "ev:<id>"
  const targetEvent = target?.startsWith("ev:") ? inputs.events.find((e) => `ev:${e.id}` === target) : undefined;
  const targeting = !!(targetWork || targetEvent);
  // a search that says which tasks by state ("done", "overdue", "backlog") decides that itself
  const byState = !creating && text !== "" && parseQuery(text, today, mode).status;
  const rows = (scope === "commands" || targeting ? [] : allRows).filter((r) => {
    if (project && r.project?.id !== project) return false;
    if (!creating && !matches(r, text, mode, today)) return false;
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
  const like = open && q.trim() ? similarTask(inputs, q, project || null) : null;
  const likeProject = like ? projectOf(inputs.work, like.id) : undefined;
  const prefill: Partial<Capture> = {
    ...(like?.demand.kind === "fixed" && like.demand.hours > 0 && { hours: like.demand.hours }),
    ...(project ? { parentRef: inputs.work.find((w) => w.id === project)?.name } : likeProject && likeProject.id !== like?.id ? { parentRef: likeProject.name } : {}),
    ...(like?.essential && { essential: true }),
  };

  const big3 = open ? inputs.work.filter((w) => w.today === today).length : 0;
  const set = (id: string, fn: (w: Work) => void) => update((d) => fn(d.work.find((x) => x.id === id)!));
  const toggleBig3 = (w: Work) =>
    set(w.id, (x) => {
      if (x.today === today) delete x.today;
      else x.today = today;
    });
  const toggleDone = (w: Work) =>
    record(viewLog(log).done.has(w.id) ? removeEntries(log, (e) => e.kind === "done" && e.workId === w.id) : [entry({ kind: "done", workId: w.id, date: today })]);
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

  const ctx: PaletteCtx = {
    inputs,
    log,
    today,
    update,
    record,
    close: () => onOpenChange(false),
    say: (t) => {
      setNote(t);
      setAdded(null);
      // done: an applied schedule line leaves the box, so Enter can't apply it twice
      if (!targeting) setQ(scope === "commands" ? ">" : "");
    },
    onEdit,
    onFind,
    onShowDay,
    onOpenEvent,
    setQuery: (x) => {
      setQ(x);
      setNote(null);
    },
  };
  /**
   * A command on "the task" (keymap: F2 Rename, Done, Big 3, moves… as set in Keyboard shortcuts) runs on the
   * row the palette points at: it becomes the selected task. Rename, open, show and Move to… close the palette.
   */
  const taskCommand = (e: React.KeyboardEvent, id: string | undefined) => {
    const cmd = actionOf(e.nativeEvent, "global", true);
    if (!id || !cmd?.startsWith("cmd:task-") || !inputs.work.some((w) => w.id === id)) return false;
    e.preventDefault();
    // a row of the selected set (the tree's Shift+arrows) keeps the set: the command runs on all of them
    if (!(selectedTasks().length > 1 && selectedTasks().includes(id))) selectTask(id);
    if (["cmd:task-rename", "cmd:task-open", "cmd:task-find", "cmd:task-project", "cmd:task-move-to"].includes(cmd)) onOpenChange(false);
    runCommand(cmd.slice(4));
    return true;
  };
  // the key the box already used to go back (the dialog must not also close on it)
  const usedKey = useRef<Event | null>(null);
  // the search before Tab opened a task's actions: going back brings it back
  const [before, setBefore] = useState("");
  const back = () => {
    setTarget(null);
    setQ(before);
  };
  const extras = !open || creating ? [] : targetEvent ? eventActionRows(targetEvent, q, ctx, back) : targetWork ? actionRows(targetWork, allRows.find((r) => r.w.id === targetWork.id) ?? null, q, ctx, back) : paletteRows(scope, text, ctx);

  // nothing matches: offer to add it right here, from the same box
  const adding = creating || (scope === "all" && !targeting && text.length > 0 && rows.length === 0 && extras.length === 0);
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
        onAdded={(name, applied) => {
          setAdded(applied ? `Applied: ${name}.` : `Added “${name}”.`);
          setCreating(false);
          setQ("");
        }}
      />
      {like && <p className="text-[11px] text-muted-foreground">Pre-filled from “{like.name}”.</p>}
    </div>
  ) : added ? (
    <span className="text-xs text-emerald-300">{added}</span>
  ) : note ? (
    <span className="text-xs text-emerald-300" role="status">
      {note}
    </span>
  ) : null;
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, active?: Visible) => {
    const rowTask = targetWork?.id ?? (active?.kind === "task" ? active.row.w.id : active?.kind === "extra" ? active.extra.workId : undefined);
    if (taskCommand(e, rowTask)) return true;
    if (isKey(e.nativeEvent, "palette-tree")) {
      e.preventDefault();
      setTreeMode(true);
      return true;
    }
    // actions: Tab on a task or project lists them; Shift+Tab, Backspace on an empty box or Esc goes back
    if (targeting && (isKey(e.nativeEvent, "palette-back") || (e.key === "Backspace" && q === ""))) {
      e.preventDefault();
      e.stopPropagation();
      usedKey.current = e.nativeEvent;
      back();
      return true;
    }
    if (!creating && !targeting && isKey(e.nativeEvent, "palette-actions")) {
      // a folded series: its next open occurrence (or its last one)
      const series = active?.kind === "series" ? (active.group.rows.find((r) => !r.done) ?? active.group.rows[active.group.rows.length - 1]) : undefined;
      const id = active?.kind === "task" ? active.row.w.id : series ? series.w.id : active?.kind === "extra" ? (active.extra.workId ?? (active.extra.eventId && `ev:${active.extra.eventId}`)) : undefined;
      if (id) {
        e.preventDefault();
        setBefore(q);
        setTarget(id);
        setQ("");
        setNote(null);
        return true;
      }
    }
    if (isKey(e.nativeEvent, "palette-add")) {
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
    <Dialog
      open={open}
      onOpenChange={(o, details) => {
        // Esc in a task's actions goes back to the list, whichever of the dialog and the box sees the key first
        if (!o && details.reason === "escape-key" && (targeting || sameKey(details.event, usedKey.current))) {
          details.cancel();
          back();
          return;
        }
        onOpenChange(o);
      }}
    >
      {/* anchored near the top: the search box stays put while results come and go below it */}
      <DialogContent className="top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>Tasks and commands</DialogTitle>
            <button
              type="button"
              onClick={() => setHelp((h) => !h)}
              aria-expanded={help}
              aria-label="How this box works"
              title="How this box works"
              className={cn("rounded p-0.5 text-muted-foreground hover:text-foreground", help && "text-foreground")}
            >
              <CircleHelp className="size-4" />
            </button>
            <div className="mr-6 ml-auto flex rounded-md border border-border p-0.5 text-xs" role="group" aria-label="View">
              {([false, true] as const).map((t) => (
                <button
                  key={String(t)}
                  type="button"
                  aria-pressed={treeMode === t}
                  title={t ? `Every task as a tree; the search points at matches (${km.text("palette-tree")})` : `Tasks and commands as a list (${km.text("palette-tree")})`}
                  onClick={() => setTreeMode(t)}
                  className={cn("rounded px-2 py-0.5", treeMode === t ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {t ? "Tree" : "List"}
                </button>
              ))}
            </div>
          </div>
          <DialogDescription className={help ? "" : "sr-only"}>
            Find a task, project, event or command, or create a task if it isn&apos;t there. <code>&gt;</code> for commands only (and schedule changes like <code>&gt;no class Dec 8</code>), <code>/</code> for tasks, projects and events only. Tab on a task or project lists what you can do to it; Shift+Tab, Backspace or Esc goes back.
          </DialogDescription>
        </DialogHeader>
        {treeMode ? (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (isKey(e.nativeEvent, "palette-tree")) {
                    e.preventDefault();
                    setTreeMode(false);
                    return;
                  }
                  if (treeRef.current?.key(e)) return;
                  taskCommand(e, treeRef.current?.active() ?? undefined);
                }}
                placeholder="Find in the tree (it points, nothing is hidden)"
                aria-label="Find in the tree"
                className="h-9 pr-24 pl-8"
              />
              {q.trim() && <span className="absolute top-1/2 right-2 -translate-y-1/2 text-xs text-muted-foreground">{found[1] ? `${found[0] + 1} of ${found[1]}` : "no match"}</span>}
            </div>
            <WorkTree
              ref={treeRef}
              work={inputs.work}
              query={q}
              onMatches={(a, t) => setFound([a, t])}
              onOpen={(id) => (onEdit ? (onOpenChange(false), onEdit(id)) : find(id))}
              onMove={(ids, parent, before) => update((d) => void (d.work = placeWorkSet(d.work, ids, parent, before)))}
              className="max-h-[55vh]"
            />
            <p className="text-[11px] text-muted-foreground">
              {km.text("list-up")} / {km.text("list-down")} to move · {km.text("palette-next-match")} next match · {km.text("list-open")} to open · {km.text("list-expand")} / {km.text("list-collapse")} unfold / fold · {km.text("cmd:task-move-up")} / {km.text("cmd:task-move-down")} move the task (on into the next project) · {km.text("list-extend-up")} / {km.text("list-extend-down")}, Shift+click or Ctrl+click select several ({km.text("list-cursor-down")} moves without selecting, {km.text("list-toggle-one")} one more) · {km.text("cmd:task-nest")} / {km.text("cmd:task-unnest")} nest / un-nest · {km.text("cmd:task-rename")} rename · or drag by the handle
            </p>
          </>
        ) : (
          <>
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
          hideRows={creating || (rows.length === 0 && extras.length === 0)}
          extras={extras}
          readBack={!creating && !targeting && scope === "all"}
          multi={!creating && !targeting}
          removed={inputs.dismissed ?? []}
          onRestore={(ids) => update((d) => void ((d.dismissed = (d.dismissed ?? []).filter((x) => !ids.includes(x))), d.dismissed.length || delete d.dismissed))}
          placeholder={
            creating
              ? "New task: Call the bank 30m due Fri #Admin"
              : targetEvent
                ? `What to do with “${targetEvent.title}”: or type a time (10-12) or an amount (50%, 30m) · Shift+Tab to go back`
                : targetWork
                ? `What to do with “${targetWork.name}” · Shift+Tab or Backspace to go back`
                : "Search tasks, projects, events, commands… > commands · / no commands · Ctrl+Enter to add"
          }
        />
        <p className="text-[11px] text-muted-foreground">
          {creating ? "Add mode" : targeting ? "Actions" : `${rows.length} task${rows.length === 1 ? "" : "s"}`} · {km.text("palette-open")} opens this anywhere · {km.text("list-up")} / {km.text("list-down")} to move · {km.text("list-open")} to {adding ? "add" : targeting ? "do it" : onEdit ? "open" : "find in plan"} · {targeting ? `${km.text("palette-back")} to go back` : `${km.text("palette-actions")} for actions`} · {km.text("cmd:task-rename")} to rename · {km.text("palette-add")} to {creating ? "search" : "add a task"}
        </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
