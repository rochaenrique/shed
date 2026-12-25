import { addDays, todayISO, type ISODate } from "@/core/dates";
import { entry, removeEntries, viewLog, type LogEntry } from "@/core/log";
import { nudgesFor } from "@/core/markers";
import { remindersOn, toggleDoneToday } from "@/core/reminders";
import type { PlanInput, Work } from "@/core/schema";

/** What to see and tick on a day: markers on it and the next three, nudges and reminders, those ticked that day too. */
export function dayChecklist(inputs: PlanInput, log: LogEntry[], date: ISODate) {
  const v = viewLog(log);
  const ticked = (ref: string, d: string) => v.ticks.has(`${ref}@${d}`);
  const markers = inputs.markers.filter((m) => m.date >= date && m.date <= addDays(date, 3)).sort((a, b) => (a.date < b.date ? -1 : 1));
  // a nudge's tick carries the nudge's own day, so when it was ticked is the entry's time
  const tickedThen = (ref: string, d: string) => ticked(ref, d) && log.some((e) => e.kind === "tick" && e.ref === ref && e.date === d && todayISO(new Date(e.at)) === date);
  const nudges = [
    ...nudgesFor(inputs, date, ticked).map((n) => ({ ...n, on: false })),
    ...nudgesFor(inputs, date, () => false).filter((n) => tickedThen(n.ref, n.date)).map((n) => ({ ...n, on: true })),
  ];
  const reminders = remindersOn(inputs, date, v, true);
  return { markers, nudges, reminders, done: nudges.filter((n) => n.on).length + reminders.filter((r) => r.ticked).length };
}
export type DayChecklist = ReturnType<typeof dayChecklist>;

/** The log's entries that tick a nudge, or take its tick back. */
export const toggleNudge = (log: LogEntry[], n: DayChecklist["nudges"][number]): LogEntry[] =>
  n.on ? removeEntries(log, (e) => e.kind === "tick" && e.ref === n.ref && e.date === n.date) : [entry({ kind: "tick", ref: n.ref, date: n.date })];
/** The same for a reminder: a repeating one is ticked for the day; a one-off is marked done. */
export const toggleReminder = (log: LogEntry[], w: Work, date: ISODate): LogEntry[] => toggleDoneToday(log, w, date);
