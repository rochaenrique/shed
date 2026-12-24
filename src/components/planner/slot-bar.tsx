"use client";

import { quickRanges } from "@/core/quick-time";
import { TimeField } from "./pickers";
import { PanelRightOpen, RotateCcw, TriangleAlert, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { addDays, formatShort, todayISO, type ISODate } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Slot } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { editRange, minutesOf, rangeSnapshot, rangeState, removeSlot, restoreRange, samePlan, slotContents, slotDiff, slotEnd, slotFree, slotSuggestions, type RangeEdit, type SlotItem, type Suggestion } from "@/core/slots";
import { isProject } from "@/core/projects";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { listAction } from "@/logic/lister";
import { cn } from "@/lib/utils";
import { DurationField } from "./fields";
import { uid } from "@/logic/ids";
import { TaskList } from "./task-list";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { useSearchMode } from "./use-stores";
import { selectedTask, selectTask } from "@/logic/selection";
import type { Mutator, Update } from "@/logic/session";
import { useToday } from "./use-now";

export interface SlotRange {
  date: ISODate;
  start: number;
  end: number;
  /** the range it is in the plan once it's used (Slot.id) */
  id?: string;
}

const clock = (m: number) => toClock(m);

type Show = "all" | "day" | "project" | "fits" | "short" | "due";
const SHOWS: { key: Show; label: string }[] = [
  { key: "all", label: "All" },
  { key: "day", label: "That day" },
  { key: "project", label: "Same project" },
  { key: "fits", label: "Fits here" },
  { key: "short", label: "Behind" },
  { key: "due", label: "Due this week" },
];
const len = (m: number) => fmtH(m / 60);

/** The palette's commands on the open time range (commands.ts range-*): what its buttons do. Returns false with none open. */
let onRangeCommand: ((id: string) => void) | null = null;
const listenRange = (run: (id: string) => void) => {
  onRangeCommand = run;
  return () => {
    if (onRangeCommand === run) onRangeCommand = null;
  };
};
export function rangeCommand(id: string): boolean {
  if (!onRangeCommand) return false;
  onRangeCommand(id);
  return true;
}

/**
 * The time range a view has open. One that has been used is a range of the plan: its times are read from there, so an
 * Undo moves it too, and new times change it in the plan.
 */
export function useTimeRange({ inputs, sched, log, update, also, onApplied }: Pick<Parameters<typeof SlotBar>[0], "inputs" | "sched" | "log" | "update" | "also" | "onApplied">): [SlotRange | null, (r: SlotRange | null | ((r: SlotRange | null) => SlotRange | null)) => void] {
  const [picked, setPicked] = useState<SlotRange | null>(null);
  const storedOf = (id?: string) => (id ? inputs.slots?.find((s) => s.id === id) : undefined);
  const kept = storedOf(picked?.id);
  const range = picked && (kept ? { id: kept.id, date: kept.date, start: toMinutes(kept.start), end: slotEnd(kept) } : picked);
  const set = (next: SlotRange | null | ((r: SlotRange | null) => SlotRange | null)) => {
    const to = typeof next === "function" ? next(range) : next;
    if (!to) return setPicked(null);
    const id = to.id ?? (range?.date === to.date ? range.id : undefined) ?? uid();
    const r = { id, date: to.date, start: to.start, end: to.end };
    const s = storedOf(id);
    if (s && (toMinutes(s.start) !== r.start || slotEnd(s) !== r.end)) {
      update((d) => {
        editRange(d, sched, log, { ...r, start: toMinutes(s.start), end: slotEnd(s) }, { do: "range", start: r.start, end: r.end });
        also?.(d, r.date);
      }, `range-times-${id}`);
      onApplied?.(r.date);
      // its own times from before it was used stay in mind, for when an Undo takes the range away
      if (picked?.id === id) return;
    }
    setPicked(r);
  };
  return [range, set];
}

/**
 * The time range panel (core/slots.ts): the time you have, and one switch per task for what may go there. What is
 * planned there starts on; a name (or Enter) gives the whole range to that task. Each press changes the plan at once,
 * and the list under the switches says what it did; Undo is the app's own, Restore goes back to how it was when the
 * range was opened. (Until 22 Dec 2026: Focus, Split, Clear and Free & refill, each with a preview and Apply.)
 */
