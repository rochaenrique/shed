import type { ISODate } from "./dates";
import { toClock, toMinutes } from "./events";
import { unfixBlock } from "./fixed";
import { entry, type LogEntry } from "./log";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { editRange, rangePinAt, slotEnd } from "./slots";

/**
 * Skip means one thing (the user, 22 Dec 2026): not right now, do it later, give me something else. The block is
 * logged as skipped (0 hours), its time goes back into the plan, the task isn't planned again inside the time the
 * block had, and today is planned again from now, so other work takes that time.
 */

/** A task that happens at a set time (a meeting) can't go later: skipping it only says it didn't happen. */
const atSetTime = (d: Pick<PlanInput, "work">, workId: string) => !!d.work.find((w) => w.id === workId)?.setTime?.start;

/** The log's part: one entry per block. */
export function skipEntries(d: Pick<PlanInput, "work">, workId: string, date: ISODate, parts: { start: number; end: number }[]): LogEntry[] {
  const set = atSetTime(d, workId);
  return parts.map((p) => entry({ kind: "checkin", workId, date, hours: 0, block: toClock(p.start), outcome: "skipped", ...(!set && { until: p.end >= 24 * 60 ? "23:59" : toClock(p.end) }) }));
}

/** The plan's part: whether `skipBlock` has anything to change. */
export function skipChanges(d: PlanInput, workId: string, date: ISODate, parts: { start: number; end: number }[], today: ISODate): boolean {
  if (date < today || atSetTime(d, workId)) return false;
  return (date === today && d.replanFrom !== today) || parts.some((p) => pinned(d, workId, date, p));
}

const pinned = (d: PlanInput, workId: string, date: ISODate, p: { start: number; end: number }) =>
  d.locks.some((l) => l.workId === workId && l.date === date && l.start && toMinutes(l.start) >= p.start && toMinutes(l.start) < p.end);

/** The plan's part: a block fixed there is let go (a time range that made it switches the task off), and today re-plans from now. */
export function skipBlock(d: PlanInput, sched: Schedule | null, log: LogEntry[], workId: string, date: ISODate, parts: { start: number; end: number }[], today: ISODate): void {
  if (date < today || atSetTime(d, workId)) return;
  for (const p of parts) {
    const pin = rangePinAt(d, workId, date, p.start, p.end);
    const slot = pin && d.slots?.find((s) => s.id === pin.slot);
    if (slot) editRange(d, sched, log, { id: slot.id, date, start: toMinutes(slot.start), end: slotEnd(slot) }, { do: "off", workId });
    if (pinned(d, workId, date, p)) unfixBlock(d, workId, date, toClock(p.start), undefined, toClock(Math.min(p.end, 24 * 60 - 1)));
  }
  if (date === today) d.replanFrom = today;
}
