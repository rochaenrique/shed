import type { ISODate } from "./dates";
import { withGenerated } from "./generate";
import { entry, viewLog, type LogEntry } from "./log";
import { dueMinute } from "./due-time";
import { deadlineOf, deadlineTimeOf } from "./markers";
import type { PlanInput, Work } from "./schema";
import { isTimed, taskHours } from "./set-time";

/**
 * Tasks marked "done once it's over" (`doneWhenOver`, a meeting): when their
 * time has passed they are marked done in the log, as if ticked by hand, so
 * they never show as missed or overdue. Their time is over:
 *
 * - at a set day and time: when its length has passed after the start;
 * - with timed pins (a picked occurrence): when the last one ends;
 * - otherwise at its deadline: its time of day, or the end of that day.
 *
 * Each mark has a fixed id per task, so two devices make the same entry (the
 * log merges by id) and a mark you take back isn't made again.
 */
export const autoDoneId = (workId: string) => `auto-done:${workId}`;

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The day and minute (since midnight, up to 1440 and beyond) its time is over, if it has an end. */
export function overAt(input: PlanInput, w: Work): { date: ISODate; minute: number } | undefined {
  if (isTimed(w)) return { date: w.setTime.date, minute: toMin(w.setTime.start) + Math.round(taskHours(w) * 60) };
  const pins = input.locks.filter((l) => l.workId === w.id && l.start);
  if (pins.length) {
    const ends = pins.map((l) => ({ date: l.date, minute: toMin(l.start!) + Math.round(l.hours * 60) }));
    return ends.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.minute - a.minute))[0];
  }
  const dl = deadlineOf(input, w);
  return dl ? { date: dl, minute: dueMinute(deadlineTimeOf(input, w)) } : undefined;
}

/** Done marks due now for tasks that are done once over (none when nothing has ended). */
export function autoDoneEntries(input: PlanInput, log: LogEntry[], now: { date: ISODate; minute: number }): LogEntry[] {
  if (!input.work.some((w) => w.doneWhenOver)) return [];
  const v = viewLog(log);
  const seen = new Set(log.map((e) => e.id));
  const all = withGenerated(input);
  const out: LogEntry[] = [];
  for (const w of all.work) {
    // a repeating task's template isn't work itself; its copies are
    if (!w.doneWhenOver || w.repeat || v.done.has(w.id) || seen.has(autoDoneId(w.id))) continue;
    const end = overAt(all, w);
    if (!end || end.date > now.date || (end.date === now.date && end.minute > now.minute)) continue;
    out.push({ ...entry({ kind: "done", workId: w.id, date: end.date }), id: autoDoneId(w.id) });
  }
  return out;
}
