"use client";

import { Paintbrush } from "lucide-react";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { addMonths, daysBetweenInclusive, formatShort, monthStart, WEEKDAY_SHORT } from "@/core/dates";
import { cellDates, cellItems, cellLabel, cellShare, farCells } from "@/core/far-view";
import { fmtH, ROUGH_NOTE, roughDay, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { itemAt, itemsIn, offsetsOf, revealAt, useKeepKeys, useSeen } from "@/lib/windowed";
import { DateNav } from "./date-nav";
import { DurationField } from "./fields";
import { actionOf } from "@/logic/keymap";
import { useKeymap } from "./use-stores";
import type { Mutator } from "@/logic/session";
import { DEFAULT_ROUTINE, hasRoutines, routineOn } from "@/core/routines";
import { routineColor } from "./routines-section";
import { matchesFind } from "./view-find";
import type { Marks } from "@/core/block-marks";
import { FADED, MARKED_INSIDE, useMarkGo } from "./block-marks";
import { useToday } from "./use-now";

const BAR_H = 120;
const SCALE_MAX = 12;
/** a day's column and the gap after it; a Monday stands this much further from the week before */
const DAY_W = 28;
const GAP = 3;
const WEEK_GAP = 8;

export interface Brush {
  on: boolean;
  /** hours to set; null = erase paint */
  value: number | null;
}

/** Goes to a day (its place in the plan), drawn or not, for Find in this view: into sight, or with the keys. */
export interface TimelineFind {
  reveal: (day: number) => void;
  focus: (day: number) => void;
}

/** The deadlines by day: those a piece of work sets itself, plus top-level work's (the plan's end without one). */
function deadlinesOf(inputs: PlanInput) {
  const deadlines = new Map<string, { id: string; name: string; color: string }[]>();
  for (const b of inputs.work) {
    if (b.parent !== undefined && !b.deadline) continue;
    const dl = b.deadline ?? inputs.horizon.end;
    deadlines.set(dl, [...(deadlines.get(dl) ?? []), { id: b.id, name: b.name, color: b.color }]);
  }
  return deadlines;
}

/** The days that have what's searched (planned time, a deadline), by their place in the plan. */
export function timelineHits(inputs: PlanInput, sched: Schedule | null, query: string): number[] {
  if (!query || !sched) return [];
  const deadlines = deadlinesOf(inputs);
  const hits = sched.buckets.flatMap((b, bi) => (matchesFind(query, b.label) ? [bi] : []));
  const farHits = farCells(sched).filter((c) => {
    const items = cellItems(sched, c);
    return hits.some((bi) => items[bi] > 0);
  });
  return sched.days.flatMap((d, i) => (deadlines.get(d.date)?.some((x) => matchesFind(query, x.name)) || hits.some((bi) => sched.alloc[bi][i] > 0) || farHits.some((c) => i >= c.first && i <= c.last) ? [i] : []));
}

/**
 * The shared axis (DESIGN UI: timeline-centred). Inputs (capacity, painted days,
 * deadlines) and outputs (allocation) are drawn on the same day columns.
 */
let strokes = 0;

export function Timeline({
  inputs,
  sched,
  update,
  brush,
  setBrush,
  selected,
  onSelect,
  query = "",
  find,
  marks = null,
}: {
  inputs: PlanInput;
  sched: Schedule | null;
  update: (m: Mutator, key?: string) => void;
  brush: Brush;
  setBrush: (b: Brush) => void;
  selected: string | null;
  onSelect: (d: string) => void;
  /** Find in this view: what doesn't match it fades */
  query?: string;
  /** how that search goes to a day */
  find?: Ref<TimelineFind>;
  /** every block of something is shown (block-marks.ts): its part of each day is outlined */
  marks?: Marks | null;
}) {
  const miss = (...names: string[]) => !!query && !matchesFind(query, ...names);
  const out = (id: string) => !!marks && !marks.ids.has(id);
  const painting = useRef(false);
  const today = useToday();
  const paintKey = useRef("paint");

  const paint = (date: string) => {
    update((d) => {
      const id = `paint-${date}`;
      d.capacity.exceptions = d.capacity.exceptions.filter((e) => e.id !== id);
      if (brush.value !== null) d.capacity.exceptions.push({ id, from: date, to: date, op: "set", value: brush.value, label: "Painted" });
    }, paintKey.current);
  };

  // the keyboard (keymap scope "grid", as every grid): one Tab stop, arrows between days, Shift+arrows a range,
  // Space or Enter paints the range (or opens the day when not painting), Esc drops the range
  const days = sched?.days ?? [];
  // only the days in and near sight are drawn (lib/windowed.ts): a rolling end is two years of them
  const strip = useRef<HTMLDivElement>(null);
  const seen = useSeen(strip, "x");
  const offsets = offsetsOf(days.length, (i) => DAY_W + GAP + (days[i + 1]?.weekday === 0 ? WEEK_GAP : 0));
  const [first, end] = itemsIn(offsets, seen);
  // days planned by week: the week's (or four weeks') hours, spread evenly, and said once per week
  const cells = farCells(sched);
  const cellsSeen = cells.filter((c) => c.last >= first && c.first < end).map((c) => ({ c, items: cellItems(sched!, c) }));
  const [month, setMonth] = useState<string | null>(null);
  const km = useKeymap();
  const start = Math.max(0, days.findIndex((d) => d.date === (selected ?? today)));
  const [kb, setKb] = useState<{ i: number; a: number } | null>(null);
  const curShown = Math.min(kb?.i ?? start, Math.max(0, days.length - 1));
  const anchorShown = Math.min(kb?.a ?? curShown, Math.max(0, days.length - 1));
  const [cur, anchor] = [curShown, anchorShown];
  const [lo, hi] = [Math.min(anchor, cur), Math.max(anchor, cur)];
  const ranged = brush.on && lo !== hi;
  // the Tab stop: the cursor's day, or one in sight when that one isn't drawn
  const stop = cur >= first && cur < end ? cur : (first + end) >> 1;
  // keys faster than a render (a quick Shift+→ →, a held key) go on from the last key, and only the
  // last key's focus happens (an earlier one landing late would pull the cursor back: focus sets it)
  const kbPending = useRef<{ i: number; a: number } | null>(null);
  const focusWanted = useRef<number | null>(null);
  useEffect(() => {
    kbPending.current = null;
  });
  const focusDay = (i: number) => {
    focusWanted.current = i;
    if (strip.current) revealAt(strip.current, "x", offsets[i], DAY_W);
    requestAnimationFrame(() => {
      if (focusWanted.current !== i) return;
      focusWanted.current = null;
      strip.current?.querySelector<HTMLElement>(`[data-day-index="${i}"]`)?.focus({ preventScroll: true });
    });
  };
  const indexOf = (date: string) => (days.length ? Math.max(0, Math.min(days.length - 1, daysBetweenInclusive(days[0].date, date) - 1)) : 0);
  // opened: today, a few days in; a day picked anywhere comes in sight, wherever it is
  const opened = useRef(false);
  const shownDay = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el || !days.length) return;
    if (!opened.current) revealAt(el, "x", offsets[Math.max(0, indexOf(today) - 7)], DAY_W, "start");
    opened.current = true;
    if (selected && selected !== shownDay.current) revealAt(el, "x", offsets[indexOf(selected)], DAY_W);
    shownDay.current = selected;
  });
  // the month in sight, for the bar above: the first day's that shows
  useEffect(() => {
    const box = strip.current?.parentElement;
    if (!box) return;
    const on = () => days.length && setMonth(monthStart(days[itemAt(offsets, box.scrollLeft + DAY_W / 2)].date));
    on();
    box.addEventListener("scroll", on, { passive: true });
    return () => box.removeEventListener("scroll", on);
  });
  const keepKeys = useKeepKeys(strip);
  // next / previous marked block: its day comes in sight, and the keys go on from there
  useMarkGo((go) => {
    const i = indexOf(go.date);
    if (strip.current) revealAt(strip.current, "x", offsets[i], DAY_W);
    setKb({ i, a: i });
  });
  const onKey = (e: React.KeyboardEvent) => {
    const a = actionOf(e.nativeEvent, "grid");
    if (!a || !days.length) return;
    const cur = kbPending.current?.i ?? curShown;
    const anchor = kbPending.current?.a ?? anchorShown;
    const [lo, hi] = [Math.min(anchor, cur), Math.max(anchor, cur)];
    const ranged = brush.on && lo !== hi;
    const set = (v: { i: number; a: number }) => setKb((kbPending.current = v));
    const to = (i: number, stretch: boolean) => {
      const n = Math.max(0, Math.min(days.length - 1, i));
      set({ i: n, a: stretch && brush.on ? anchor : n });
      focusDay(n);
    };
    if (a === "grid-left" || a === "grid-right") to(cur + (a === "grid-left" ? -1 : 1), false);
    else if (a === "grid-extend-left" || a === "grid-extend-right") to(cur + (a === "grid-extend-left" ? -1 : 1), true);
    else if (a === "grid-page-up" || a === "grid-page-down") to(indexOf(addMonths(days[cur].date, a === "grid-page-up" ? -1 : 1)), false);
    else if (a === "grid-start" || a === "grid-end") to(a === "grid-start" ? 0 : days.length - 1, e.shiftKey);
    else if (a === "grid-apply") {
      if (!brush.on) onSelect(days[cur].date);
      else {
        // one undo step per stroke
        paintKey.current = `paint-keys-${++strokes}`;
        for (let i = lo; i <= hi; i++) paint(days[i].date);
        set({ i: cur, a: cur });
      }
    } else if (a === "grid-cancel" && ranged) set({ i: cur, a: cur });
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const deadlines = deadlinesOf(inputs);
  // planned finish, when work aims to be done before its deadline
  const finishes = new Map<string, { id: string; name: string; color: string }[]>();
  for (const b of sched?.buckets ?? []) if (b.to < b.deadline) finishes.set(b.to, [...(finishes.get(b.to) ?? []), { id: b.id, name: b.name, color: b.color }]);
  useImperativeHandle(find, () => ({
    reveal: (i) => strip.current && revealAt(strip.current, "x", offsets[i], DAY_W),
    focus: focusDay,
  }));
  const paintedDates = new Set(inputs.capacity.exceptions.filter((e) => e.id.startsWith("paint-")).map((e) => e.from));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {days.length > 0 && (
          <DateNav
            view="timeline"
            at={month ?? days[0].date}
            from={days[0].date}
            to={days[days.length - 1].date}
            onGo={(d) => {
              const i = indexOf(d);
              if (strip.current) revealAt(strip.current, "x", offsets[i], DAY_W, "start");
              // the keys go on from there
              setKb({ i, a: i });
            }}
          />
        )}
        <Button size="sm" variant={brush.on ? "default" : "outline"} onClick={() => setBrush({ ...brush, on: !brush.on })} aria-pressed={brush.on}>
          <Paintbrush /> Paint days
        </Button>
        {brush.on && (
          <>
            <span className="text-xs text-muted-foreground">Set to</span>
            <DurationField className="w-20" value={brush.value ?? 0} min={0} max={24} step={0.5} onChange={(v) => setBrush({ ...brush, value: v })} aria-label="Brush hours" />
            {[0, 2, 4, 8].map((v) => (
              <Button key={v} size="xs" variant={brush.value === v ? "secondary" : "ghost"} onClick={() => setBrush({ ...brush, value: v })}>
                {v}h
              </Button>
            ))}
            <Button size="xs" variant={brush.value === null ? "secondary" : "ghost"} onClick={() => setBrush({ ...brush, value: null })}>
              Erase
            </Button>
            <span className="text-xs text-muted-foreground">
              Click or drag across days; or {km.text("grid-extend-right")} for a range and {km.text("grid-apply")} to paint it.
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
          <Legend className="bg-muted-foreground/15" label="expected capacity" />
          <Legend className="border border-dashed border-muted-foreground/60" label="known capacity" />
        </div>
      </div>

      <div className="overflow-x-auto pb-1" onPointerUp={() => (painting.current = false)} onPointerLeave={() => (painting.current = false)}>
        <div
          ref={strip}
          className="flex gap-[3px] outline-none select-none"
          style={{ width: offsets[days.length], paddingLeft: first > 0 ? offsets[first] - (days[first].weekday === 0 ? WEEK_GAP : 0) : 0 }}
          role="grid"
          aria-label="Timeline days"
          aria-colcount={days.length}
          onKeyDown={onKey}
          {...keepKeys}
        >
          {days.slice(first, end).map((day, at) => {
            const di = first + at;
            const isMon = day.weekday === 0;
            const dls = deadlines.get(day.date);
            const far = cellsSeen.find(({ c }) => di >= c.first && di <= c.last);
            const share = far ? cellShare(sched!, far.c, di) : 1;
            const segs = sched!.buckets.map((b, bi) => ({ id: b.id, color: b.color, h: far ? far.items[bi] : sched!.alloc[bi][di], name: b.label })).filter((s) => s.h > 0);
            return (
              <div key={day.date} className={cn("flex w-7 shrink-0 flex-col items-center gap-1", isMon && di > 0 && "ml-2")}>
                <div className="flex h-4 items-end gap-px">
                  {finishes.get(day.date)?.map((d, i) => (
                    <span
                      key={`f-${i}`}
                      title={`${d.name}: planned finish`}
                      className={cn("block size-0 border-x-[5px] border-t-[7px] border-x-transparent", miss(d.name) || out(d.id) ? FADED : "opacity-45")}
                      style={{ borderTopColor: d.color }}
                    />
                  ))}
                  {dls?.map((d, i) => (
                    <span key={i} title={`${d.name} deadline`} className={cn("block size-0 border-x-[5px] border-t-[7px] border-x-transparent", (miss(d.name) || out(d.id)) && FADED)} style={{ borderTopColor: d.color }} />
                  ))}
                </div>
                <button
                  type="button"
                  data-day-index={di}
                  data-found={query && [...segs, ...(dls ?? [])].some((s) => !miss(s.name)) ? (day.date >= today ? "ahead" : "past") : undefined}
                  tabIndex={di === stop ? 0 : -1}
                  onFocus={() => kb?.i !== di && setKb({ i: di, a: ranged ? anchor : di })}
                  aria-label={far ? `${day.date}: planned by week, ${cellLabel(far.c)}` : `${day.date}: ${fmtH(day.allocated)} planned of ${fmtH(day.capacity)}`}
                  title={`${formatShort(day.date)} — capacity ${fmtH(day.capacity)} (known ${fmtH(day.concrete)})${far ? `\n${cellLabel(far.c)}, planned by week this far out:` : roughDay(sched, day.date) ? `\n(${ROUGH_NOTE})` : ""}\n${segs.map((s) => `${s.name}: ${fmtH(s.h)}`).join("\n")}`}
                  className={cn(
                    "relative w-full overflow-hidden rounded-[3px] bg-muted/30 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    brush.on ? "cursor-crosshair" : "cursor-pointer",
                    selected === day.date && "ring-2 ring-foreground/70",
                    ranged && di >= lo && di <= hi && "ring-2 ring-sky-400/80",
                    day.frozen && "opacity-60",
                  )}
                  style={{ height: BAR_H }}
                  onPointerDown={(e) => {
                    if (!brush.on) return onSelect(day.date);
                    e.preventDefault();
                    painting.current = true;
                    paintKey.current = `paint-${Date.now()}`;
                    paint(day.date);
                  }}
                  onPointerEnter={() => brush.on && painting.current && paint(day.date)}
                >
                  {/* known (concrete) capacity outline */}
                  <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-muted-foreground/60" style={{ height: px(day.concrete) }} />
                  {/* expected capacity */}
                  <div className="absolute inset-x-0 bottom-0 bg-muted-foreground/15" style={{ height: px(day.expected) }} />
                  {/* allocation */}
                  <div className={cn("absolute inset-x-[3px] bottom-0 flex flex-col-reverse", roughDay(sched, day.date) && "opacity-55")} data-rough={roughDay(sched, day.date) || undefined}>
                    {segs.map((s, i) => (
                      <div key={i} style={{ height: px(s.h * share), background: s.color }} data-marked={(marks && !out(s.id)) || undefined} className={cn("w-full first:rounded-b-[2px] last:rounded-t-[2px]", marks && !out(s.id) && MARKED_INSIDE, (miss(s.name) || out(s.id)) && FADED)} />
                    ))}
                  </div>
                  {paintedDates.has(day.date) && <span className="absolute top-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-foreground/70" />}
                </button>
                {hasRoutines(inputs) &&
                  (() => {
                    // the routine the day follows, as a band under the days
                    const r = routineOn(inputs, day.date);
                    if (r.id === DEFAULT_ROUTINE && !r.unresolved) return <span className="block h-1 w-full" />;
                    const color = r.unresolved ? "#f87171" : r.id ? routineColor(inputs, r.id) : "#64748b";
                    return <span data-routine-band={r.name} className="block h-1 w-full rounded-full" style={{ background: `linear-gradient(to right, ${color}99, ${color}33)` }} title={r.unresolved ? "Two routines overlap here: pick one in Setup → Dates" : `Follows ${r.name}`} />;
                  })()}
                <span className={cn("text-[10px] leading-none whitespace-nowrap tabular-nums", day.date === today ? "font-bold text-foreground" : "text-muted-foreground")}>{day.date.endsWith("-01") ? formatShort(day.date) : Number(day.date.slice(8))}</span>
                <span className="text-[9px] leading-none text-muted-foreground/70">{WEEKDAY_SHORT[day.weekday][0]}</span>
                {/* what a far week (or four) holds, at each of its weeks: its days aren't set yet */}
                {cells.length > 0 && (
                  <span className="h-3 w-0 self-start text-[10px] leading-3 whitespace-nowrap text-muted-foreground tabular-nums" data-far-cell={far && (isMon || di === far.c.first) ? far.c.from : undefined}>
                    {far && (isMon || di === far.c.first) && (far.c.last - far.c.first < 7 ? `~${fmtH(far.c.hours)} this week` : `~${fmtH(far.c.hours)}, ${cellDates(far.c)}`)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function px(h: number) {
  return `${(Math.min(h, SCALE_MAX) / SCALE_MAX) * BAR_H}px`;
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={cn("inline-block size-2.5 rounded-sm", className)} />
      {label}
    </span>
  );
}
