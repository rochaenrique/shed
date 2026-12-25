"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { actionOf, useKeymap } from "./keymap";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, WEEKDAY_SHORT, weekStart } from "@/core/dates";
import { categoryColor } from "@/core/categories";
import { changeNote, occurrenceLabel, withCommutes, toClock } from "@/core/events";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import type { Mutator } from "./use-planner";
import type { LogEntry } from "@/core/log";
import { todayISO } from "@/core/dates";
import { SlotBar, SlotChips, type SlotRange } from "./slot-bar";
import { useNow } from "./use-now";
import { fixBlock } from "@/core/fixed";
import { hasRoutines, weekRoutines } from "@/core/routines";
import { weekLists } from "@/logic/week";
import { selectTask } from "./selection";

const HOUR_PX = 36;
const SNAP_MIN = 15;

interface Drag {
  bucketIndex: number;
  fromDate: string;
  fromStart: number;
  duration: number;
  pinned: boolean;
  /** pointer offset inside the block, minutes */
  grab: number;
  date: string;
  start: number;
}

/**
 * Week calendar at clock times (TODO P1): events, planned blocks, free time.
 * Dragging a planned block pins it at that day and time (a timed pin, TODO 23);
 * the rest of the plan works around it. Events are edited in Schedule.
 */
