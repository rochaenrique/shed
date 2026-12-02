"use client";

import { ArrowLeftRight, Eraser, Plus, RotateCcw, Search, Target, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, type ISODate } from "@/core/dates";
import { toClock, toMinutes } from "@/core/events";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput, Slot } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { applySlot, divide, freeSlot, minutesOf, otherTimes, removeSlot, slotContents, slotFree, slotSuggestions, swapSlots, type Suggestion } from "@/core/slots";
import { cn } from "@/lib/utils";
import { DurationField, uid } from "./fields";
import type { Mutator } from "./use-planner";

export interface SlotRange {
  date: ISODate;
  start: number;
  end: number;
  /** editing this slot: applying replaces it */
  id?: string;
}

const clock = (m: number) => toClock(m);
const len = (m: number) => fmtH(m / 60);

/**
 * The slot bar (see core/slots.ts): a range you picked, what the plan has in
 * it, and ways to change it: focus on a task, split it between tasks, clear
 * it of work, free it for other work, swap it with another time, or move
 * one of its tasks to another time. Every change shows what it will do first.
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
}) {
  const { date, start, end } = range;
  const [pending, setPending] = useState<{ text: string[]; warn?: string; run: () => void } | null>(null);
  const [split, setSplit] = useState<{ workId: string; label: string; color: string; minutes?: number }[]>([]);
  const [q, setQ] = useState("");
  const [swapDate, setSwapDate] = useState(() => addDays(date, 1));
  const [another, setAnother] = useState<string | null>(null);

  const free = slotFree(inputs, date, start, end, range.id);
  const freeMin = minutesOf(free);
  const here = slotContents(sched, date, start, end);
  const sug = slotSuggestions(inputs, sched, log, date, start, end, q.trim() ? 200 : 6);
  const match = (s: Suggestion) => !q.trim() || s.label.toLowerCase().includes(q.trim().toLowerCase());
  const lists = { day: sug.day.filter(match).slice(0, 6), open: sug.open.filter(match).slice(0, 6) };
  const labelOf = (id: string) => sched?.buckets.find((b) => b.id === id)?.label ?? inputs.work.find((w) => w.id === id)?.name ?? id;
  const waitsOf = (id: string) => [...sug.day, ...sug.open].find((s) => s.workId === id)?.waits;
  const moved = (keep: string[] = []) => here.filter((x) => !keep.includes(x.workId)).map((x) => `${x.label} ${len(x.minutes)}`);

  const apply = (fn: (d: PlanInput) => void) => {
    update((d) => {
      fn(d);
      also?.(d, date);
    });
    setPending(null);
    setSplit([]);
    setAnother(null);
    onApplied?.(date);
  };
  const slotOf = (kind: Slot["kind"], extra: Partial<Slot> = {}): Slot => ({ id: range.id ?? uid(), date, start: clock(start), end: clock(end), kind, ...extra });

  const pieces = (tasks: { workId: string; minutes?: number }[]) =>
    divide(free, tasks).map((p) => `${labelOf(p.workId)} ${clock(p.start)}–${clock(p.start + p.minutes)}`);

  const focus = (s: { workId: string; label: string }) =>
    setPending({
      text: [`Pin ${s.label} to ${pieces([{ workId: s.workId }]).map((x) => x.replace(`${s.label} `, "")).join(", ")} (${len(freeMin)}).`, ...(moved([s.workId]).length ? [`Moves elsewhere: ${moved([s.workId]).join(", ")}.`] : [])],
      warn: waitsOf(s.workId) ? `${s.label} waits for ${waitsOf(s.workId)}, which isn't done: it will be pinned before it.` : undefined,
      run: () => apply((d) => applySlot(d, slotOf("focus", { tasks: [{ workId: s.workId }] }), sched)),
    });
  const splitNow = () => {
    const tasks = split.map((x) => ({ workId: x.workId, ...(x.minutes !== undefined && { minutes: x.minutes }) }));
    const waits = split.filter((x) => waitsOf(x.workId)).map((x) => `${x.label} waits for ${waitsOf(x.workId)}`);
    setPending({
      text: [`Split: ${pieces(tasks).join(", ")}.`, ...(moved(split.map((x) => x.workId)).length ? [`Moves elsewhere: ${moved(split.map((x) => x.workId)).join(", ")}.`] : [])],
      warn: waits.length ? `${waits.join("; ")}, which isn't done: pinned before it.` : undefined,
      run: () => apply((d) => applySlot(d, slotOf("split", { tasks }), sched)),
    });
  };
  const clear = () =>
    setPending({
      text: [`No work ${clock(start)}–${clock(end)}.`, here.length ? `The planner moves ${moved().join(", ")} to other times.` : "Nothing is planned there now."],
      run: () => apply((d) => applySlot(d, slotOf("clear"), sched)),
    });
  const freeIt = () =>
    setPending({
      text: [here.length ? `Skip ${moved().join(", ")} here (they keep their other time that day; the rest goes to other days).` : "Nothing is planned there now.", `The planner fills ${clock(start)}–${clock(end)} with other work.`],
      run: () => apply((d) => applySlot(d, { ...freeSlot(range.id ?? uid(), date, start, end, sched) }, sched)),
    });
  const swap = () => {
    const there = slotContents(sched, swapDate, start, end);
    setPending({
      text: [
        `${here.length ? moved().join(", ") : "Nothing"} → ${formatShort(swapDate)} ${clock(start)}–${clock(end)}.`,
        `${there.length ? there.map((x) => `${x.label} ${len(x.minutes)}`).join(", ") : "Nothing"} → here.`,
      ],
      run: () =>
        apply((d) => {
          if (range.id) removeSlot(d, range.id);
          swapSlots(d, sched, { date, start, end }, { date: swapDate, start, end }, uid);
        }),
    });
  };
  const moveTo = (workId: string, minutes: number, o: { date: ISODate; start: number; end: number; swapWith?: string }) =>
    setPending({
      text: [`${labelOf(workId)} ${len(minutes)} → ${formatShort(o.date)} ${clock(o.start)}–${clock(o.end)}${o.swapWith ? ` (in place of ${o.swapWith}, which the planner moves)` : ""}.`, `Its time here goes to other work.`],
      run: () =>
        apply((d) => {
          applySlot(d, { id: uid(), date: o.date, start: clock(o.start), end: clock(o.end), kind: "focus", tasks: [{ workId, minutes }] }, sched);
          applySlot(d, freeSlot(uid(), date, start, end, sched, [workId]), sched);
        }),
    });

  const row = (s: Suggestion) => {
    const picked = split.some((x) => x.workId === s.workId);
    return (
      <li key={s.workId} className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-muted/40">
        <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
        <span className="min-w-0 flex-1 truncate" title={s.label}>
          {s.label}
        </span>
        {s.waits && <TriangleAlert className="size-3 shrink-0 text-amber-300" aria-label={`waits for ${s.waits}`} />}
        <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">{s.why}</span>
        <Button size="xs" variant="ghost" onClick={() => focus(s)} title={`Spend the whole slot on ${s.label}`}>
          Focus
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={picked ? `Take ${s.label} out of the split` : `Add ${s.label} to the split`}
          title="Add to a split"
          className={picked ? "text-sky-300" : ""}
          onClick={() => setSplit((xs) => (picked ? xs.filter((x) => x.workId !== s.workId) : [...xs, { workId: s.workId, label: s.label, color: s.color }]))}
        >
          <Plus />
        </Button>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-sky-500/40 bg-sky-500/5 p-2.5 text-xs" aria-label="Slot">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{range.id ? "Edit slot" : "Slot"}</span>
        <span className="text-muted-foreground">{formatShort(date)}</span>
        <input type="time" step={900} value={clock(start)} onChange={(e) => e.target.value && onRange({ ...range, start: Math.min(toMinutes(e.target.value), end - 15) })} className="h-6 rounded border border-border bg-transparent px-1" aria-label="Slot start" />
        –
        <input type="time" step={900} value={clock(end)} onChange={(e) => e.target.value && onRange({ ...range, end: Math.max(toMinutes(e.target.value), start + 15) })} className="h-6 rounded border border-border bg-transparent px-1" aria-label="Slot end" />
        <span className="text-muted-foreground">{len(freeMin)} free{freeMin < end - start ? " (around events)" : ""}</span>
        <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Close the slot" onClick={onClose}>
          <X />
        </Button>
      </div>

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
                <Button size="xs" variant="ghost" onClick={() => setAnother(another === x.workId ? null : x.workId)} title="Do this at another time and use this time for something else">
                  Another time
                </Button>
              </div>
              {another === x.workId && (
                <div className="ml-4 flex flex-wrap gap-1 py-0.5">
                  {otherTimes(inputs, sched, x.workId, x.minutes, date, end).map((o) => (
                    <Button key={`${o.date}${o.start}`} size="xs" variant="outline" onClick={() => moveTo(x.workId, x.minutes, o)} title={o.swapWith ? `Takes ${o.swapWith}'s place; the planner moves it` : "Free time in the plan"}>
                      {formatShort(o.date)} {clock(o.start)}
                      {o.swapWith ? ` ⇄ ${o.swapWith}` : ""}
                    </Button>
                  ))}
                  {otherTimes(inputs, sched, x.workId, x.minutes, date, end).length === 0 && <span className="text-muted-foreground">No other time before its deadline.</span>}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* what to do with the whole slot */}
      <div className="flex flex-wrap items-center gap-1">
        <Button size="xs" variant="outline" onClick={clear} title="No work in this time; what's there moves elsewhere">
          <Eraser /> Clear
        </Button>
        <Button size="xs" variant="outline" onClick={freeIt} title="Skip what's there and let the planner fill this time with other tasks">
          <RotateCcw /> Free &amp; refill
        </Button>
        <span className="ml-2 flex items-center gap-1">
          <Button size="xs" variant="outline" onClick={swap} title="Trade this time's tasks with the same time on another day">
            <ArrowLeftRight /> Swap with
          </Button>
          <input type="date" value={swapDate} min={inputs.horizon.start} max={inputs.horizon.end} onChange={(e) => e.target.value && setSwapDate(e.target.value)} className="h-6 rounded border border-border bg-transparent px-1" aria-label="Swap with the same time on" />
        </span>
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

      {/* what to do instead */}
      <div className="flex items-center gap-1 rounded border border-border/70 px-1.5">
        <Search className="size-3 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a task to put here" className="h-7 flex-1 bg-transparent outline-none" aria-label="Find a task for the slot" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <section aria-label="Planned that day">
          <h4 className="mb-0.5 text-[11px] font-medium text-muted-foreground uppercase">{formatShort(date)}&apos;s tasks</h4>
          <ul className="flex flex-col">{lists.day.length ? lists.day.map(row) : <li className="text-muted-foreground">None.</li>}</ul>
        </section>
        <section aria-label="Every open task">
          <h4 className="mb-0.5 text-[11px] font-medium text-muted-foreground uppercase">Every open task</h4>
          <ul className="flex flex-col">{lists.open.length ? lists.open.map(row) : <li className="text-muted-foreground">None.</li>}</ul>
        </section>
      </div>

      {/* what a change will do, before it's done */}
      {pending && (
        <div className="flex flex-col gap-1 rounded border border-foreground/30 bg-background/60 p-1.5" aria-label="Slot preview">
          {pending.text.map((t) => (
            <span key={t}>{t}</span>
          ))}
          {pending.warn && (
            <span className="flex items-center gap-1 text-amber-300">
              <TriangleAlert className="size-3" /> {pending.warn}
            </span>
          )}
          <div className="flex gap-1">
            <Button size="xs" onClick={pending.run}>
              Apply
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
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
    <div className="flex flex-wrap gap-1" aria-label="Slots this day">
      {slots.map((s) => (
        <span key={s.id} className={cn("flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", s.kind === "clear" ? "border-zinc-500/50" : s.kind === "free" ? "border-emerald-500/40" : "border-sky-500/40")}>
          <button type="button" className="hover:text-foreground" title="Edit this slot" onClick={() => onEdit({ date: s.date, start: toMinutes(s.start), end: toMinutes(s.end), id: s.id })}>
            <span className="tabular-nums text-muted-foreground">
              {s.start}–{s.end}
            </span>{" "}
            {describeSlot(s, labelOf)}
          </button>
          <button
            type="button"
            className="text-muted-foreground hover:text-red-300"
            aria-label={`Take back the slot ${s.start}–${s.end}`}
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
