"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { claimSelection, releaseSelection } from "@/logic/selection-owner";
import { InSelection } from "./selection-slot";
import { actionOf } from "@/logic/keymap";
import { useKeymap, useSelectedTask } from "./use-stores";
import { Button } from "@/components/ui/button";
import { addDays, formatShort, todayISO, WEEKDAY_SHORT, weekStart } from "@/core/dates";
import { toClock } from "@/core/events";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import type { Block } from "@/logic/blocks";
import { useBlockTime } from "./use-block-time";
import { type BlockTime } from "@/logic/block-time";
import { uid } from "@/logic/ids";
import type { Update } from "@/logic/session";
import type { LogEntry } from "@/core/log";
import type { SessionRow } from "@/core/today";
import { blockKey, holds, hoursOfWeek, keyAt, plannedByWeek, replanIfToday, routinesOfWeek, weekBlocks, weekDays, weekEvents, weekLists } from "@/logic/week";
import { SlotBar, SlotChips, useTimeRange } from "./slot-bar";
import { useNow, useToday } from "./use-now";
import { selectTask } from "@/logic/selection";
import { useShowSelected } from "./use-show-selected";
import { matchesFind } from "@/logic/find";
import { useViewFind } from "./view-find";
import { FADED, FADED_SELECTED, MARKED, showBlock, useMarkGo, useMarks } from "./block-marks";
import { noteBlock } from "@/logic/marks";
import { DateNav } from "./date-nav";
import { Lit, LitSearch } from "./lit";

const HOUR_PX = 36;
const SNAP_MIN = 15;

interface Drag {
  bucketIndex: number;
  fromDate: string;
  fromStart: number;
  duration: number;
  /** its length before the drag */
  was: number;
  /** its bottom edge is dragged: the length changes, not the place */
  edge?: boolean;
  pinned: boolean;
  /** pointer offset inside the block, minutes */
  grab: number;
  date: string;
  start: number;
  /** the planned blocks it is drawn from, when back-to-back ones are one (today.ts mergeSessions) */
  parts?: { start: number; end: number }[];
}

