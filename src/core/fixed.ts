import type { ISODate } from "./dates";
import { toMinutes } from "./events";
import type { LogEntry } from "./log";
import { summedOccurrence, type Schedule } from "./schedule";
import type { Lock, PlanInput } from "./schema";
import { moveSetTime } from "./set-time";
import { applySlot, dayHours, moveInRange, rangePinAt } from "./slots";

/**
 * Fixed blocks: one block of a task held at a day and time ("do this hour of
 * the essay at 16:00 on Tuesday"). The task stays planned by shed; only that
 * block is fixed. (A task that happens entirely at a set time uses `setTime`
 * instead, see set-time.ts.) Stored as a timed pin; the task's other hours on
 * the days involved are held as they are (an untimed pin), so fixing one
 * block never moves the rest of that day's time for it. Every way of fixing
 * a block goes through here: dragging in the calendar, Time…, Do now, the
 * task editor. A block a time range made is changed in that range (slots.ts).
 * A change on today re-plans the rest of today.
 *
 * A new length (the block's, not the task's; block-length.ts): longer takes its time from the task's later blocks,
 * that day's first; shorter gives the difference to other days (`keepToday`: that much of it to later the same day).
 */

const q = (h: number) => Math.max(0, Math.round(h * 4) / 4);

/** A timed pin of a task that starts inside a block of it, [start, end) in minutes. */
const pinIn = (l: Lock, workId: string, date: ISODate, start: number, end: number) => l.workId === workId && l.date === date && !l.slot && !!l.start && toMinutes(l.start) >= start && toMinutes(l.start) < end;

/** Where the planned block starting at a time ends (a minute later when there's none: that start only). */
function blockEnd(sched: Schedule | null, workId: string, date: ISODate, start: number): number {
  const s = sched?.days.find((d) => d.date === date)?.sessions.find((x) => sched.buckets[x.bucketIndex].id === workId && Math.round(x.start * 60) === start);
  return s ? Math.round((s.start + s.duration) * 60) : start + 1;
}

export { dayHours };

export interface FixBlock {
  workId: string;
  date: ISODate;
  /** HH:MM */
  start: string;
  hours: number;
  /**
   * The block it was moved from (drag, Move), if any, and where it ended (else the planned block's end). Every
   * pin inside it goes: back-to-back ones are drawn as one block, and it moves whole.
   */
  from?: { date: ISODate; start: string; end?: string };
  /** made shorter: hours of what was cut off that stay on this day */
  keepToday?: number;
  /** the minute it is now, on today: blocks already over and not checked in aren't time the task still has today */
  now?: number;
}

/** Hours a task still has on a day: what the plan gives it there, minus today's blocks that are over and weren't checked in. */
function hoursOn(sched: Schedule | null, workId: string, date: ISODate, over?: number): number {
  const h = dayHours(sched, workId, date);
  if (over === undefined) return h;
  const gone = blocksOf(sched, workId, date).reduce((s, x) => s + (!x.done && x.end <= over ? (x.end - x.start) / 60 : 0), 0);
  return Math.max(0, h - gone);
}

/** A task's planned blocks on a day, in minutes. */
export const blocksOf = (sched: Schedule | null, workId: string, date: ISODate) =>
  (sched?.days.find((d) => d.date === date)?.sessions ?? [])
    .filter((x) => sched!.buckets[x.bucketIndex].id === workId)
    .map((x) => ({ start: Math.round(x.start * 60), end: Math.round((x.start + x.duration) * 60), done: !!x.done, pinned: !!x.pinned }));

/** A one-off task's (or one occurrence's) length changed by `by` hours; false when it has no single length to change. */
export function growTask(d: PlanInput, workId: string, by: number, planned: number): boolean {
  const w = d.work.find((x) => x.id === workId);
  const hours = q((w?.demand.kind === "fixed" ? w.demand.hours : planned) + by);
  if (w) {
    if (w.demand.kind !== "fixed") return false;
    w.demand.hours = hours;
    // (a guess stays one, a longer one)
    delete w.workDays;
    if (w.demand.max !== undefined && w.demand.max < hours) delete w.demand.max;
    if (w.demand.min !== undefined && w.demand.min > hours) delete w.demand.min;
    return true;
  }
  if (!workId.includes("@")) return false;
  d.lengths = [...(d.lengths ?? []).filter((l) => l.workId !== workId), { workId, hours }];
  return true;
}

/**
 * Fix a block of a task at a day and time. Moved from another block: that
 * one's time leaves its day. New: it is one of that day's hours for the task
 * (more, if the day had fewer).
 */
