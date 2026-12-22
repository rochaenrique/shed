import type { ISODate } from "./dates";
import { toMinutes } from "./events";
import { summedOccurrence, type Schedule } from "./schedule";
import type { Lock, PlanInput } from "./schema";
import { moveSetTime } from "./set-time";

/**
 * Fixed blocks: one block of a task held at a day and time ("do this hour of
 * the essay at 16:00 on Tuesday"). The task stays planned by shed; only that
 * block is fixed. (A task that happens entirely at a set time uses `setTime`
 * instead, see set-time.ts.) Stored as a timed pin; the task's other hours on
 * the days involved are held as they are (an untimed pin), so fixing one
 * block never moves the rest of that day's time for it. Every way of fixing
 * a block goes through here: dragging in the calendar, Move in Today, Do now,
 * a time range's focus, the task editor. A change on today re-plans the rest of today.
 */

const q = (h: number) => Math.max(0, Math.round(h * 4) / 4);

/** A timed pin of a task that starts inside a block of it, [start, end) in minutes. */
const pinIn = (l: Lock, workId: string, date: ISODate, start: number, end: number) => l.workId === workId && l.date === date && !l.slot && !!l.start && toMinutes(l.start) >= start && toMinutes(l.start) < end;

/** Where the planned block starting at a time ends (a minute later when there's none: that start only). */
function blockEnd(sched: Schedule | null, workId: string, date: ISODate, start: number): number {
  const s = sched?.days.find((d) => d.date === date)?.sessions.find((x) => sched.buckets[x.bucketIndex].id === workId && Math.round(x.start * 60) === start);
  return s ? Math.round((s.start + s.duration) * 60) : start + 1;
}

/** Hours the plan gives a task on a day. */
export function dayHours(sched: Schedule | null, workId: string, date: ISODate): number {
  if (!sched) return 0;
  const bi = sched.buckets.findIndex((b) => b.id === workId);
  const di = sched.days.findIndex((d) => d.date === date);
  return bi < 0 || di < 0 ? 0 : sched.alloc[bi][di];
}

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
}

/**
 * Fix a block of a task at a day and time. Moved from another block: that
 * one's time leaves its day. New: it is one of that day's hours for the task
 * (more, if the day had fewer).
 */
export function fixBlock(d: PlanInput, sched: Schedule | null, given: FixBlock, today?: ISODate): void {
  // a summed far task (lazy.ts): its days are a week's hours spread for display, so the block goes to the
  // occurrence whose window holds the day it came from, as a new block (the next plan makes it one by one)
  const summed = sched?.buckets.find((x) => x.id === given.workId)?.summed;
  const b: FixBlock = summed ? { ...given, workId: summedOccurrence({ id: given.workId, summed }, given.from?.date ?? given.date), from: undefined } : given;
  if (today && (b.date === today || b.from?.date === today)) d.replanFrom = today;
  // the task happens entirely at a set time: this moves that time
  if (moveSetTime(d, b.workId, b.date, b.start, today)) return;
  const timed = (date: ISODate) => d.locks.filter((l) => l.workId === b.workId && l.date === date && l.start && !l.slot);
  const hold = (date: ISODate, total: number) => {
    d.locks = d.locks.filter((l) => !(l.workId === b.workId && l.date === date && !l.start && !l.slot));
    const rest = q(total - timed(date).reduce((s, l) => s + l.hours, 0));
    // 0h is kept on a day it moved away from, so the time doesn't come back there
    if (rest > 0 || date === b.from?.date) d.locks.push({ workId: b.workId, date, hours: rest });
  };
  const fromHours = b.from ? dayHours(sched, b.workId, b.from.date) : 0;
  const toHours = dayHours(sched, b.workId, b.date);
  if (b.from) {
    const { date, start, end } = b.from;
    const at = toMinutes(start);
    const until = end ? toMinutes(end) : blockEnd(sched, b.workId, date, at);
    d.locks = d.locks.filter((l) => !pinIn(l, b.workId, date, at, until));
  }
  d.locks.push({ workId: b.workId, date: b.date, hours: b.hours, start: b.start });
  if (!b.from || b.from.date === b.date) hold(b.date, Math.max(toHours, timed(b.date).reduce((s, l) => s + l.hours, 0)));
  else {
    hold(b.from.date, fromHours - b.hours);
    hold(b.date, toHours + b.hours);
  }
}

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
