import { setTypedHours } from "@/core/day-kind";
import { uid } from "./ids";
import { formatShort, type ISODate } from "@/core/dates";
import { cellDates, cellItems, cellLabel, cellShare, farCells, type FarCell } from "@/core/far-view";
import { DEFAULT_ROUTINE, hasRoutines, routineOn } from "@/core/routines";
import { fmtH, ROUGH_NOTE, roughDay, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { matchesFind } from "./find";
import { routineColor } from "./routines";

/** The Timeline: every day of the plan with its capacity, what is planned on it and what ends there (timeline.tsx draws it). */

/** A task as a day of the Timeline names it: a deadline, or a planned finish. */
export interface DayTask {
  id: string;
  name: string;
  color: string;
}

/** The deadlines by day: those a piece of work sets itself, plus top-level work's (the plan's end without one). */
export function deadlinesOf(inputs: PlanInput) {
  const deadlines = new Map<ISODate, DayTask[]>();
  for (const b of inputs.work) {
    if (b.parent !== undefined && !b.deadline) continue;
    const dl = b.deadline ?? inputs.horizon.end;
    deadlines.set(dl, [...(deadlines.get(dl) ?? []), { id: b.id, name: b.name, color: b.color }]);
  }
  return deadlines;
}

/** The planned finishes by day, when work aims to be done before its deadline. */
export function finishesOf(sched: Schedule | null) {
  const finishes = new Map<ISODate, DayTask[]>();
  for (const b of sched?.buckets ?? []) if (b.to < b.deadline) finishes.set(b.to, [...(finishes.get(b.to) ?? []), { id: b.id, name: b.name, color: b.color }]);
  return finishes;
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

/** The weeks (or four) far out, planned as an amount: spread evenly over their days, and said once per week. */
export const farWeeks = (sched: Schedule | null): FarCell[] => farCells(sched);
/** One of them, with the hours of each task in it. */
export interface FarWeek {
  c: FarCell;
  items: number[];
}
/** Those with a day from `first` up to (not with) `end`. */
export const farWeeksIn = (sched: Schedule | null, cells: FarCell[], first: number, end: number): FarWeek[] => cells.filter((c) => c.last >= first && c.first < end).map((c) => ({ c, items: cellItems(sched!, c) }));

export interface TimelineDay {
  /** what is planned: each task's hours, and those its bar is drawn with (a far week's, shared over its days) */
  parts: { id: string; color: string; name: string; hours: number; drawn: number }[];
  /** the days are a spread of the week's hours */
  rough: boolean;
  /** in a week planned as an amount: that week's first day, and what it says once ("~21h this week") */
  far?: { from: ISODate; first: number; note: string };
  /** in one line, and with its tasks */
  label: string;
  about: string;
}
/** The day at place `di` of the plan. `weeks`: the far weeks in sight. */
export function timelineDay(sched: Schedule, di: number, weeks: FarWeek[]): TimelineDay {
  const day = sched.days[di];
  const far = weeks.find(({ c }) => di >= c.first && di <= c.last);
  const share = far ? cellShare(sched, far.c, di) : 1;
  const parts = sched.buckets
    .map((b, bi) => {
      const hours = far ? far.items[bi] : sched.alloc[bi][di];
      return { id: b.id, color: b.color, name: b.label, hours, drawn: hours * share };
    })
    .filter((s) => s.hours > 0);
  const rough = roughDay(sched, day.date);
  return {
    parts,
    rough,
    ...(far && { far: { from: far.c.from, first: far.c.first, note: far.c.last - far.c.first < 7 ? `~${fmtH(far.c.hours)} this week` : `~${fmtH(far.c.hours)}, ${cellDates(far.c)}` } }),
    label: far ? `${day.date}: planned by week, ${cellLabel(far.c)}` : `${day.date}: ${fmtH(day.allocated)} planned of ${fmtH(day.capacity)}`,
    about: `${formatShort(day.date)} — capacity ${fmtH(day.capacity)} (known ${fmtH(day.concrete)})${far ? `\n${cellLabel(far.c)}, planned by week this far out:` : rough ? `\n(${ROUGH_NOTE})` : ""}\n${parts.map((s) => `${s.name}: ${fmtH(s.hours)}`).join("\n")}`,
  };
}

/** Whether days can follow another routine than Default: then each day has a band, or the room for one. */
export const hasBands = (inputs: PlanInput) => hasRoutines(inputs);
/** The routine a day follows, as a band under it; null for Default. */
export function dayBand(inputs: PlanInput, date: ISODate): { name: string; color: string; about: string } | null {
  const r = routineOn(inputs, date);
  if (r.id === DEFAULT_ROUTINE && !r.unresolved) return null;
  return {
    name: r.name,
    color: r.unresolved ? "#f87171" : r.id ? routineColor(inputs, r.id) : "#64748b",
    about: r.unresolved ? "Two routines overlap here: pick one in Setup → Dates" : `Follows ${r.name}`,
  };
}

const paintId = (date: ISODate) => `paint-${date}`;
/** That day's hours painted over what it usually has; null takes the paint off. */
export function paintDay(d: PlanInput, date: ISODate, hours: number | null) {
  const id = paintId(date);
  d.capacity.exceptions = d.capacity.exceptions.filter((e) => e.id !== id);
  if (hours !== null) d.capacity.exceptions.push({ id, from: date, to: date, op: "set", value: hours, label: "Painted" });
  setTypedHours(d, [date], hours ?? undefined, uid);
}
export const paintedDays = (inputs: PlanInput): Set<ISODate> => new Set(inputs.capacity.exceptions.filter((e) => e.id.startsWith(paintId(""))).map((e) => e.from));