export function SlotBar({
  inputs,
  sched,
  log,
  update,
  range,
  onRange,
  onClose,
  also,
  onApplied,
  onOpenTask,
  docked,
  undo,
  canUndo,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: Update;
  range: SlotRange;
  onRange: (r: SlotRange) => void;
  onClose: () => void;
  /** with every change, in the same step (Today: re-plan from now when it's today) */
  also?: (d: PlanInput, date: ISODate) => void;
  /** after a change */
  onApplied?: (date: ISODate) => void;
  /** open a task's panel */
  onOpenTask?: (workId: string) => void;
  /** shown in Today's left sidebar: fills its height, the task list scrolls */
  docked?: boolean;
  undo?: () => void;
  canUndo?: boolean;
}) {
  const today = useToday();
  const { date, start, end } = range;
  const [own] = useState(uid);
  const id = range.id ?? own;
  const at = { id, date, start, end };
  const bar = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [expand, setExpand] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const [project, setProject] = useState("");
  const [mode] = useSearchMode();
  // how things were when it was opened, for Restore; and the blocks you fixed that a switch let go since
  const [opened] = useState(() => ({ inputs, log, sched, snap: rangeSnapshot(inputs, date) }));
  const [dropped, setDropped] = useState<string[]>([]);
  // the last change: what was there before it, and the range as it was (back to that: it was undone)
  const [last, setLast] = useState<{ before: SlotItem[]; was: string; sched: Schedule | null } | null>(null);

  const free = slotFree(inputs, date, start, end, id);
  const freeMin = minutesOf(free);
  const here = slotContents(sched, date, start, end);
  const st = rangeState(inputs, sched, at);
  const minutesHere = new Map(here.map((x) => [x.workId, x.minutes]));
  // what the range shows on top: your choices, what shed put in, and what is fixed there
  const shown = new Set([...(st.none ? [] : [...st.on, ...st.filled].map((x) => x.workId)), ...st.fixed.keys()]);
  const sug = slotSuggestions(inputs, sched, log, date, start, end, Infinity);
  // what to put here instead: the app's task list, that day's tasks first, each part best first
  const ranked = new Map<string, { s: Suggestion; day: boolean; rank: number }>([...sug.day.map((s) => ({ s, day: true })), ...sug.open.map((s) => ({ s, day: false }))].map((x, rank) => [x.s.workId, { ...x, rank }]));
  const projects = inputs.work.filter((w) => isProject(inputs.work, w));
  const rows = taskRows(inputs, sched, log, date, { generated: true })
    .filter((r) => {
      const x = ranked.get(r.w.id);
      if (!x || shown.has(r.w.id) || (project && r.project?.id !== project) || !matches(r, q, mode, today, inputs)) return false;
      const why = x.s.why;
      switch (show) {
        case "day":
          return x.day;
        case "project":
          return why.startsWith("same project");
        case "fits":
          return why.startsWith("finish it here") || (x.s.left > 0 && x.s.left <= freeMin / 60 + 1e-9);
        case "short":
          return r.shortfall >= 0.25;
        case "due":
          return r.deadline !== null && r.deadline <= addDays(date, 7);
        default:
          return true;
      }
    })
    .sort((a, b) => ranked.get(a.w.id)!.rank - ranked.get(b.w.id)!.rank);
  const dayLabel = `Planned ${formatShort(date)}`;
  const groupOf = (r: TaskRow) => (ranked.get(r.w.id)?.day ? dayLabel : "Other open tasks");
  const labelOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.label ?? inputs.work.find((w) => w.id === id)?.name ?? id;
  const waitsOf = (id: string) => ranked.get(id)?.s.waits;
  const colorOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.color ?? inputs.work.find((w) => w.id === id)?.color;
  const offHere = new Set((st.slot?.skip ?? []).map((k) => k.workId));

  // ── one press, one change ──
  const text = JSON.stringify(st.slot ?? null);
  const edit = (e: RangeEdit, key?: string) => {
    if (e.do === "off" && st.fixed.get(e.workId) === "fixed") setDropped((xs) => [...xs, e.workId]);
    setLast({ before: here, was: text, sched });
    // the range is one of the plan's from here on, under this id
    if (range.id !== id) onRange(at);
    update((d) => {
      editRange(d, sched, log, at, e);
      also?.(d, date);
    }, key);
    onApplied?.(date);
    // the row pressed goes to the other list: the keys go with it (or to the search, when it's gone)
    if ("workId" in e)
      requestAnimationFrame(() => {
        if (!bar.current || bar.current.contains(document.activeElement)) return;
        (bar.current.querySelector<HTMLElement>(`[data-range-task="${CSS.escape(e.workId)}"] [role="switch"]`) ?? bar.current.querySelector<HTMLElement>('input[placeholder="Find a task to put here"]'))?.focus();
      });
  };
  // time each of the others needs at least, and what is spoken for: with none left, another task has no room
  const spoken = st.on.reduce((m, t) => m + (t.minutes ?? 15), 0);
  const full = !st.none && spoken + 15 > freeMin;
  const turnOn = (workId: string) => edit({ do: "on", workId });
  // a group, or a task that's done or not planned yet, can't go in
  const known = (workId: string) => shown.has(workId) || ranked.has(workId);
  const only = (workId: string) => {
    if (known(workId) && freeMin >= 15 && !st.fixed.has(workId)) edit({ do: "only", workId });
  };
  // Restore: only the range's own changes go back; when nothing else changed since, it's exactly the plan shown then
  const restored = useMemo(() => {
    if (inputs === opened.inputs) return { same: true, changed: false };
    const d = structuredClone(inputs);
    restoreRange(d, id, opened.snap, dropped);
    const { replanFrom, ...rest } = d;
    const whole = { ...rest, ...(opened.inputs.replanFrom && { replanFrom: opened.inputs.replanFrom }) } as PlanInput;
    return { same: samePlan(whole, opened.inputs), changed: !samePlan({ ...inputs, replanFrom }, d) };
  }, [inputs, opened, id, dropped]);
  const canRestore = restored.changed;
  const restore = () => {
    if (!canRestore) return;
    const { same } = restored;
    setLast(null);
    setDropped([]);
    update(
      (d) => {
        restoreRange(d, id, opened.snap, dropped);
        if (!same) also?.(d, date);
        else if (opened.inputs.replanFrom) d.replanFrom = opened.inputs.replanFrom;
        else delete d.replanFrom;
      },
      undefined,
      same && opened.sched ? { inputs: opened.inputs, log: opened.log, sched: opened.sched } : undefined,
    );
    if (!same) onApplied?.(date);
  };
  const toggle = (workId: string) => {
    if (st.fixed.get(workId) === "set time" || !known(workId)) return;
    if (!st.none && (st.fixed.has(workId) || st.on.some((t) => t.workId === workId))) edit({ do: "off", workId });
    else if (st.none ? freeMin >= 15 : !full) turnOn(workId);
  };
  useEffect(() => {
    const run = (cmd: string) => {
      const task = selectedTask();
      if (cmd === "range-none") edit({ do: "none", on: !st.none });
      else if (cmd === "range-restore") restore();
      else if (cmd === "range-minutes") bar.current?.querySelector<HTMLInputElement>(`${task ? `[data-range-task="${CSS.escape(task)}"]` : "[data-range-task]"} input`)?.focus();
      else if (!task) return;
      else if (cmd === "range-only") only(task);
      else if (cmd === "range-toggle") toggle(task);
      else if (cmd === "range-auto" && st.on.some((t) => t.workId === task)) edit({ do: "auto", workId: task });
      else if (cmd === "range-not-here" && !st.none && shown.has(task) && st.fixed.get(task) !== "set time") edit({ do: "off", workId: task });
    };
    return listenRange(run);
  });

  const sw = (workId: string, on: boolean, disabled?: string) => (
    <Switch
      size="sm"
      checked={on}
      disabled={!!disabled}
      onCheckedChange={() => toggle(workId)}
      aria-label={`${labelOf(workId)} in this range`}
      title={disabled ?? (on ? "On: it may go here. Switch it off and it leaves, and isn't put back" : "Switch it on: it shares the range with the others")}
    />
  );
  const actions = (r: TaskRow) => {
    const s = ranked.get(r.w.id)!.s;
    // why it's suggested, when the row's own facts (left, due, short) don't already say it
    const why = offHere.has(s.workId) && !st.none ? "kept out of this range" : s.why.startsWith("same project") || s.why.startsWith("finish it here") ? s.why : null;
    return (
      <span className="flex items-center gap-1.5">
        {s.waits && (
          <span className="flex items-center gap-1 text-[11px] text-amber-300" title={`Waits for ${s.waits}, which isn't done: switched on, it goes here before it`}>
            <TriangleAlert className="size-3" /> waits
          </span>
        )}
        {why && <span className="self-center text-[11px] text-sky-300/80">{why}</span>}
        {onOpenTask && (
          <Button size="icon-xs" variant="ghost" aria-label={`Open ${s.label}`} title="Open the task" onClick={() => onOpenTask(s.workId)}>
            <PanelRightOpen />
          </Button>
        )}
        {sw(s.workId, false, freeMin < 15 ? "No free time in this range" : full ? "The range is full: switch a task off, or give one less time" : undefined)}
      </span>
    );
  };
  // a row of what's in the range: its switch, its name (only this one), its time
  const line = (workId: string, on: boolean, extra: ReactNode, disabled?: string) => (
    <li key={workId} data-range-task={workId} data-on={on || undefined} className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
      {sw(workId, on, disabled)}
      <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(workId) }} />
      <button type="button" onClick={() => only(workId)} onFocus={() => selectTask(workId)} disabled={st.fixed.has(workId)} title={st.fixed.has(workId) ? undefined : "Only this one: it gets the whole range"} className="min-w-20 flex-1 text-left break-words hover:underline disabled:no-underline">
        {labelOf(workId)}
      </button>
      {waitsOf(workId) && on && (
        <span className="flex items-center gap-1 text-[11px] text-amber-300" title={`Waits for ${waitsOf(workId)}, which isn't done: it goes here before it`}>
          <TriangleAlert className="size-3" /> before {waitsOf(workId)}
        </span>
      )}
      {extra}
    </li>
  );
  const diff = last && text !== last.was ? slotDiff(last.before, here) : [];

  return (
    <div
      className={cn("flex flex-col gap-2 text-xs", docked ? "h-full min-h-0" : "rounded-lg border border-sky-500/40 bg-sky-500/5 p-2.5")}
      aria-label="Time range"
      ref={bar}
      onKeyDown={(e) => {
        // Esc closes it. Down from the summary and its buttons goes to the task search
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if (listAction(e) === "list-down" && (e.target as HTMLElement).tagName === "BUTTON" && (e.target as HTMLElement).closest("[data-summary]")) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.querySelector<HTMLInputElement>('input[placeholder="Find a task to put here"]')?.focus();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2" data-summary>
        <span className="font-medium text-foreground">Time range</span>
        <span className="text-muted-foreground">{formatShort(date)}</span>
        <TimeField step={900} value={clock(start)} onChange={(e) => e.target.value && onRange({ ...range, start: Math.min(toMinutes(e.target.value), end - 15) })} className="h-6 rounded border border-border bg-transparent px-1" aria-label="Range start" />
        –
        <TimeField step={900} value={end >= 1440 ? "23:59" : clock(end)} onChange={(e) => e.target.value && onRange({ ...range, end: Math.max(toMinutes(e.target.value), start + 15) })} className="h-6 rounded border border-border bg-transparent px-1" aria-label="Range end" />
        <ExpandButton open={expand} onToggle={() => setExpand((x) => !x)} />
        <span className="text-muted-foreground">{len(freeMin)} free{freeMin < end - start ? " (around events)" : ""}</span>
        <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Close the time range" onClick={onClose}>
          <X />
        </Button>
      </div>

      {/* quick ranges, as the time and date pickers have (core/quick-time.ts): from now on today, and the usual parts of the day */}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Quick ranges" data-summary>
        {quickRanges(date === today, 0).map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => {
              const d = new Date();
              const r = quickRanges(date === todayISO(), d.getHours() * 60 + d.getMinutes()).find((x) => x.label === q.label);
              if (r) onRange({ ...range, start: r.value.start, end: r.value.end });
            }}
            className={cn("rounded border px-1.5 py-0.5 hover:border-sky-500/60 hover:text-foreground", start === q.value.start && end === q.value.end ? "border-sky-500/60 text-sky-200" : "border-border text-muted-foreground")}
          >
            {q.label}
          </button>
        ))}
      </div>

      {expand && <TimeRangeField value={{ start, end }} onChange={(r) => onRange({ ...range, start: r.start, end: Math.max(r.end, r.start + 15) })} />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-summary>
        <label className="flex items-center gap-1.5" title="Nothing is planned in this time; what's there goes to other times. What is fixed there stays">
          <Switch size="sm" checked={st.none} onCheckedChange={(on) => edit({ do: "none", on })} aria-label="No work here" />
          No work here
        </label>
        <span className="ml-auto flex gap-1">
          {undo && (
            <Button size="xs" variant="outline" disabled={!canUndo} onClick={undo} title="Take back the last change of the plan; again: the one before">
              <Undo2 /> Undo
            </Button>
          )}
          <Button size="xs" variant="outline" disabled={!canRestore} onClick={restore} title="This range as it was when you opened it; changes you made elsewhere stay">
            <RotateCcw /> Restore
          </Button>
        </span>
      </div>

      {/* what may go here: your choices, then what shed put in the time they leave, then what is fixed there */}
      <ul className="flex flex-col" aria-label="In this range" data-keylist>
        {!st.none &&
          st.on.filter((t) => !st.fixed.has(t.workId)).map((t) => {
            const m = minutesHere.get(t.workId) ?? 0;
            const set = t.minutes !== undefined || !!t.start;
            return line(
              t.workId,
              true,
              <span className="flex items-center gap-1">
                {t.start && <span className="text-[10px] text-muted-foreground tabular-nums">from {t.start}</span>}
                {set && (
                  <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => edit({ do: "auto", workId: t.workId })} title="shed decides how much time it gets here, and when">
                    Let shed decide
                  </Button>
                )}
                <DurationField
                  unit="m"
                  // what shed gave it reads greyer than what you set
                  className={cn("w-20", t.minutes === undefined && "[&_input]:text-muted-foreground")}
                  value={t.minutes ?? m}
                  presets={[]}
                  min={5}
                  max={Math.max(5, freeMin)}
                  aria-label={`Time for ${labelOf(t.workId)}`}
                  onChange={(v) => edit({ do: "minutes", workId: t.workId, ...(v > 0 && { minutes: v }) }, `range-minutes-${id}-${t.workId}`)}
                />
              </span>,
            );
          })}
        {st.filled.map((x) =>
          line(
            x.workId,
            false,
            <span className="flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground">shed put it here</span>
              <span className="tabular-nums">{len(x.minutes)}</span>
              <Button size="xs" variant="ghost" onClick={() => edit({ do: "off", workId: x.workId })} aria-label={`Not here: ${labelOf(x.workId)}`} title="It leaves, and isn't put back in this range">
                Not here
              </Button>
            </span>,
            full ? "The range is full: switch a task off, or give one less time" : undefined,
          ),
        )}
        {[...st.fixed].map(([workId, how]) =>
          line(
            workId,
            true,
            <span className="flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground" title={how === "set time" ? "The task happens at that time, whatever the range says" : "You fixed this block; switching it off lets it go"}>
                {how === "set time" ? "at a set time" : "fixed"}
              </span>
              <span className="tabular-nums">{len(minutesHere.get(workId) ?? 0)}</span>
            </span>,
            how === "set time" ? "It has a set time: change that in the task" : undefined,
          ),
        )}
        {shown.size === 0 && <li className="py-1 text-muted-foreground">{st.none ? "No work is planned here." : st.slot ? "Nothing chosen: shed fills it with other work when there is some." : "Nothing is planned here now."}</li>}
      </ul>

      {/* what the last change did, after the fact */}
      {diff.length > 0 && (
        <ul className={cn("flex flex-col rounded border border-border/70 p-1.5", sched === last!.sched && "opacity-60")} aria-label="Before and after">
          {diff.map((c) => {
            const how = !c.before ? "enters" : !c.after ? "leaves" : c.after > c.before ? "grows" : c.after < c.before ? "shrinks" : "stays";
            return (
              <li key={c.workId} data-change={how} className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(c.workId) }} />
                <span className={cn("min-w-0 flex-1 truncate", how === "leaves" && "text-muted-foreground line-through")}>{labelOf(c.workId)}</span>
                <span className="tabular-nums">
                  {c.before ? len(c.before) : "–"} → {c.after ? len(c.after) : "–"}
                </span>
                <span className={cn("w-12 text-right text-[10px]", how === "enters" || how === "grows" ? "text-emerald-300" : how === "stays" ? "text-muted-foreground" : "text-amber-300")}>{how}</span>
              </li>
            );
          })}
        </ul>
      )}
      {/* what to do instead: the app's task list, that day's tasks first */}
      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Show">
        {SHOWS.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={show === x.key}
            onClick={() => setShow(x.key)}
            className={cn("rounded-sm border px-2 py-0.5 text-[11px]", show === x.key ? "border-foreground/60 bg-muted text-foreground" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {x.key === "day" ? formatShort(date) : x.label}
          </button>
        ))}
        <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className="ml-auto h-6 rounded-md border border-border bg-transparent px-1.5 text-[11px]">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className={cn("flex flex-col", docked && "min-h-0 flex-1 [&>div]:min-h-0 [&>div]:flex-1")}>
      <TaskList
        rows={rows}
        query={q}
        onQuery={setQ}
        today={date}
        placeholder="Find a task to put here"
        className={docked ? "min-h-0 flex-1" : "max-h-80"}
        groupBy={groupOf}
        onPick={(r) => only(r.w.id)}
        actions={actions}
      />
      </div>
      <span className="-mt-1 text-[11px] text-muted-foreground">A task&apos;s name (or ↑↓ and Enter) gives it the whole range; its switch adds it to the others.</span>

    </div>
  );
}

