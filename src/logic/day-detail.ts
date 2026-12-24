import type { ISODate } from "@/core/dates";
import { occurrencesOn, type Occurrence } from "@/core/events";
import { dayRows } from "@/core/list-day";
import { entry, viewLog, type LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { uid } from "./ids";

/** An event on a day, the ones cancelled that day too. */
export type DayEvent = Occurrence & { cancelled?: "change" | "holiday" };

/** One day of the plan: its events and sessions, in order, and the hours its strip spans. Null for a day the plan doesn't have. */
export function dayDetail(inputs: PlanInput, sched: Schedule, date: ISODate, log: LogEntry[] = []) {
  const di = sched.days.findIndex((d) => d.date === date);
  if (di < 0) return null;
  const day = sched.days[di];
  const events: DayEvent[] = occurrencesOn(inputs, date, true);
  // the strip spans the day's windows, events and sessions, in whole hours
  const marks = [...day.windows.flat().map((m) => m / 60), ...events.flatMap((e) => [(e.start - e.before) / 60, (e.end + e.after) / 60]), ...day.sessions.flatMap((s) => [s.start, s.start + s.duration])];
  const from = Math.floor(Math.min(...(marks.length ? marks : [9])));
  const to = Math.max(from + 1, Math.ceil(Math.max(...(marks.length ? marks : [17]))));
  const rows = [...events.map((e) => ({ at: e.start / 60, kind: "event" as const, e })), ...day.sessions.map((s) => ({ at: s.start, kind: "session" as const, s }))].sort((a, b) => a.at - b.at);
  // a List day: what has no time, in the day's order
  const list = day.list && dayRows(inputs, sched, log, date, null);
  return { di, day, events, from, to, rows, list: list && [...list.rows, ...list.waiting, ...list.done].filter((t) => t.at === undefined || t.left <= 0) };
}

/** The hours logged that day, by task. */
export function loggedOn(log: LogEntry[], date: ISODate): (workId: string) => number | undefined {
  const actuals = viewLog(log).actuals;
  return (workId) => actuals.find((a) => a.workId === workId && a.date === date)?.hours;
}
/** The hours a task took that day, whatever its blocks were. */
export const logDayHours = (workId: string, date: ISODate, hours: number): LogEntry[] => [entry({ kind: "checkin", workId, date, hours, block: "day" })];

/** An event changed on one date only: cancelled, or replaced by something else in its time. Null: as it was. */
export function changeThatDay(d: PlanInput, e: Occurrence, patch: { cancel?: boolean; title?: string; category?: string } | null) {
  // one moved here from another day keeps its change under that day (and, replaced, stays here)
  const key = e.span?.on ?? e.movedFrom ?? e.date;
  d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === e.eventId && c.date === key));
  if (patch) d.eventChanges.push({ id: uid(), eventId: e.eventId, date: key, ...(e.movedFrom && !patch.cancel && { day: e.span?.date ?? e.date }), ...patch });
}
/** What replaces an event, as typed: "exam: Final" has its category before the colon. */
export function readReplacement(text: string): { category?: string; title: string } {
  const m = text.match(/^([^:]{1,30}):\s*(.+)$/);
  return m ? { category: m[1].trim(), title: m[2].trim() } : { title: text.trim() };
}