/**
 * Week calendar at clock times (TODO P1): events, planned blocks, free time.
 * Dragging a planned block pins it at that day and time (a timed pin, TODO 23), its bottom edge changes its length;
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
  blockTime,
  undo,
  canUndo,
}: {
  /** changing a block's day, start or length: the planner's, else its own (use-block-time.tsx) */
  blockTime?: BlockTime;
  undo?: () => void;
  canUndo?: boolean;
  inputs: PlanInput;
  sched: Schedule;
  log: LogEntry[];
  update: Update;
  resolve: () => void;
  focusDate: string | null;
  onSelectDay: (d: string) => void;
  /** a click on a planned block (not a drag): edit its task */
  /** a block clicked: its task, and the block (Selection is that block's, as everywhere) */
  onOpenTask?: (workId: string, block?: Block) => void;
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
  // days this far out are planned by week (coarse.ts): what those weeks hold, said once
  const far = plannedByWeek(sched, week);
  const [drag, setDrag] = useState<Drag | null>(null);
  // dragging on empty time chooses a slot: a range to change (see SlotBar)
  const [range, setRange] = useState<{ date: string; a: number; b: number } | null>(null);
  const today = useToday();
  const nowMin = useNow();
  const slotAlso = (d: PlanInput, day: string) => replanIfToday(d, day, today);
  const slotApplied = (day: string) => {
    if (day === today) resolve();
  };
  const [slot, setSlot] = useTimeRange({ inputs, sched, log, update, also: slotAlso, onApplied: slotApplied });
  const ownTime = useBlockTime({ inputs, sched, log, update, resolve, undo, name: (id) => sched.buckets.find((b) => b.id === id)?.name ?? "this task" });
  const time = blockTime ?? ownTime.time;
  // the time range's bar: in the Selection view when there is one (selection-slot.tsx)
  const hasSlot = !!slot;
  useEffect(() => {
    if (hasSlot) claimSelection("week-range");
    else releaseSelection("week-range");
  }, [hasSlot]);
  useEffect(() => () => releaseSelection("week-range"), []);
  const gridRef = useRef<HTMLDivElement>(null);
  // the task picked anywhere stands out here too, and is brought into sight
  const selected = useSelectedTask();
  useShowSelected(gridRef, selected, (id) => `[data-task="${CSS.escape(id)}"]`);
  // Find in this view: what doesn't match fades
  const find = useViewFind("week", gridRef);
  const marked = highlight ?? selected;
  // every block of what's marked (block-marks.ts) is outlined, the rest fades
  const shownMarks = useMarks(inputs, sched);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const ranges = (inputs.slots ?? []).filter((s) => dates.includes(s.date)).length;
  const eventsOf = weekEvents(inputs, week);
  const days = weekDays(inputs, sched, week);
  const { top, bottom } = hoursOfWeek(sched, days, eventsOf);
  const y = (min: number) => ((min - top * 60) / 60) * HOUR_PX;
  // the day header grows by a line per marker; the hour labels follow
  // List days have no clock times: their tasks are listed over the hours, in their order
  const lists = weekLists(inputs, sched, log, week);
  const LIST_ROW = 18;
  const listH = lists.size ? 20 + LIST_ROW * Math.max(0, ...[...lists.values()].map((l) => l.rows.length)) : 0;
  const headH = 24 + 14 * Math.max(0, ...days.map((d) => d.markers.length + (d.tz ? 1 : 0))) + listH;

  const pointToSlot = (clientX: number, clientY: number, grab: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(6, Math.floor(((clientX - r.left) / r.width) * 7)));
    const min = top * 60 + ((clientY - r.top) / HOUR_PX) * 60 - grab;
    return { date: dates[col], start: Math.max(0, Math.min(24 * 60, Math.round(min / SNAP_MIN) * SNAP_MIN)) };
  };

  /**
   * A drag moves the block, or its bottom edge changes its length: it is fixed at its new day and time, and what it
   * takes or gives is worked out there (use-block-time.tsx). To or from today, the rest of today is planned again.
   */
  const place = (d: Drag) =>
    void time.change(sched.buckets[d.bucketIndex].id, { date: d.fromDate, start: d.fromStart, end: d.fromStart + Math.round(d.was * 60) }, { date: d.date, start: d.start, end: d.start + Math.round(d.duration * 60) });

  const inPlan = (d: string) => d >= inputs.horizon.start && d <= inputs.horizon.end;

  // the keyboard (keymap scope "grid"): the week's blocks are one Tab stop; arrows go between them (up and down in
  // time order, sideways to the nearest on the next day); Alt+arrows move an outline 15 minutes or a day;
  // Enter places it there (as a drop does) or opens the task; Esc puts it back
  // back-to-back blocks of a task are drawn, moved and opened as one, as in Today (its `parts` are the planned ones)
  const blocks = weekBlocks(sched, log, week);
  const dragOf = (d: string, s: SessionRow, grab: number): Drag => ({ bucketIndex: s.bucketIndex, fromDate: d, fromStart: s.start, duration: (s.end - s.start) / 60, was: (s.end - s.start) / 60, pinned: s.pinned, grab, date: d, start: s.start, parts: s.parts });
  const isDragged = (g: Drag | null, d: string, s: SessionRow) => !!g && g.fromDate === d && g.bucketIndex === s.bucketIndex && g.fromStart === s.start;
  const [kbBlock, setKbBlock] = useState<string | null>(null);
  // the next / previous marked block: its week, and the keys go on from it
  useMarkGo((go) => {
    const key = blockKey(sched, go.workId, go.date, go.start);
    setWeek(weekStart(go.date));
    setKbBlock(key);
    showBlock(gridRef.current, () => [...(gridRef.current?.querySelectorAll<HTMLElement>("[data-block-key]") ?? [])].find((x) => holds(x.dataset.blockKey!, Number(x.dataset.blockEnd), key)));
  });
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
      setSlot({ id: uid(), date: kbSpan.date, ...spanOf(kbSpan) });
      setKbSpan(null);
      return true;
    }
    if (a === "grid-cancel" && kbSpan && kbSpan.a0 !== kbSpan.m) {
      setKbSpan(null);
      return true;
    }
    return false;
  };
  // Page up / down: the week before or after, the keys on its first block (or on the empty week)
  const turn = (a: string, e: React.KeyboardEvent): boolean => {
    if (a !== "grid-page-up" && a !== "grid-page-down") return false;
    e.preventDefault();
    e.stopPropagation();
    setKbSpan(null);
    setDrag(null);
    setWeek(addDays(week, a === "grid-page-up" ? -7 : 7));
    requestAnimationFrame(() => (gridRef.current?.querySelector<HTMLElement>('[data-block-key][tabindex="0"]') ?? gridRef.current)?.focus());
    return true;
  };
  // a week with no blocks: the grid itself is the Tab stop, with a time cursor
  const firstDay = dates.find(inPlan) ?? dates[0];
  const onEmptyKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const a = actionOf(e.nativeEvent, "grid");
    if (!a || turn(a, e)) return;
    const k = kbSpan ?? { date: firstDay, a0: 9 * 60, m: 9 * 60 };
    if (a === "grid-up" || a === "grid-down") {
      const m = clampMin(k.m + (a === "grid-up" ? -SNAP_MIN : SNAP_MIN));
      setKbSpan({ date: k.date, a0: m, m });
    } else if (a === "grid-left" || a === "grid-right") {
      const day = addDays(k.date, a === "grid-left" ? -1 : 1);
      if (dates.includes(day) && inPlan(day)) setKbSpan({ ...k, date: day });
    } else if (a === "grid-apply" && k.a0 === k.m) setSlot({ id: uid(), date: k.date, start: k.m, end: Math.min(24 * 60, k.m + 60) });
    else if (!onSpanKey(a, { date: k.date, at: k.m })) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // the cursor's block may have become part of a longer one (placed right after another)
  const curKey = (blocks.find((b) => kbBlock && holds(b.key, b.s.end, kbBlock)) ?? blocks[0])?.key ?? null;
  const focusWait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(focusWait.current), []);
  const focusBlock = (key: string) => {
    clearTimeout(focusWait.current);
    setKbBlock(key);
    // a placed block comes back with the next plan: wait for it a little
    const go = (tries: number) => {
      const el = [...document.querySelectorAll<HTMLElement>("[data-block-key]")].find((x) => holds(x.dataset.blockKey!, Number(x.dataset.blockEnd), key));
      if (el) el.focus();
      else if (tries > 0) focusWait.current = setTimeout(() => go(tries - 1), 100);
    };
    focusWait.current = setTimeout(() => go(30), 16);
  };
  const onBlockKey = (e: React.KeyboardEvent, i: number) => {
    const a = actionOf(e.nativeEvent, "grid");
    if (!a || turn(a, e)) return;
    const me = blocks[i];
    const near = (dir: -1 | 1) => {
      const day = addDays(me.d, dir);
      const there = blocks.filter((b) => b.d === day);
      return there.sort((x, y) => Math.abs(x.s.start - me.s.start) - Math.abs(y.s.start - me.s.start))[0];
    };
    if (!drag && onSpanKey(a, { date: me.d, at: Math.round(me.s.start / SNAP_MIN) * SNAP_MIN })) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // any other key ends a range by keys
    if (kbSpan) setKbSpan(null);
    const mine = isDragged(drag, me.d, me.s) ? drag : null;
    const base: Drag = mine ?? dragOf(me.d, me.s, 0);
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
      if (mine && (mine.date !== mine.fromDate || mine.start !== mine.fromStart)) {
        place(mine);
        setDrag(null);
        focusBlock(keyAt(mine.date, mine.bucketIndex, mine.start));
      } else {
        setDrag(null);
        onOpenTask?.(sched.buckets[me.s.bucketIndex].id, { date: me.d, start: me.s.start, end: me.s.end, parts: me.s.parts });
      }
    } else if (a === "grid-cancel" && mine) setDrag(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const routines = routinesOfWeek(inputs, week);
  return (
    <LitSearch by={find.lits}>
    <div className="flex flex-col gap-2 overflow-x-auto" data-testid="week-view">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}>
          <ChevronLeft />
        </Button>
        <span className="text-sm tabular-nums">
          {formatShort(week)} – {formatShort(addDays(week, 6))}
        </span>
        {/* which routine the week follows: "this week: Brazil, Family" */}
        {routines !== null && (
          <span className="text-xs text-muted-foreground" data-testid="week-routines">
            this week: <span className="text-foreground">{routines}</span>
          </span>
        )}
        <Button size="icon-sm" variant="ghost" aria-label="Next week" onClick={() => setWeek((w) => addDays(w, 7))}>
          <ChevronRight />
        </Button>
        <DateNav view="week" at={week <= today && today <= dates[6] ? today : dates[6]} from={inputs.horizon.start} to={inputs.horizon.end} onGo={(d) => setWeek(weekStart(d))} />
        {far.length > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums" data-testid="week-far" title="Days this far out are planned by week: the dashed blocks are a spread of the hours, and get their own days and times nearer the date">
            planned by week: {far.join(", ")}
          </span>
        )}
      </div>
      {find.bar}
      {slot && (
        <InSelection owner="week-range">
          {/* the same time-range panel as Today's (one Selection for a range of blocks) */}
          <aside className="flex h-full flex-col p-3" aria-label="Time range sidebar" data-slot-sheet>
            <SlotBar key={slot.id} docked inputs={inputs} sched={sched} log={log} update={update} range={slot} onRange={setSlot} onClose={() => setSlot(null)} also={slotAlso} onApplied={slotApplied} onOpenTask={(id) => onOpenTask?.(id)} undo={undo} canUndo={canUndo} />
          </aside>
        </InSelection>
      )}

      {/* on a phone the week scrolls sideways instead of squeezing seven columns into 375px */}
      <div className="flex min-w-[36rem] select-none">
        {/* hour labels */}
        <div className="relative w-10 shrink-0" style={{ height: (bottom - top) * HOUR_PX + headH }}>
          {/* now, against the hours, when this week has today */}
          {dates.includes(today) && nowMin >= top * 60 && nowMin <= bottom * 60 && (
            <span className="absolute right-0.5 z-[1] -translate-y-1/2 rounded-sm bg-red-400 px-0.5 text-[10px] font-medium text-black tabular-nums" style={{ top: headH + y(nowMin) }} data-testid="now-time">
              {toClock(nowMin)}
            </span>
          )}
          {Array.from({ length: bottom - top + 1 }, (_, i) => (
            <span key={i} className="absolute right-1 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: headH + i * HOUR_PX }}>
              {String(top + i).padStart(2, "0")}:00
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="grid grid-cols-7 items-start text-center text-xs" style={{ height: headH - listH }}>
            {days.map(({ date: d, hours, tz, markers }, i) => (
              <button
                key={d}
                type="button"
                onClick={() => inPlan(d) && onSelectDay(d)}
                aria-current={d === today ? "date" : undefined}
                title={d === today ? "Today" : undefined}
                className={cn("h-full truncate border-t-2 border-transparent outline-none hover:bg-muted/40 hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400", d === today ? "border-red-400 bg-red-400/10 font-semibold text-foreground" : inPlan(d) ? "text-muted-foreground" : "text-muted-foreground/40")}
              >
                {WEEKDAY_SHORT[i]} {Number(d.slice(8))}
                {hours !== undefined ? <span className="ml-1 text-[10px] text-muted-foreground/70">{hours}</span> : null}
                {tz && (
                  <span className="block truncate text-[10px] text-sky-300" title={`Times this day are in ${tz.zone}`}>
                    {tz.place} time
                  </span>
                )}
                {markers.map((m) => (
                  <span key={m.id} className={cn("block truncate text-[10px]", m.due ? "text-red-300" : "text-muted-foreground")} title={m.about}>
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
                    {l?.rows.map((r) => {
                      const found = !find.query || matchesFind(find.query, r.name, r.label);
                      return (
                        <li key={`${r.workId}${r.done}`} style={{ height: LIST_ROW }}>
                          <button
                            type="button"
                            data-task={r.workId}
                            data-found={(find.query && found) || undefined}
                            onFocus={() => selectTask(r.workId)}
                            onClick={() => onOpenTask?.(r.workId)}
                            title={`${r.label} · ${r.hours}${r.done ? " done" : ""}`}
                            className={cn("flex w-full items-center gap-1 rounded-sm px-1 text-left leading-4 text-black/80 outline-none hover:brightness-110 focus-visible:ring-1 focus-visible:ring-sky-300", r.done && "opacity-45", !found && "opacity-15", r.workId === selected && "ring-1 ring-sky-300", shownMarks && (shownMarks.ids.has(r.workId) ? MARKED : FADED))}
                            style={{ background: r.color }}
                          >
                            <span className={cn("min-w-0 flex-1 truncate", r.done && "line-through")}><Lit text={r.name} /></span>
                            <span className="shrink-0 tabular-nums">{r.hours}</span>
                          </button>
                        </li>
                      );
                    })}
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
              if (drag.edge) {
                const m = top * 60 + ((e.clientY - gridRef.current!.getBoundingClientRect().top) / HOUR_PX) * 60;
                const duration = Math.max(SNAP_MIN, Math.min(24 * 60, Math.round(m / SNAP_MIN) * SNAP_MIN) - drag.start) / 60;
                if (duration !== drag.duration) setDrag({ ...drag, duration });
                return;
              }
              const slot = pointToSlot(e.clientX, e.clientY, drag.grab);
              if (slot.date !== drag.date || slot.start !== drag.start) setDrag({ ...drag, ...slot });
            }}
            onPointerUp={() => {
              if (range && !drag) {
                if (range.b - range.a >= 30) setSlot({ id: uid(), date: range.date, start: range.a, end: range.b });
                setRange(null);
                return;
              }
              if (!drag) return;
              const moved = drag.date !== drag.fromDate || drag.start !== drag.fromStart || drag.duration !== drag.was;
              if (moved && inPlan(drag.date)) place(drag);
              else if (!moved && !drag.edge) onOpenTask?.(sched.buckets[drag.bucketIndex].id, { date: drag.fromDate, start: drag.fromStart, end: Math.round(drag.fromStart + drag.duration * 60), parts: drag.parts });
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
            {days.map(({ date: d, windows }) => {
              return (
                <div key={d} className={cn("relative border-r border-border/60", !inPlan(d) && "bg-muted/10", d === today && "bg-red-400/[0.04]")}>
                  {windows.map(([a, b], i) => (
                    <div key={`w${i}`} className="absolute inset-x-0 bg-muted/40" style={{ top: y(a), height: y(b) - y(a) }} />
                  ))}
                  {(eventsOf.get(d) ?? []).map((e, i) => (
                    <div key={`e${i}`} className="absolute inset-x-0.5" style={{ top: y(e.start - e.before), height: y(e.end + e.after) - y(e.start - e.before) }}>
                      <div className="absolute inset-0 rounded-sm opacity-25" style={{ background: e.color }} />
                      <div
                        data-found={(find.query && matchesFind(find.query, e.title, e.category)) || undefined}
                        data-found-at={dates.indexOf(d) * 1440 + e.start}
                        className={cn("absolute inset-x-0 overflow-hidden rounded-sm px-1 text-[10px] leading-tight text-ellipsis whitespace-nowrap text-black/80", ((find.query && !matchesFind(find.query, e.title, e.category)) || (shownMarks && !(shownMarks.target.kind === "event" && shownMarks.target.id === e.eventId))) && FADED)}
                        style={{ top: y(e.start) - y(e.start - e.before), height: y(e.end) - y(e.start), background: e.color }}
                        title={e.about}
                      >
                        <Lit text={e.title} />
                        {e.change && <span className="font-medium"> · {e.change}</span>}
                      </div>
                    </div>
                  ))}
                  {blocks.map((b, at) => {
                    const { s, key } = b;
                    if (b.d !== d) return null;
                    const dragging = isDragged(drag, d, s);
                    const found = !find.query || matchesFind(find.query, b.name, b.label);
                    const height = Math.max(8, y(s.end) - y(s.start));
                    return (
                      <div
                        key={key}
                        role="button"
                        data-task={b.workId}
                        data-found={(find.query && found) || undefined}
                        data-found-at={dates.indexOf(d) * 1440 + s.start}
                        data-block-key={key}
                        data-block-end={s.end}
                        tabIndex={key === curKey ? 0 : -1}
                        onFocus={() => {
                          setKbBlock(key);
                          noteBlock({ workId: b.workId, date: d, start: s.start, end: s.end, parts: s.parts });
                          selectTask(b.workId);
                        }}
                        onKeyDown={(e) => onBlockKey(e, at)}
                        aria-label={`${b.name} ${toClock(s.start)}`}
                        className={cn(
                          "absolute inset-x-1 cursor-grab touch-none overflow-hidden rounded-sm border border-black/25 px-1 text-[10px] leading-tight font-medium text-black/80 shadow-sm outline-none hover:z-[1] hover:brightness-110 focus-visible:z-[1] focus-visible:ring-2 focus-visible:ring-sky-300",
                          !found && "opacity-15",
                          s.pinned && "ring-1 ring-foreground/70",
                          marked && (b.workId === marked || b.workId.startsWith(`${marked}@`)) && "z-[1] ring-2 ring-sky-300",
                          s.outside && "outline outline-dashed outline-red-400",
                          // a far day (coarse.ts): the week's hours spread for display, not decided
                          b.rough && !s.outside && "opacity-60 outline outline-1 -outline-offset-1 outline-dashed outline-black/50",
                          shownMarks && (shownMarks.ids.has(b.workId) ? cn(MARKED, b.workId === marked && "outline-offset-2") : b.workId === selected ? FADED_SELECTED : FADED),
                          dragging && "opacity-30",
                        )}
                        data-marked={shownMarks?.ids.has(b.workId) || undefined}
                        data-rough={b.rough || undefined}
                        style={{ top: y(s.start), height, background: b.color }}
                        title={b.about}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const grab = ((e.clientY - r.top) / HOUR_PX) * 60;
                          setDrag(dragOf(d, s, grab));
                        }}
                      >
                        {/* one line, cut with …; a taller block says its time under it */}
                        <span className="block truncate"><Lit text={b.name} /></span>
                        {height >= 26 && <span className="block truncate font-normal tabular-nums opacity-80">{toClock(s.start)}–{toClock(s.end)}</span>}
                        {/* its bottom edge: longer or shorter (by keys: Time…, or the commands) */}
                        {!s.status && (
                          <span
                            aria-hidden
                            data-resize
                            title="Drag to make it longer or shorter"
                            className="absolute inset-x-0 bottom-0 cursor-ns-resize"
                            style={{ height: Math.min(6, height / 3) }}
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.preventDefault();
                              e.stopPropagation();
                              (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
                              setDrag({ ...dragOf(d, s, 0), edge: true });
                            }}
                          />
                        )}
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
                      {drag.edge && `–${toClock(drag.start + drag.duration * 60)} · ${fmtH(drag.duration)}`}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* out of the grid's way: the week's time ranges, and what the mouse and keys do */}
      <details className="text-xs text-muted-foreground" data-testid="week-more">
        <summary className="cursor-pointer rounded select-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-sky-400">
          {ranges > 0 ? `${ranges} time ${ranges === 1 ? "range" : "ranges"} this week · how to move things` : "How to move things"}
        </summary>
        <div className="mt-1.5 flex flex-col gap-1.5">
          {dates.map((d) => (
            <SlotChips key={d} inputs={inputs} sched={sched} date={d} update={update} onEdit={setSlot} also={slotAlso} onApplied={slotApplied} />
          ))}
          <p>
            Drag a planned block to fix it at a time, or its bottom edge to change its length · drag on empty time to choose a time range ({km.text("grid-extend-down")} from a block, then {km.text("grid-apply")}).
          </p>
        </div>
      </details>
      {!blockTime && ownTime.dialog}
    </div>
    </LitSearch>
  );
}