export function WeekView({
  inputs,
  sched,
  log,
  update,
  resolve,
  focusDate,
  onSelectDay,
  onOpenTask,
  highlight,
}: {
  inputs: PlanInput;
  sched: Schedule;
  log: LogEntry[];
  update: (m: Mutator, key?: string) => void;
  resolve: () => void;
  focusDate: string | null;
  onSelectDay: (d: string) => void;
  /** a click on a planned block (not a drag): edit its task */
  onOpenTask?: (workId: string) => void;
  /** a task whose blocks stand out (from "where it ended up") */
  highlight?: string | null;
}) {
  const first = weekStart(sched.days[0]?.date ?? inputs.horizon.start);
  // opens on this week (today's), unless a day was asked for; on the plan's first week when today is outside it
  const [week, setWeek] = useState(() => {
    const now = todayISO();
    return weekStart(focusDate ?? (now >= inputs.horizon.start && now <= inputs.horizon.end ? now : first));
  });
  // another day asked for (a task's "where it ended up"): go to its week
  const [shownFocus, setShownFocus] = useState(focusDate);
  if (focusDate !== shownFocus) {
    setShownFocus(focusDate);
    if (focusDate) setWeek(weekStart(focusDate));
  }
  const [drag, setDrag] = useState<Drag | null>(null);
  // dragging on empty time chooses a slot: a range to change (see SlotBar)
  const [range, setRange] = useState<{ date: string; a: number; b: number } | null>(null);
  const [slot, setSlot] = useState<SlotRange | null>(null);
  const today = todayISO();
  const nowMin = useNow();
  const slotAlso = (d: PlanInput, day: string) => {
    if (day === today) d.replanFrom = today;
  };
  const slotApplied = (day: string) => {
    if (day === today) resolve();
    setSlot(null);
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const dayOf = new Map(sched.days.map((d) => [d.date, d]));
  const eventsOf = new Map(dates.map((d) => [d, withCommutes(inputs, d)]));

  // visible hours: everything in the week, at least 08–20
  const marks = dates.flatMap((d) => [
    ...(dayOf.get(d)?.windows.flat() ?? []),
    ...(eventsOf.get(d) ?? []).flatMap((e) => [e.start - e.before, e.end + e.after]),
    ...(dayOf.get(d)?.sessions.flatMap((s) => [s.start * 60, (s.start + s.duration) * 60]) ?? []),
  ]);
  const top = Math.min(8, Math.floor(Math.min(...marks, 8 * 60) / 60));
  const bottom = Math.max(20, Math.ceil(Math.max(...marks, 20 * 60) / 60));
  const y = (min: number) => ((min - top * 60) / 60) * HOUR_PX;
  // the day header grows by a line per marker; the hour labels follow
  // List days have no clock times: their tasks are listed over the hours, in their order
  const lists = weekLists(inputs, sched, log, week);
  const LIST_ROW = 18;
  const listH = lists.size ? 20 + LIST_ROW * Math.max(0, ...[...lists.values()].map((l) => l.rows.length)) : 0;
  const headH = 24 + 14 * Math.max(0, ...dates.map((d) => inputs.markers.filter((m) => m.date === d).length + (dayOf.get(d)?.tz ? 1 : 0))) + listH;

  const pointToSlot = (clientX: number, clientY: number, grab: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(6, Math.floor(((clientX - r.left) / r.width) * 7)));
    const min = top * 60 + ((clientY - r.top) / HOUR_PX) * 60 - grab;
    return { date: dates[col], start: Math.max(0, Math.min(24 * 60, Math.round(min / SNAP_MIN) * SNAP_MIN)) };
  };

  /**
   * A drag moves the block: it is pinned at its new day and time, and the
   * item's hours on the days involved are fixed to what they show now, so the
   * solver doesn't put the moved time back where it came from.
   */
  const pin = (d: Drag) =>
    update((p) =>
      fixBlock(
        p,
        sched,
        { workId: sched.buckets[d.bucketIndex].id, date: d.date, start: toClock(d.start), hours: d.duration, ...(d.pinned || d.date !== d.fromDate || d.start !== d.fromStart ? { from: { date: d.fromDate, start: toClock(d.fromStart) } } : {}) },
        today,
      ),
    );
  // a block moved to or from today re-plans the rest of today, like any change to today
  const pinAndResolve = (d: Drag) => {
    pin(d);
    if (d.date === today || d.fromDate === today) resolve();
  };

  const inPlan = (d: string) => d >= inputs.horizon.start && d <= inputs.horizon.end;

  // the keyboard (keymap scope "grid"): the week's blocks are one Tab stop; arrows go between them (up and down in
  // time order, sideways to the nearest on the next day); Alt+arrows move an outline 15 minutes or a day;
  // Enter places it there (as a drop does) or opens the task; Esc puts it back
  const blocks = dates.flatMap((d) => (dayOf.get(d)?.sessions ?? []).map((s) => ({ d, s, key: `${d}|${s.bucketIndex}|${s.start}` })));
  const [kbBlock, setKbBlock] = useState<string | null>(null);
  const km = useKeymap();
  // a time range by keys (the drag on empty time): from a block's start, or the empty week's cursor;
  // Shift+up/down stretch it 15 minutes, Enter opens it as a slot, Esc drops it
  const [kbSpan, setKbSpan] = useState<{ date: string; a0: number; m: number } | null>(null);
  const spanOf = (k: { a0: number; m: number }) => ({ start: Math.min(k.a0, k.m), end: Math.max(k.a0, k.m) + SNAP_MIN });
  const clampMin = (x: number) => Math.max(0, Math.min(24 * 60 - SNAP_MIN, x));
  /** the range keys, shared by a block and the empty week; true when the key was one */
  const onSpanKey = (a: string, base: { date: string; at: number } | null): boolean => {
    if (a === "grid-extend-up" || a === "grid-extend-down") {
      const k = kbSpan ?? (base && { date: base.date, a0: base.at, m: base.at });
      if (!k) return false;
      setKbSpan({ ...k, m: clampMin(k.m + (a === "grid-extend-up" ? -SNAP_MIN : SNAP_MIN)) });
      return true;
    }
    if (a === "grid-apply" && kbSpan && kbSpan.a0 !== kbSpan.m) {
      setSlot({ date: kbSpan.date, ...spanOf(kbSpan) });
      setKbSpan(null);
      return true;
    }
    if (a === "grid-cancel" && kbSpan && kbSpan.a0 !== kbSpan.m) {
      setKbSpan(null);
      return true;
    }
    return false;
  };
  // a week with no blocks: the grid itself is the Tab stop, with a time cursor
  const firstDay = dates.find(inPlan) ?? dates[0];
  const onEmptyKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const a = actionOf(e.nativeEvent, "grid");
    if (!a) return;
    const k = kbSpan ?? { date: firstDay, a0: 9 * 60, m: 9 * 60 };
    if (a === "grid-up" || a === "grid-down") {
      const m = clampMin(k.m + (a === "grid-up" ? -SNAP_MIN : SNAP_MIN));
      setKbSpan({ date: k.date, a0: m, m });
    } else if (a === "grid-left" || a === "grid-right") {
      const day = addDays(k.date, a === "grid-left" ? -1 : 1);
      if (dates.includes(day) && inPlan(day)) setKbSpan({ ...k, date: day });
    } else if (a === "grid-apply" && k.a0 === k.m) setSlot({ date: k.date, start: k.m, end: k.m + 60 });
    else if (!onSpanKey(a, { date: k.date, at: k.m })) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const curKey = blocks.some((b) => b.key === kbBlock) ? kbBlock! : (blocks[0]?.key ?? null);
  const focusBlock = (key: string) => {
    setKbBlock(key);
    // a placed block comes back with the next plan: wait for it a little
    const go = (tries: number) => {
      const el = document.querySelector<HTMLElement>(`[data-block-key="${CSS.escape(key)}"]`);
      if (el) el.focus();
      else if (tries > 0) setTimeout(() => go(tries - 1), 100);
    };
    requestAnimationFrame(() => go(30));
  };
  const onBlockKey = (e: React.KeyboardEvent, i: number) => {
    const a = actionOf(e.nativeEvent, "grid");
    if (!a) return;
    const me = blocks[i];
    const near = (dir: -1 | 1) => {
      const day = addDays(me.d, dir);
      const there = blocks.filter((b) => b.d === day);
      return there.sort((x, y) => Math.abs(x.s.start - me.s.start) - Math.abs(y.s.start - me.s.start))[0];
    };
    if (!drag && onSpanKey(a, { date: me.d, at: Math.round((me.s.start * 60) / SNAP_MIN) * SNAP_MIN })) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // any other key ends a range by keys
    if (kbSpan) setKbSpan(null);
    const mine = drag && drag.fromDate === me.d && drag.bucketIndex === me.s.bucketIndex && Math.abs(drag.fromStart - me.s.start * 60) < 1 ? drag : null;
    const base: Drag = mine ?? { bucketIndex: me.s.bucketIndex, fromDate: me.d, fromStart: me.s.start * 60, duration: me.s.duration, pinned: !!me.s.pinned, grab: 0, date: me.d, start: me.s.start * 60 };
    if (a === "grid-up" || a === "grid-down") {
      const next = blocks[i + (a === "grid-up" ? -1 : 1)];
      if (next) focusBlock(next.key);
    } else if (a === "grid-left" || a === "grid-right") {
      const next = near(a === "grid-left" ? -1 : 1);
      if (next) focusBlock(next.key);
    } else if (a.startsWith("grid-move-")) {
      const dir = a.slice(10);
      const day = dir === "left" ? addDays(base.date, -1) : dir === "right" ? addDays(base.date, 1) : base.date;
      if (!dates.includes(day) || !inPlan(day)) return e.preventDefault();
      const start = Math.max(0, Math.min(24 * 60 - base.duration * 60, base.start + (dir === "up" ? -SNAP_MIN : dir === "down" ? SNAP_MIN : 0)));
      setDrag({ ...base, date: day, start });
    } else if (a === "grid-apply") {
      if (mine && (mine.date !== mine.fromDate || mine.start !== Math.round(mine.fromStart))) {
        pinAndResolve(mine);
        setDrag(null);
        focusBlock(`${mine.date}|${mine.bucketIndex}|${mine.start / 60}`);
      } else {
        setDrag(null);
        onOpenTask?.(sched.buckets[me.s.bucketIndex].id);
      }
    } else if (a === "grid-cancel" && mine) setDrag(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="flex flex-col gap-2 overflow-x-auto" data-testid="week-view">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}>
          <ChevronLeft />
        </Button>
        <span className="text-sm tabular-nums">
          {formatShort(week)} – {formatShort(addDays(week, 6))}
        </span>
        {/* which routine the week follows: "this week: Brazil, Family" */}
        {hasRoutines(inputs) && (
          <span className="text-xs text-muted-foreground" data-testid="week-routines">
            this week: <span className="text-foreground">{weekRoutines(inputs, dates).join(", ")}</span>
          </span>
        )}
        <Button size="icon-sm" variant="ghost" aria-label="Next week" onClick={() => setWeek((w) => addDays(w, 7))}>
          <ChevronRight />
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          Drag a planned block to pin it at a time · drag on empty time to choose a slot ({km.text("grid-extend-down")} from a block, then {km.text("grid-apply")}).
        </span>
      </div>
      {dates.map((d) => (
        <SlotChips key={d} inputs={inputs} sched={sched} date={d} update={update} onEdit={setSlot} also={slotAlso} onApplied={slotApplied} />
      ))}
      {slot && (
        <SlotBar inputs={inputs} sched={sched} log={log} update={update} range={slot} onRange={setSlot} onClose={() => setSlot(null)} also={slotAlso} onApplied={slotApplied} onOpenTask={onOpenTask} />
      )}

      {/* on a phone the week scrolls sideways instead of squeezing seven columns into 375px */}
      <div className="flex min-w-[36rem] select-none">
        {/* hour labels */}
        <div className="relative w-10 shrink-0" style={{ height: (bottom - top) * HOUR_PX + headH }}>
          {Array.from({ length: bottom - top + 1 }, (_, i) => (
            <span key={i} className="absolute right-1 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: headH + i * HOUR_PX }}>
              {String(top + i).padStart(2, "0")}:00
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="grid grid-cols-7 items-start text-center text-xs" style={{ height: headH - listH }}>
            {dates.map((d, i) => (
              <button
                key={d}
                type="button"
                onClick={() => inPlan(d) && onSelectDay(d)}
                aria-current={d === today ? "date" : undefined}
                className={cn("truncate hover:text-foreground", d === today ? "font-semibold text-foreground" : inPlan(d) ? "text-muted-foreground" : "text-muted-foreground/40")}
              >
                {d === today && <span className="mr-1 rounded bg-red-400/90 px-1 text-[10px] font-medium text-black">Today</span>}
                {WEEKDAY_SHORT[i]} {Number(d.slice(8))}
                {dayOf.get(d) ? <span className="ml-1 text-[10px] text-muted-foreground/70">{fmtH(dayOf.get(d)!.allocated)}</span> : null}
                {dayOf.get(d)?.tz && (
                  <span className="block truncate text-[10px] text-sky-300" title={`Times this day are in ${dayOf.get(d)!.tz}`}>
                    {dayOf.get(d)!.tz!.split("/").pop()!.replace(/_/g, " ")} time
                  </span>
                )}
                {inputs.markers
                  .filter((m) => m.date === d)
                  .map((m) => (
                    <span key={m.id} className={cn("block truncate text-[10px]", m.kind === "deadline" || m.kind === "exam" ? "text-red-300" : "text-muted-foreground")} title={`${m.title}${m.time ? ` ${m.time}` : ""}`}>
                      ⚑ {m.title}
                    </span>
                  ))}
              </button>
            ))}
          </div>
          {lists.size > 0 && (
            <div className="grid grid-cols-7 items-start border-l border-border/60 text-[10px]" style={{ height: listH }} data-testid="week-lists">
              {dates.map((d) => {
                const l = lists.get(d);
                return (
                  <ol key={d} className={cn("h-full min-w-0 border-r border-border/60 px-0.5", l && "bg-sky-400/[0.04]")} aria-label={l && `${formatShort(d)}, List day`} data-keylist={l ? true : undefined}>
                    {l && <li className="truncate text-center leading-5 text-muted-foreground" title={`A List day of ${l.hours}: an order, no clock times`}>List day</li>}
                    {l?.rows.map((r) => (
                      <li key={`${r.workId}${r.done}`} style={{ height: LIST_ROW }}>
                        <button
                          type="button"
                          data-task={r.workId}
                          onFocus={() => selectTask(r.workId)}
                          onClick={() => onOpenTask?.(r.workId)}
                          title={`${r.label} · ${r.hours}${r.done ? " done" : ""}`}
                          className={cn("flex w-full items-center gap-1 rounded-sm px-1 text-left leading-4 text-black/80 outline-none hover:brightness-110 focus-visible:ring-1 focus-visible:ring-sky-300", r.done && "opacity-45")}
                          style={{ background: r.color }}
                        >
                          <span className={cn("min-w-0 flex-1 truncate", r.done && "line-through")}>{r.name}</span>
                          <span className="shrink-0 tabular-nums">{r.hours}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                );
              })}
            </div>
          )}
          <div
            ref={gridRef}
            className="relative grid grid-cols-7 border-t border-l border-border/60 outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60"
            style={{ height: (bottom - top) * HOUR_PX }}
            {...(blocks.length === 0 && { tabIndex: 0, role: "grid", "aria-label": "Week calendar", onKeyDown: onEmptyKey, onFocus: (e: React.FocusEvent) => e.target === e.currentTarget && !kbSpan && setKbSpan({ date: firstDay, a0: 9 * 60, m: 9 * 60 }) })}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKbSpan(null);
            }}
            onPointerDown={(e) => {
              if (drag || e.button !== 0) return;
              const p = pointToSlot(e.clientX, e.clientY, 0);
              if (!inPlan(p.date)) return;
              setRange({ date: p.date, a: p.start, b: p.start + SNAP_MIN });
            }}
            onPointerMove={(e) => {
              if (range && !drag) {
                const p = pointToSlot(e.clientX, e.clientY, 0);
                const b = Math.max(range.a + SNAP_MIN, p.start);
                if (b !== range.b) setRange({ ...range, b });
                return;
              }
              if (!drag) return;
              const slot = pointToSlot(e.clientX, e.clientY, drag.grab);
              if (slot.date !== drag.date || slot.start !== drag.start) setDrag({ ...drag, ...slot });
            }}
            onPointerUp={() => {
              if (range && !drag) {
                if (range.b - range.a >= 30) setSlot({ date: range.date, start: range.a, end: range.b });
                setRange(null);
                return;
              }
              if (!drag) return;
              const moved = drag.date !== drag.fromDate || drag.start !== Math.round(drag.fromStart);
              if (moved && inPlan(drag.date)) pinAndResolve(drag);
              else if (!moved) onOpenTask?.(sched.buckets[drag.bucketIndex].id);
              setDrag(null);
            }}
            onPointerLeave={() => {
              setDrag(null);
              setRange(null);
            }}
          >
            {Array.from({ length: bottom - top }, (_, i) => (
              <div key={i} className="pointer-events-none absolute inset-x-0 border-t border-border/30" style={{ top: i * HOUR_PX }} />
            ))}
            {dates.map((d) => {
              const day = dayOf.get(d);
              return (
                <div key={d} className={cn("relative border-r border-border/60", !inPlan(d) && "bg-muted/10", d === today && "bg-red-400/[0.04]")}>
                  {day?.windows.map(([a, b], i) => (
                    <div key={`w${i}`} className="absolute inset-x-0 bg-muted/40" style={{ top: y(a), height: y(b) - y(a) }} />
                  ))}
                  {(eventsOf.get(d) ?? []).map((e, i) => (
                    <div key={`e${i}`} className="absolute inset-x-0.5" style={{ top: y(e.start - e.before), height: y(e.end + e.after) - y(e.start - e.before) }}>
                      <div className="absolute inset-0 rounded-sm opacity-25" style={{ background: categoryColor(e.category) }} />
                      <div
                        className="absolute inset-x-0 overflow-hidden rounded-sm px-1 text-[10px] leading-tight text-black/80"
                        style={{ top: y(e.start) - y(e.start - e.before), height: y(e.end) - y(e.start), background: categoryColor(e.category) }}
                        title={`${e.title} ${occurrenceLabel(e)}${changeNote(inputs.events, e) ? ` · ${changeNote(inputs.events, e)!.detail}` : ""}`}
                      >
                        {e.title}
                        {e.change && <span className="font-medium"> · {e.change}</span>}
                      </div>
                    </div>
                  ))}
                  {day?.sessions.map((s, i) => {
                    const b = sched.buckets[s.bucketIndex];
                    const key = `${d}|${s.bucketIndex}|${s.start}`;
                    const at = blocks.findIndex((x) => x.key === key);
                    const dragging = drag && drag.fromDate === d && drag.bucketIndex === s.bucketIndex && Math.abs(drag.fromStart - s.start * 60) < 1;
                    return (
                      <div
                        key={`s${i}`}
                        role="button"
                        data-block-key={key}
                        tabIndex={key === curKey ? 0 : -1}
                        onFocus={() => setKbBlock(key)}
                        onKeyDown={(e) => onBlockKey(e, at)}
                        aria-label={`${b.name} ${toClock(s.start * 60)}`}
                        className={cn(
                          "absolute inset-x-1 cursor-grab touch-none overflow-hidden rounded-sm px-1 text-[10px] leading-tight font-medium text-black/75 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-sky-300",
                          s.pinned && "ring-1 ring-foreground/70",
                          highlight && (b.id === highlight || b.id.startsWith(`${highlight}@`)) && "ring-2 ring-sky-300",
                          s.outside && "outline outline-dashed outline-red-400",
                          dragging && "opacity-30",
                        )}
                        style={{ top: y(s.start * 60), height: Math.max(8, y((s.start + s.duration) * 60) - y(s.start * 60)), background: b.color }}
                        title={`${b.name}: ${toClock(s.start * 60)}–${toClock((s.start + s.duration) * 60)}${s.pinned ? " (pinned)" : ""}`}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const grab = ((e.clientY - r.top) / HOUR_PX) * 60;
                          setDrag({ bucketIndex: s.bucketIndex, fromDate: d, fromStart: s.start * 60, duration: s.duration, pinned: !!s.pinned, grab, date: d, start: s.start * 60 });
                        }}
                      >
                        {b.name}
                      </div>
                    );
                  })}
                  {/* now, on today's column */}
                  {d === today && nowMin >= top * 60 && nowMin <= bottom * 60 && (
                    <div className="pointer-events-none absolute inset-x-0 z-[3] h-0.5 bg-red-400" style={{ top: y(nowMin) - 1 }} title={`Now ${toClock(nowMin)}`}>
                      <span className="absolute -top-[3px] -left-[3px] size-2 rounded-full bg-red-400" />
                    </div>
                  )}
                  {/* the range chosen by keys */}
                  {kbSpan && kbSpan.date === d && (
                    <div
                      className="pointer-events-none absolute inset-x-0.5 z-[2] rounded-sm bg-sky-400/20 px-1 text-[10px] text-sky-200 ring-2 ring-sky-400"
                      style={{ top: y(spanOf(kbSpan).start), height: y(spanOf(kbSpan).end) - y(spanOf(kbSpan).start) }}
                      data-testid="key-range"
                    >
                      {toClock(spanOf(kbSpan).start)}–{toClock(spanOf(kbSpan).end)}
                    </div>
                  )}
                  {/* the slot being chosen, or the one open below */}
                  {((range && range.date === d) || (slot && slot.date === d)) && (
                    <div
                      className="pointer-events-none absolute inset-x-0.5 z-[2] rounded-sm bg-sky-400/20 px-1 text-[10px] text-sky-200 ring-2 ring-sky-400"
                      style={range && range.date === d ? { top: y(range.a), height: y(range.b) - y(range.a) } : { top: y(slot!.start), height: y(slot!.end) - y(slot!.start) }}
                    >
                      {range && range.date === d ? `${toClock(range.a)}–${toClock(range.b)}` : ""}
                    </div>
                  )}
                  {drag && drag.date === d && (
                    <div
                      className="pointer-events-none absolute inset-x-1 rounded-sm border-2 border-dashed border-foreground/70 px-1 text-[10px]"
                      style={{ top: y(drag.start), height: y(drag.start + drag.duration * 60) - y(drag.start) }}
                    >
                      {toClock(drag.start)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
