"use client";

import { quickRanges } from "@/core/quick-time";
import { TimeField } from "./pickers";
import { Eraser, PanelRightOpen, Plus, RotateCcw, Target, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, todayISO, type ISODate } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Slot } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { applySlot, divide, freeSlot, minutesOf, removeSlot, slotContents, slotDiff, slotFree, slotSuggestions, type SlotChange, type Suggestion } from "@/core/slots";
import { taskHours } from "@/core/set-time";
import { isProject } from "@/core/projects";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { listAction } from "./lister";
import { cn } from "@/lib/utils";
import { DurationField, uid } from "./fields";
import { TaskList } from "./task-list";
import { ExpandButton, TimeRangeField } from "./time-range-field";
import { useSearchMode } from "./search-mode";
import type { Mutator } from "./use-planner";

export interface SlotRange {
  date: ISODate;
  start: number;
  end: number;
  /** editing this slot: applying replaces it */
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

/**
 * The slot bar (see core/slots.ts): a range you picked, what the plan has in
 * it, and ways to change it: focus on a task, split it between tasks, clear
 * it of work, or free it for other work (moving a block to another time is
 * a drag in the calendar, or Move in Today). Called a "time range" in the
 * app, so it isn't confused with an event's slot. Every change shows what it
 * will do first. A set time or a fixed block inside stays where it is.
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
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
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
}) {
  const { date, start, end } = range;
  const [pending, setPending] = useState<{ text: string[]; diff: SlotChange[]; warn?: string; run: () => void } | null>(null);
  const [split, setSplit] = useState<{ workId: string; label: string; color: string; minutes?: number }[]>([]);
  const [q, setQ] = useState("");
  const [expand, setExpand] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const [project, setProject] = useState("");
  const [mode] = useSearchMode();

  const free = slotFree(inputs, date, start, end, range.id);
  const freeMin = minutesOf(free);
  const here = slotContents(sched, date, start, end);
  const sug = slotSuggestions(inputs, sched, log, date, start, end, Infinity);
  // what to put here instead: the app's task list, that day's tasks first, each part best first
  const ranked = new Map<string, { s: Suggestion; day: boolean; rank: number }>([...sug.day.map((s) => ({ s, day: true })), ...sug.open.map((s) => ({ s, day: false }))].map((x, rank) => [x.s.workId, { ...x, rank }]));
  const projects = inputs.work.filter((w) => isProject(inputs.work, w));
  const rows = taskRows(inputs, sched, log, date, { generated: true })
    .filter((r) => {
      const x = ranked.get(r.w.id);
      if (!x || (project && r.project?.id !== project) || !matches(r, q, mode)) return false;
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
  // what's fixed in the range (a set time, a fixed block): a range can't move it
  const fixedInside = new Map<string, string>();
  for (const w of inputs.work) if (w.setTime?.date === date && w.setTime.start && toMinutes(w.setTime.start) < end && toMinutes(w.setTime.start) + taskHours(w) * 60 > start) fixedInside.set(w.id, "set time");
  for (const l of inputs.locks) if (l.date === date && l.start && !l.slot && toMinutes(l.start) < end && toMinutes(l.start) + l.hours * 60 > start && !fixedInside.has(l.workId)) fixedInside.set(l.workId, "fixed");

  // the preview's buttons go with it: the keys stay in the bar (on its first quick range), so Esc again closes it
  const dropPending = (bar: HTMLElement) => {
    setPending(null);
    bar.querySelector<HTMLElement>('[aria-label="Quick ranges"] button')?.focus();
  };
  const apply = (fn: (d: PlanInput) => void) => {
    update((d) => {
      fn(d);
      also?.(d, date);
    });
    setPending(null);
    setSplit([]);
    onApplied?.(date);
  };
  const slotOf = (kind: Slot["kind"], extra: Partial<Slot> = {}): Slot => ({ id: range.id ?? uid(), date, start: clock(start), end: clock(end), kind, ...extra });

  const pieces = (tasks: { workId: string; minutes?: number }[]) =>
    divide(free, tasks).map((p) => `${labelOf(p.workId)} ${clock(p.start)}–${clock(p.start + p.minutes)}`);

  // before and after, task by task: what's fixed stays; `tasks` share the free time
  const diffOf = (tasks: { workId: string; minutes?: number }[]) => slotDiff(here, [...here.filter((x) => fixedInside.has(x.workId)), ...divide(free, tasks.filter((t) => !fixedInside.has(t.workId)))]);
  const colorOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.color;
  const focus = (s: { workId: string; label: string }) =>
    setPending({
      diff: diffOf([{ workId: s.workId }]),
      text: [`Pin ${s.label} to ${pieces([{ workId: s.workId }]).map((x) => x.replace(`${s.label} `, "")).join(", ")} (${len(freeMin)}).`],
      warn: waitsOf(s.workId) ? `${s.label} waits for ${waitsOf(s.workId)}, which isn't done: it will be pinned before it.` : undefined,
      run: () => apply((d) => applySlot(d, slotOf("focus", { tasks: [{ workId: s.workId }] }), sched)),
    });
  const splitNow = () => {
    const tasks = split.map((x) => ({ workId: x.workId, ...(x.minutes !== undefined && { minutes: x.minutes }) }));
    const waits = split.filter((x) => waitsOf(x.workId)).map((x) => `${x.label} waits for ${waitsOf(x.workId)}`);
    setPending({
      diff: diffOf(tasks),
      text: [`Split: ${pieces(tasks).join(", ")}.`],
      warn: waits.length ? `${waits.join("; ")}, which isn't done: pinned before it.` : undefined,
      run: () => apply((d) => applySlot(d, slotOf("split", { tasks }), sched)),
    });
  };
  const clear = () =>
    setPending({
      diff: diffOf([]),
      text: [`No work ${clock(start)}–${clock(end)}.`, here.filter((x) => !fixedInside.has(x.workId)).length ? "What leaves moves to other times." : "Nothing is planned there now."],
      warn: fixedInside.size ? `${[...fixedInside.keys()].map(labelOf).join(", ")} ${fixedInside.size === 1 ? "is" : "are"} fixed there and stay${fixedInside.size === 1 ? "s" : ""} (it will show as overlapping). Unfix or move ${fixedInside.size === 1 ? "it" : "them"} first to clear them out too.` : undefined,
      run: () => apply((d) => applySlot(d, slotOf("clear"), sched)),
    });
  const freeIt = () =>
    setPending({
      diff: slotDiff(here, []),
      text: [here.length ? "What leaves keeps its other time that day; the rest goes to other days." : "Nothing is planned there now.", `The planner fills ${clock(start)}–${clock(end)} with other work.`],
      run: () => apply((d) => applySlot(d, { ...freeSlot(range.id ?? uid(), date, start, end, sched) }, sched)),
    });
  const inSplit = (id: string) => split.some((x) => x.workId === id);
  const toggleSplit = (s: Suggestion) => setSplit((xs) => (inSplit(s.workId) ? xs.filter((x) => x.workId !== s.workId) : [...xs, { workId: s.workId, label: s.label, color: s.color }]));
  const actions = (r: TaskRow) => {
    const s = ranked.get(r.w.id)!.s;
    const picked = inSplit(s.workId);
    // why it's suggested, when the row's own facts (left, due, short) don't already say it
    const why = s.why === "here now" || s.why.startsWith("same project") || s.why.startsWith("finish it here") ? s.why : null;
    return (
      <>
        {s.waits && (
          <span className="flex items-center gap-1 text-[11px] text-amber-300" title={`Waits for ${s.waits}, which isn't done`}>
            <TriangleAlert className="size-3" /> waits
          </span>
        )}
        {why && <span className="self-center text-[11px] text-sky-300/80">{why}</span>}
        {onOpenTask && (
          <Button size="icon-xs" variant="ghost" aria-label={`Open ${s.label}`} title="Open the task" onClick={() => onOpenTask(s.workId)}>
            <PanelRightOpen />
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => focus(s)} title={`Spend the whole range on ${s.label}`}>
          <Target /> Focus
        </Button>
        <Button size="xs" variant="ghost" aria-label={picked ? `Take ${s.label} out of the split` : `Add ${s.label} to the split`} title="Add to a split" className={picked ? "text-sky-300" : ""} onClick={() => toggleSplit(s)}>
          <Plus /> {picked ? "In split" : "Split"}
        </Button>
      </>
    );
  };

  return (
    <div
      className={cn("flex flex-col gap-2 text-xs", docked ? "h-full min-h-0" : "rounded-lg border border-sky-500/40 bg-sky-500/5 p-2.5")}
      aria-label="Time range"
      onKeyDown={(e) => {
        // Esc: the preview goes first, then the range. Down from the summary and its buttons goes to the task search
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          if (pending) dropPending(e.currentTarget);
          else onClose();
        } else if (listAction(e) === "list-down" && (e.target as HTMLElement).tagName === "BUTTON" && (e.target as HTMLElement).closest("[data-summary]")) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.querySelector<HTMLInputElement>('input[placeholder="Find a task to put here"]')?.focus();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2" data-summary>
        <span className="font-medium text-foreground">{range.id ? "Edit time range" : "Time range"}</span>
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
        {quickRanges(date === todayISO(), 0).map((q) => (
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

      {/* what's there now */}
      <div className="flex flex-col gap-0.5">
        {here.length === 0 ? (
          <span className="text-muted-foreground">Nothing planned here now.</span>
        ) : (
          here.map((x) => (
            <div key={x.workId} className="flex flex-col">
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} />
                <span className="min-w-0 flex-1 truncate">
                  {x.label} <span className="text-muted-foreground">{len(x.minutes)}</span>
                </span>
                {fixedInside.has(x.workId) && <span className="text-[10px] text-muted-foreground">{fixedInside.get(x.workId)}</span>}
              </div>
            </div>
          ))
        )}
      </div>

      {/* what to do with the whole range */}
      <div className="flex flex-wrap items-center gap-1" data-summary>
        <Button size="xs" variant="outline" onClick={clear} title="No work in this time; what's there moves elsewhere">
          <Eraser /> Clear
        </Button>
        <Button size="xs" variant="outline" onClick={freeIt} title="Skip what's there and let the planner fill this time with other tasks">
          <RotateCcw /> Free &amp; refill
        </Button>
      </div>

      {/* split tray */}
      {split.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded border border-border/70 p-1.5">
          <span className="text-muted-foreground">Split:</span>
          {split.map((x, i) => (
            <span key={x.workId} className="flex items-center gap-1">
              <span className="size-2 rounded-full" style={{ background: x.color }} />
              <span className="max-w-32 truncate">{x.label}</span>
              <DurationField
                unit="m"
                className="w-16"
                value={x.minutes ?? 0}
                presets={[]}
                placeholder="even"
                aria-label={`Minutes for ${x.label}`}
                onChange={(m) => setSplit((xs) => xs.map((y, k) => (k === i ? { ...y, minutes: m > 0 ? m : undefined } : y)))}
              />
            </span>
          ))}
          <Button size="xs" onClick={splitNow} disabled={split.length < 1}>
            <Target /> {split.length === 1 ? "Focus" : `Split between ${split.length}`}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setSplit([])}>
            Clear
          </Button>
        </div>
      )}

      {/* what a change will do, before it's done */}
      {pending && (
        <div className="flex flex-col gap-1 rounded border border-foreground/30 bg-background/60 p-1.5" aria-label="Slot preview">
          {pending.diff.length > 0 && (
            <ul className="flex flex-col" aria-label="Before and after">
              {pending.diff.map((c) => {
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
          {pending.text.map((t) => (
            <span key={t} className="text-muted-foreground">
              {t}
            </span>
          ))}
          {pending.warn && (
            <span className="flex items-center gap-1 text-amber-300">
              <TriangleAlert className="size-3" /> {pending.warn}
            </span>
          )}
          <div className="flex gap-1">
            {/* the keys land here: Enter applies, Esc drops the preview */}
            <Button size="xs" autoFocus onClick={pending.run}>
              Apply
            </Button>
            <Button size="xs" variant="ghost" onClick={(e) => dropPending(e.currentTarget.closest<HTMLElement>('[aria-label="Time range"]')!)}>
              Cancel
            </Button>
          </div>
        </div>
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
        onPick={(r) => focus(ranked.get(r.w.id)!.s)}
        // what's in the range now shows selected, until a split is being put together
        selected={(r) => (split.length ? inSplit(r.w.id) : here.some((x) => x.workId === r.w.id))}
        actions={actions}
      />
      </div>
      <span className="-mt-1 text-[11px] text-muted-foreground">Click a task (or ↑↓ and Enter) to focus the range on it; Split to share the range between several.</span>

    </div>
  );
}

/** "Focus: Gizmo", "Split: A, B", "Cleared", "Freed (skips A)". */
export function describeSlot(s: Slot, labelOf: (id: string) => string): string {
  if (s.kind === "focus") return `Focus: ${(s.tasks ?? []).map((t) => labelOf(t.workId)).join(", ")}`;
  if (s.kind === "split") return `Split: ${(s.tasks ?? []).map((t) => labelOf(t.workId)).join(", ")}`;
  if (s.kind === "clear") return "Cleared";
  return `Freed${s.skip?.length ? ` (skips ${s.skip.map((k) => labelOf(k.workId)).join(", ")})` : ""}`;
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
        <span key={s.id} className={cn("flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px]", s.kind === "clear" ? "border-zinc-500/50" : s.kind === "free" ? "border-emerald-500/40" : "border-sky-500/40")}>
          <button type="button" className="hover:text-foreground" title="Edit this time range" onClick={() => onEdit({ date: s.date, start: toMinutes(s.start), end: toMinutes(s.end), id: s.id })}>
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