export function fixBlock(d: PlanInput, sched: Schedule | null, given: FixBlock, today?: ISODate, log: LogEntry[] = []): void {
  // a summed far task (lazy.ts): its days are a week's hours spread for display, so the block goes to the
  // occurrence whose window holds the day it came from, as a new block (the next plan makes it one by one)
  const summed = sched?.buckets.find((x) => x.id === given.workId)?.summed;
  const b: FixBlock = summed ? { ...given, workId: summedOccurrence({ id: given.workId, summed }, given.from?.date ?? given.date), from: undefined } : given;
  if (today && (b.date === today || b.from?.date === today)) d.replanFrom = today;
  // how long the block was; an hour of it moved ("from" with no end) is as long as it was
  const was = b.from?.end ? (toMinutes(b.from.end) - toMinutes(b.from.start)) / 60 : b.hours;
  // the task happens entirely at a set time: this moves that time, and a new length is the task's
  if (moveSetTime(d, b.workId, b.date, b.start, today)) {
    if (b.from && Math.abs(was - b.hours) > 1e-6) growTask(d, b.workId, b.hours - was, was);
    return;
  }
  // a block a time range made: the range keeps it, with its new place or length; moved out, it's an ordinary block again
  if (b.from) {
    const [at, until] = [toMinutes(b.from.start), b.from.end ? toMinutes(b.from.end) : blockEnd(sched, b.workId, b.from.date, toMinutes(b.from.start))];
    const pin = rangePinAt(d, b.workId, b.from.date, at, until);
    if (pin && moveInRange(d, sched, log, pin.slot!, { workId: b.workId, date: b.date, start: toMinutes(b.start), minutes: Math.round(b.hours * 60), from: { start: at, end: at + Math.round(was * 60) } })) return;
  }
  const timed = (date: ISODate) => d.locks.filter((l) => l.workId === b.workId && l.date === date && l.start && !l.slot);
  const hold = (date: ISODate, total: number) => {
    d.locks = d.locks.filter((l) => !(l.workId === b.workId && l.date === date && !l.start && !l.slot));
    const rest = q(total - timed(date).reduce((s, l) => s + l.hours, 0));
    // 0h is kept on a day it moved away from, so the time doesn't come back there
    if (rest > 0 || date === b.from?.date) d.locks.push({ workId: b.workId, date, hours: rest });
  };
  const over = (date: ISODate) => (date === today ? b.now : undefined);
  const fromHours = b.from ? hoursOn(sched, b.workId, b.from.date, over(b.from.date)) : 0;
  // the block itself is over and wasn't counted: nothing to take it from
  const fromOver = b.from && over(b.from.date);
  const had = fromOver !== undefined && blocksOf(sched, b.workId, b.from!.date).some((x) => !x.done && x.end <= fromOver && x.start === toMinutes(b.from!.start)) ? 0 : was;
  const toHours = hoursOn(sched, b.workId, b.date, over(b.date));
  const startAt = toMinutes(b.start);
  const endAt = startAt + Math.round(b.hours * 60);
  if (b.from) {
    const { date, start, end } = b.from;
    const at = toMinutes(start);
    const until = end ? toMinutes(end) : blockEnd(sched, b.workId, date, at);
    d.locks = d.locks.filter((l) => !pinIn(l, b.workId, date, at, until));
  }
  // grown over the task's own next fixed block: one block now
  const longer = b.from ? Math.max(0, b.hours - was) : 0;
  let taken = 0;
  if (longer > 0) {
    taken = d.locks.reduce((s, l) => s + (pinIn(l, b.workId, b.date, startAt, endAt) ? l.hours : 0), 0);
    d.locks = d.locks.filter((l) => !pinIn(l, b.workId, b.date, startAt, endAt));
  }
  d.locks.push({ workId: b.workId, date: b.date, hours: b.hours, start: b.start });
  if (!b.from) hold(b.date, Math.max(toHours, timed(b.date).reduce((s, l) => s + l.hours, 0)));
  else if (b.from.date === b.date) {
    // the task's other time that day: a longer block takes from what comes after it
    const later = taken + laterToday(sched, b.workId, b.date, toMinutes(b.from.start) + Math.round(was * 60), over(b.date));
    const others = Math.max(0, fromHours - had) - Math.min(longer, later) + Math.min(Math.max(0, was - b.hours), b.keepToday ?? 0);
    hold(b.date, b.hours + Math.max(0, others));
  } else {
    hold(b.from.date, fromHours - had);
    hold(b.date, toHours + b.hours);
  }
  // other ranges that day share the time around the block
  for (const s of (d.slots ?? []).filter((s) => s.date === b.date && s.tasks?.length)) if (toMinutes(s.start) < endAt && toMinutes(s.end) > startAt) applySlot(d, s, sched, log);
}

/** Hours shed planned for a task later the same day than `after` (blocks you fixed yourself aren't taken from). */
export const laterToday = (sched: Schedule | null, workId: string, date: ISODate, after: number, now?: number) =>
  blocksOf(sched, workId, date).reduce((s, x) => s + (x.start >= after && !x.done && !x.pinned && !(now !== undefined && x.end <= now) ? (x.end - x.start) / 60 : 0), 0);

/** Is a block of a task (its minutes) fixed, or some of it? */
export const isFixed = (locks: Lock[], workId: string, date: ISODate, start: number, end: number) => locks.some((l) => pinIn(l, workId, date, start, end));

/** Unfix a block: it and that day's held hours go, and the planner decides that day again. `end`: every pin inside it. */
export function unfixBlock(d: PlanInput, workId: string, date: ISODate, start?: string, today?: ISODate, end?: string): void {
  d.locks = d.locks.filter(
    (l) => !(l.workId === workId && l.date === date && !l.slot && (start === undefined || l.start === start || !l.start || (!!end && pinIn(l, workId, date, toMinutes(start), toMinutes(end))))),
  );
  if (today && date === today) d.replanFrom = today;
}

/** A task's fixed blocks as shown: timed ones, and days whose hours are held (0h holds are bookkeeping). */
export function fixedBlocksOf(locks: Lock[], workId: string): Lock[] {
  return locks
    .filter((l) => l.workId === workId && (l.start || l.hours > 0))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "99").localeCompare(b.start ?? "99"));
}