/** "Gizmo", "A, B", "No work here", "shed decides, without A". */
export function describeSlot(s: Slot, labelOf: (id: string) => string): string {
  if (s.kind === "clear") return "No work here";
  const names = (xs: { workId: string }[] = []) => xs.map((x) => labelOf(x.workId)).join(", ");
  return s.tasks?.length ? names(s.tasks) : `shed decides${s.skip?.length ? `, without ${names(s.skip)}` : ""}`;
}

/** The day's slots, as chips: edit or take back. */
export function SlotChips({
  inputs,
  sched,
  date,
  update,
  onEdit,
  also,
  onApplied,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  date: ISODate;
  update: (m: Mutator, key?: string) => void;
  onEdit: (r: SlotRange) => void;
  also?: (d: PlanInput, date: ISODate) => void;
  onApplied?: (date: ISODate) => void;
}) {
  const slots = (inputs.slots ?? []).filter((s) => s.date === date).sort((a, b) => a.start.localeCompare(b.start));
  if (!slots.length) return null;
  const labelOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.label ?? inputs.work.find((w) => w.id === id)?.name ?? id;
  return (
    <div className="flex flex-wrap gap-1" aria-label="Time ranges this day">
      {slots.map((s) => (
        <span key={s.id} className={cn("flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px]", s.kind === "clear" ? "border-zinc-500/50" : !s.tasks?.length ? "border-emerald-500/40" : "border-sky-500/40")}>
          <button type="button" className="hover:text-foreground" title="Edit this time range" onClick={() => onEdit({ date: s.date, start: toMinutes(s.start), end: slotEnd(s), id: s.id })}>
            <span className="tabular-nums text-muted-foreground">
              {s.start}–{s.end}
            </span>{" "}
            {describeSlot(s, labelOf)}
          </button>
          <button
            type="button"
            className="text-muted-foreground hover:text-red-300"
            aria-label={`Take back the time range ${s.start}–${s.end}`}
            title="Take it back: its pins go and the plan returns to normal there"
            onClick={() => {
              update((d) => {
                removeSlot(d, s.id);
                also?.(d, s.date);
              });
              onApplied?.(s.date);
            }}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
