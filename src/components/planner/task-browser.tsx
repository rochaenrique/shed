"use client";

import { Check, CircleHelp, Search } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { KeyHints } from "./key-hints";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Capture } from "@/core/capture";
import { addDays } from "@/core/dates";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { isProject, projectOf } from "@/core/projects";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { matches, similarTask, taskRows, type TaskRow } from "@/core/task-rows";
import { placeWorkSet } from "@/core/work";
import { Input } from "@/components/ui/input";
import { parseQuery } from "@/core/task-query";
import { readPrefix } from "@/core/palette";
import type { ISODate } from "@/core/dates";
import { actionRows, currentTaskRows, eventActionRows, paletteRows, projectRows, type PaletteCtx } from "./palette-rows";
import type { BlockTime } from "./use-block-time";
import { cn } from "@/lib/utils";
import { QuickCapture, type QuickCaptureHandle } from "./quick-capture";
import { useLooksAtBacklog } from "@/lib/backlog-looked";
import { useSearchMode } from "./search-mode";
import { TaskList, type Visible } from "./task-list";
import type { Mutator, RecordLog } from "./use-planner";
import { actionOf, isKey, useKeymap } from "./keymap";
import { runCommand } from "./commands";
import { commandTarget } from "./commands";
import { selectedTasks, selectTask } from "./selection";
import { landing } from "@/core/landing";
import { useUndoNote } from "./use-undo-note";
import { WorkTree, type WorkTreeHandle } from "./work-tree";
import { useToday } from "./use-now";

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
  onBrowse,
  onUndo,
  startCreating,
  startQuery,
  planId,
  blockTime,
  settled = true,
  moveNote,
}: {
  planId?: string;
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
  /** open an event on the Calendar, on that day */
  onOpenEvent?: (eventId: string, date: ISODate | null) => void;
  /** open the lister of events and markers, to open one or to take a task's deadline or start from it */
  onBrowse?: PaletteCtx["onBrowse"];
  /** takes back the last change: offered beside "Added …" */
  onUndo?: () => void;
  /** `$ +30m`: changes the task's block (use-block-time.tsx) */
  blockTime?: BlockTime;
  /** the plan shown is the final one for these inputs: a first, quick one can still find room for what it leaves out */
  settled?: boolean;
  /** in the tree: what a move there left at odds, with its Undo (move-note.tsx) */
  moveNote?: React.ReactNode;
}) {
  const km = useKeymap(); // the hints below show the keys as they are now
  // tree mode: every task as Tasks shows it; the search points instead of filtering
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
  const [added, setAdded, addedIds] = useUndoNote(inputs);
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
  const today = useToday();
  const now = new Date();
  // always mounted (the planner keeps it for Ctrl+K): closed, it computes nothing
  const projects = open ? inputs.work.filter((w) => isProject(inputs.work, w)) : [];

  // ">" commands only, "/" tasks, projects and events only (palette); add mode reads the box as a task
  const { scope, text } = creating ? { scope: "all" as const, text: q.trim() } : readPrefix(q);
  const allRows = open ? taskRows(inputs, sched, log, today, { generated: true, minute: now.getHours() * 60 + now.getMinutes() }) : [];
  // a generated task (a repeat, or one an event makes) isn't in the plan's own list, only in the rows
  const targetWork = target ? (inputs.work.find((w) => w.id === target) ?? allRows.find((r) => r.w.id === target)?.w) : undefined;
  // or an event's (Tab on an event row): "ev:<id>"
  // "ev:<id>", or "ev:<id>@<date>" for one occurrence
  const [eventKey, eventDay] = target?.startsWith("ev:") ? target.split("@") : [];
  const targetEvent = eventKey ? inputs.events.find((e) => `ev:${e.id}` === eventKey) : undefined;
  // a marker's or a reminder's (Tab on its row): "mk:<id>" / "rm:<id>"
  const targetItem = target?.startsWith("mk:") ? inputs.markers.find((m) => `mk:${m.id}` === target) : target?.startsWith("rm:") ? inputs.reminders.find((r) => `rm:${r.id}` === target) : undefined;
  const itemTitle = targetItem ? ("title" in targetItem ? targetItem.title : (inputs.markers.find((m) => m.id === targetItem.on)?.title ?? inputs.work.find((w) => w.id === targetItem.on)?.name ?? "reminder")) : "";
  const targeting = !!(targetWork || targetEvent || targetItem);
  // a search that says which tasks by state ("done", "overdue", "backlog") decides that itself
  const byState = !creating && text !== "" && parseQuery(text, today, mode, inputs).status;
  useLooksAtBacklog(planId, open && !creating && !treeMode && !targeting && scope !== "commands" && scope !== "task" && (byState ? /(?<![\p{L}-])(?:backlog|someday)(?!\p{L})/iu.test(text) : show === "backlog"), today);
  const rows = (scope === "commands" || scope === "task" || targeting ? [] : allRows).filter((r) => {
    if (project && r.project?.id !== project) return false;
    if (!creating && !matches(r, text, mode, today, inputs)) return false;
    const live = !r.done && r.status === "next";
    switch (byState ? "all" : show) {
      case "open":
        return live;
      case "today":
        return r.today > 0;
      case "overdue":
        return r.overdue;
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

  const toggleDone = (w: Work) =>
    record(viewLog(log).done.has(w.id) ? removeEntries(log, (e) => e.kind === "done" && e.workId === w.id) : [entry({ kind: "done", workId: w.id, date: today })]);
  const find = (id: string) => {
    onOpenChange(false);
    onFind(id);
  };
  // a row keeps only ✓ (decided 12 Dec 2026): Tab on it lists the rest (find, status, delete…), each with its key
  const actions = (r: TaskRow) => (
    <Button size="icon-xs" variant="ghost" aria-label={r.done ? `Reopen ${r.w.name}` : `Finish ${r.w.name}`} title={`${r.done ? "Reopen the task" : "Finish the task"} · Tab: its other actions`} onClick={() => toggleDone(r.w)} className={r.done ? "text-emerald-300" : ""}>
      <Check />
    </Button>
  );

  const ctx: PaletteCtx = {
    inputs,
    sched,
    blockTime,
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
    onBrowse,
    setQuery: (x) => {
      setQ(x);
      setNote(null);
    },
  };
  /**
   * A command on "the task" (keymap: F2 Rename, Done, moves… as set in Keyboard shortcuts) runs on the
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
  // `$`: the task (or tasks) selected in any view, one a repeat or an event makes included; else the one in Selection
  const currentTasks = (() => {
    if (!open || scope !== "task") return [];
    const work = (id: string) => inputs.work.find((x) => x.id === id) ?? allRows.find((r) => r.w.id === id)?.w;
    const picked = selectedTasks().flatMap((id) => work(id) ?? []);
    // several: the plan's own (one made by a repeat has no fields of its own)
    const set = picked.length > 1 ? picked.filter((w) => inputs.work.includes(w)) : picked;
    const other = set.length ? undefined : commandTarget()?.id;
    return [...set, ...(other ? [work(other)].filter((w) => !!w) : [])].map((w) => ({ w, row: allRows.find((r) => r.w.id === w.id) ?? null }));
  })();
  // the key the box already used to go back (the dialog must not also close on it)
  const usedKey = useRef<Event | null>(null);
  // the search before Tab opened a task's actions: going back brings it back
  const [before, setBefore] = useState("");
  const back = () => {
    setTarget(null);
    setQ(before);
  };
  const extras = !open || creating ? [] : targetEvent ? eventActionRows(targetEvent, q, ctx, back, eventDay) : targetItem ? projectRows({ kind: "title" in targetItem ? "marker" : "reminder", id: targetItem.id }, itemTitle, q, ctx, back) : targetWork ? actionRows(targetWork, allRows.find((r) => r.w.id === targetWork.id) ?? null, q, ctx, back) : scope === "task" ? currentTaskRows(currentTasks, text, { ...ctx, say: (t) => (setNote(t), setAdded(null)) }) : paletteRows(scope, text, ctx);

  // where the task just added landed (one added to several projects: the first of them), once a plan has it
  const madeId = addedIds.find((id) => !inputs.work.some((w) => w.parent === id));
  const landed = open && added && madeId ? landing(inputs, sched, madeId, today, now.getHours() * 60 + now.getMinutes()) : null;
  const undoAdded = () => {
    onUndo?.();
    setAdded(null);
    document.querySelector<HTMLInputElement>('[role="dialog"] input[aria-label="Search tasks"]')?.focus();
  };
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
    <span className="flex flex-wrap items-center gap-x-2 text-xs text-emerald-300" role="status">
      <span>
        {landed?.where ? `${added.replace(/\.$/, "")} · ${landed.where}` : added}
        {settled && landed?.warning && <span className="text-amber-200"> {landed.where ? "· " : ""}{landed.warning}</span>}
      </span>
      {onUndo && (
        <Button size="xs" variant="ghost" title="Ctrl+Z with the box empty" onClick={undoAdded}>
          Undo
        </Button>
      )}
    </span>
  ) : note ? (
    <span className="text-xs text-emerald-300" role="status">
      {note}
    </span>
  ) : null;
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, active?: Visible) => {
    // right after adding: the box is empty, so its undo is the plan's
    if (added && !q && onUndo && actionOf(e.nativeEvent, "global") === "undo") {
      e.preventDefault();
      undoAdded();
      return true;
    }
    const rowTask = targetWork?.id ?? (active?.kind === "task" ? active.row.w.id : active?.kind === "extra" ? active.extra.workId : undefined);
    if (taskCommand(e, rowTask)) return true;
    if (isKey(e.nativeEvent, "palette-tree")) {
      e.preventDefault();
      setTreeMode(true);
      return true;
    }
    // Tab on a name for a deadline or start fills it in, to go on typing ("+ 1 week"); Enter sets it
    if (!creating && active?.kind === "extra" && active.extra.complete && isKey(e.nativeEvent, "palette-actions")) {
      e.preventDefault();
      active.extra.complete();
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
      const id = active?.kind === "task" ? active.row.w.id : series ? series.w.id : active?.kind === "extra" ? (active.extra.workId ?? (active.extra.eventId && `ev:${active.extra.eventId}${active.extra.eventDate ? `@${active.extra.eventDate}` : ""}`) ?? active.extra.itemId) : undefined;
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
      <DialogContent className="@container top-[8vh] max-h-[84vh] translate-y-0 content-start sm:max-w-2xl">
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
            Find a task, project, event or command, or create a task if it isn&apos;t there. <code>&gt;</code> for commands only (and schedule changes like <code>&gt;no class Dec 8</code>), <code>$</code> for the current task or the selected ones (<code>$p2</code>, <code>$due fri 18:00</code>, <code>$2h</code>; after <code>$due</code> it lists the exams and events to follow, and Tab fills in a name), <code>/</code> for tasks, projects and events only. Tab on a task or project lists what you can do to it; Shift+Tab, Backspace or Esc goes back.
          </DialogDescription>
        </DialogHeader>
        {treeMode && scope !== "commands" && scope !== "task" ? (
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
              planId={planId}
              work={inputs.work}
              query={q}
              onMatches={(a, t) => setFound([a, t])}
              onOpen={(id) => (onEdit ? (onOpenChange(false), onEdit(id)) : find(id))}
              onMove={(ids, parent, before) => update((d) => void (d.work = placeWorkSet(d.work, ids, parent, before)))}
              className="max-h-[55vh]"
            />
            {moveNote}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              <KeyHints
                hints={[
                  { ids: ["list-up", "list-down"], label: "move" },
                  { ids: ["palette-next-match", "palette-prev-match"], label: "next / previous match" },
                  { ids: ["list-open"], label: "open" },
                  { ids: ["list-expand", "list-collapse"], label: "unfold / fold" },
                  { ids: ["cmd:task-move-up", "cmd:task-move-down"], label: "move the task" },
                  { ids: ["list-extend-up", "list-extend-down"], label: "select several" },
                  { ids: ["list-toggle-one"], label: "one more" },
                  { ids: ["cmd:task-nest", "cmd:task-unnest"], label: "nest / un-nest" },
                  { ids: ["cmd:task-rename"], label: "rename" },
                ]}
              />
              <span>or drag by the handle; Shift+click or Ctrl+click select</span>
            </div>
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
              className={cn("rounded-sm border px-2.5 py-0.5 text-xs", show === s.key ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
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
          plan={inputs}
          readBack={!creating && !targeting && scope === "all"}
          multi={!creating && !targeting}
          removed={inputs.dismissed ?? []}
          onRestore={(ids) => update((d) => void ((d.dismissed = (d.dismissed ?? []).filter((x) => !ids.includes(x))), d.dismissed.length || delete d.dismissed))}
          placeholder={
            creating
              ? "New task: Call the bank 30m due Fri #Admin"
              : targetItem
                ? `Which project does “${itemTitle}” belong to? · Shift+Tab to go back`
                : targetEvent
                ? `What to do with “${targetEvent.title}”: or type a time (10-12) or an amount (50%, 30m) · Shift+Tab to go back`
                : targetWork
                ? `What to do with “${targetWork.name}” · Shift+Tab or Backspace to go back`
                : "Search tasks, projects, events, commands… > commands · $ current task · / no commands · Ctrl+Enter to add"
          }
        />
        {/* the key footer, as raddbg's palette has: keycaps, then what they do */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
          <span className="text-foreground/80">{creating ? "Add mode" : targeting ? "Actions" : scope === "task" ? "Current task" : scope === "commands" ? "Commands" : `${rows.length} task${rows.length === 1 ? "" : "s"}`}</span>
          <KeyHints
            hints={[
              { ids: ["list-up", "list-down"], label: "move" },
              { ids: ["list-open"], label: adding ? "add" : targeting ? "do it" : onEdit ? "open" : "find in plan" },
              targeting ? { ids: ["palette-back"], label: "back" } : { ids: ["palette-actions"], label: "actions" },
              { ids: ["cmd:task-rename"], label: "rename" },
              { ids: ["palette-add"], label: creating ? "search" : "add a task" },
              { ids: ["palette-tree"], label: "tree" },
            ]}
          />
        </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
