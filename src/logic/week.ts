import { addDays, type ISODate } from "@/core/dates";
import { eventColor } from "@/core/color-rules";
import { changeNote, occurrenceLabel, toClock, withCommutes, type Occurrence } from "@/core/events";
import { cellLabel, farCells } from "@/core/far-view";
import { dayRows } from "@/core/list-day";
import { viewLog, type LogEntry } from "@/core/log";
import { hasRoutines, weekRoutines } from "@/core/routines";
import { fmtH, fmtLogged, ROUGH_NOTE, roughDay, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { daySessions, type SessionRow } from "@/core/today";

/** The Week: one week at clock times, with its events and its planned blocks (week-view.tsx draws it). */

/** A block of the week: its day, its task and its start (minutes). */
export const keyAt = (d: string, bucketIndex: number, start: number) => `${d}|${bucketIndex}|${start}`;
/** Does the block with this key, ending at `end`, hold the time another key says (same day, same task)? */
export const holds = (block: string, end: number, key: string) => {
  const [d, b, a] = block.split("|");
  const [d2, b2, x] = key.split("|");
  return d === d2 && b === b2 && Number(x) >= Number(a) && Number(x) < end;
};
export const blockKey = (sched: Schedule, workId: string, date: ISODate, start: number) => keyAt(date, sched.buckets.findIndex((b) => b.id === workId), start);

const datesOf = (week: ISODate) => Array.from({ length: 7 }, (_, i) => addDays(week, i));

/** Days far out are planned by week (coarse.ts): what those that touch this week hold ("~21h in Mar 1 – Mar 28"). */
export const plannedByWeek = (sched: Schedule, week: ISODate): string[] =>
  farCells(sched)
    .filter((c) => c.from <= addDays(week, 6) && c.to >= week)
    .map(cellLabel);

/** Which routines the week follows ("Brazil, Family"); null when the plan has none on dates. */
export const routinesOfWeek = (inputs: PlanInput, week: ISODate): string | null => (hasRoutines(inputs) ? weekRoutines(inputs, datesOf(week)).join(", ") : null);

export interface WeekEvent extends Occurrence {
  color: string;
  /** its time, and what was changed this day */
  about: string;
}
/** Each day's events and commutes, in time order. */
export const weekEvents = (inputs: PlanInput, week: ISODate): Map<ISODate, WeekEvent[]> =>
  new Map(
    datesOf(week).map((d) => [
      d,
      withCommutes(inputs, d).map((e) => {
        const note = changeNote(inputs.events, e);
        return { ...e, color: eventColor(inputs, e), about: `${e.title} ${occurrenceLabel(e)}${note ? ` · ${note.detail}` : ""}` };
      }),
    ]),
  );

export interface WeekBlock {
  /** its day */
  d: ISODate;
  s: SessionRow;
  key: string;
  workId: string;
  name: string;
  /** its name with its project */
  label: string;
  color: string;
  /** a far day (coarse.ts): the week's hours spread for display, not decided */
  rough: boolean;
  /** its task, its time and what holds for it */
  about: string;
}
/** The planned blocks, day by day: back-to-back ones of a task are one, as in Today (its `parts` are the planned ones). */
export function weekBlocks(sched: Schedule, log: LogEntry[], week: ISODate): WeekBlock[] {
  const view = viewLog(log);
  const dayOf = new Map(sched.days.map((d) => [d.date, d]));
  return datesOf(week).flatMap((d) => {
    const day = dayOf.get(d);
    const rough = roughDay(sched, d);
    return day
      ? daySessions(sched, view, day).map((s) => {
          const b = sched.buckets[s.bucketIndex];
          const about = `${b.name}: ${toClock(s.start)}–${toClock(s.end)}${s.pinned ? " (pinned)" : ""}${rough ? ` (${ROUGH_NOTE})` : ""}`;
          return { d, s, key: keyAt(d, s.bucketIndex, s.start), workId: b.id, name: b.name, label: b.label, color: b.color, rough, about };
        })
      : [];
  });
}

/** A List day of the week: what is planned with no time, in the day's order. Those you set at a time are in the grid (weekBlocks). */
export interface WeekList {
  /** "about 3h" */
  hours: string;
  rows: { workId: string; name: string; label: string; color: string; hours: string; done: boolean }[];
}
export function weekLists(inputs: PlanInput, sched: Schedule, log: LogEntry[], week: ISODate): Map<ISODate, WeekList> {
  const out = new Map<ISODate, WeekList>();
  for (const date of datesOf(week)) {
    const day = sched.days.find((d) => d.date === date);
    if (!day?.list) continue;
    const { rows, waiting, done } = dayRows(inputs, sched, log, date, null);
    const row = (t: (typeof rows)[number], isDone: boolean) => ({ workId: t.workId, name: t.name, label: t.label, color: t.color, hours: isDone ? fmtLogged(t.done) : fmtH(t.left), done: isDone });
    out.set(date, { hours: `about ${fmtH(day.listHours!.of)}`, rows: [...[...rows, ...waiting].filter((t) => t.at === undefined).map((t) => row(t, false)), ...done.map((t) => row(t, true))] });
  }
  return out;
}

export interface WeekDay {
  date: ISODate;
  /** the hours planned, once there is a plan for it */
  hours?: string;
  /** where its times are, when not at home ("Sao Paulo") */
  tz?: { zone: string; place: string };
  /** the free time, in minutes */
  windows: [number, number][];
  markers: { id: string; title: string; /** with its time */ about: string; /** a deadline or an exam */ due: boolean }[];
}
/** What each day says over its column. */
export function weekDays(inputs: PlanInput, sched: Schedule, week: ISODate): WeekDay[] {
  const dayOf = new Map(sched.days.map((d) => [d.date, d]));
  return datesOf(week).map((date) => {
    const day = dayOf.get(date);
    return {
      date,
      ...(day && { hours: fmtH(day.allocated) }),
      ...(day?.tz && { tz: { zone: day.tz, place: day.tz.split("/").pop()!.replace(/_/g, " ") } }),
      windows: day?.windows ?? [],
      markers: inputs.markers.filter((m) => m.date === date).map((m) => ({ id: m.id, title: m.title, about: `${m.title}${m.time ? ` ${m.time}` : ""}`, due: m.kind === "deadline" || m.kind === "exam" })),
    };
  });
}

/** The hours drawn: all that is in the week, at least 08–20. */
export function hoursOfWeek(sched: Schedule, days: WeekDay[], events: Map<ISODate, WeekEvent[]>): { top: number; bottom: number } {
  const dayOf = new Map(sched.days.map((d) => [d.date, d]));
  const marks = days.flatMap((d) => [
    ...d.windows.flat(),
    ...(events.get(d.date) ?? []).flatMap((e) => [e.start - e.before, e.end + e.after]),
    ...(dayOf.get(d.date)?.sessions.flatMap((s) => [s.start * 60, (s.start + s.duration) * 60]) ?? []),
  ]);
  return { top: Math.min(8, Math.floor(Math.min(...marks, 8 * 60) / 60)), bottom: Math.max(20, Math.ceil(Math.max(...marks, 20 * 60) / 60)) };
}

/** What a time range set on `day` changes besides: today's, and the rest of today is planned again. */
export function replanIfToday(d: PlanInput, day: ISODate, today: ISODate) {
  if (day === today) d.replanFrom = today;
}
