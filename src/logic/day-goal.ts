import { isListDay } from "@/core/day-kind";
import type { ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { checkinKey, viewLog, workedOn, type LogEntry, type LogView } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { dayOverview } from "@/core/today";
import { createListeners, kept, onChangedOutside } from "./device";

/**
 * How far a Timeline day is (user, 27 Dec 2026). What it set out to do is what it had planned when its first work was
 * logged, and that stays: work planned for it afterwards, instead of what was done early or left undone, is overtime
 * and never moves the end. Until then the plan of the moment counts. Kept on the device, for today alone.
 */
export interface DayGoal {
  date: ISODate;
  /** hours of each task */
  work: Record<string, number>;
  /** with this many done the last block still open was ticked: that was all of it */
  met?: number;
}

const KEY = "shed.dayGoal";
const { subscribe, changed } = createListeners();
export function dayGoalText(): string {
  try {
    return kept.get(KEY) ?? "";
  } catch {
    return "";
  }
}
export function onDayGoal(l: () => void): () => void {
  const stop = subscribe(l);
  const stopOutside = onChangedOutside((k) => (k === null || k === KEY) && l());
  return () => {
    stop();
    stopOutside();
  };
}
function goalOf(text: string, date: ISODate): DayGoal | null {
  try {
    const g = JSON.parse(text) as DayGoal;
    return g?.date === date && g.work && typeof g.work === "object" && Object.values(g.work).every((h) => typeof h === "number") && sum(g.work) > 0 ? g : null;
  } catch {
    return null;
  }
}
function keepDayGoal(g: DayGoal | null) {
  const text = g ? JSON.stringify(g) : "";
  if (text === dayGoalText()) return;
  try {
    if (g) kept.set(KEY, text);
    else kept.remove(KEY);
  } catch {
    // no storage: the plan of the moment goes on counting
  }
  changed();
}

type Here = { inputs: PlanInput; sched: Schedule | null; log: LogEntry[] };
type Block = { workId: string; start: number; hours: number };
const sum = (o: Record<string, number>) => Object.values(o).reduce((s, h) => s + h, 0);
/** Something of the day's was logged, a skip too. */
const touched = (v: LogView, date: ISODate) => [...v.checkins.values()].some((c) => c.date === date);
/** From then on a goal stays: the day was touched, or a task of the goal was finished on it. Another task's tick starts nothing. */
const begun = (v: LogView, date: ISODate, goal: DayGoal | null) => touched(v, date) || Object.keys(goal?.work ?? {}).some((id) => v.done.get(id) === date);
/** The day's blocks of work, and those of them that are still to be ticked. */
function blocksOf({ inputs, sched, log }: Here, v: LogView, date: ISODate, minute: number): { all: Block[]; open: Block[] } {
  const rows = dayOverview(inputs, sched, log, date, minute, date).rows.flatMap((r) => (r.kind === "session" ? [r] : []));
  const block = (r: (typeof rows)[number]) => ({ workId: r.workId, start: r.start, hours: (r.end - r.start) / 60 });
  return { all: rows.map(block), open: rows.filter((r) => !r.status && !v.done.has(r.workId)).map(block) };
}
/** What the day has now: the hours logged, and those of the blocks not checked in. Null: it had nothing planned. */
function hasNow(here: Here, v: LogView, date: ISODate, minute: number): DayGoal | null {
  const { all, open } = blocksOf(here, v, date, minute);
  if (!all.length) return null;
  const work: Record<string, number> = {};
  const add = (id: string, h: number) => h > 0 && (work[id] = (work[id] ?? 0) + h);
  for (const x of open) add(x.workId, x.hours);
  for (const c of v.checkins.values()) if (c.date === date) add(c.workId, Math.max(0, c.hours - (c.also ?? 0)));
  return sum(work) > 0 ? { date, work } : null;
}
/** What is kept (`text`), if it is this day's, it has begun, and it isn't another plan's: that has none of its tasks. */
function keptGoal({ inputs, sched }: Here, v: LogView, date: ISODate, text: string): DayGoal | null {
  const g = goalOf(text, date);
  return g && begun(v, date, g) && Object.keys(g.work).some((id) => inputs.work.some((w) => w.id === id) || sched?.buckets.some((b) => b.id === id)) ? g : null;
}

export interface DayDone {
  goal: DayGoal;
  /** hours it set out to do */
  of: number;
  /** hours done of them, the timer's (`timed`) included; a task finished in less than its time counts for all of it */
  got: number;
  done: boolean;
}
/** `text`: what is kept (`dayGoalText`). Null: no such day in the plan, or nothing on it to do. */
export function dayDone(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number, text: string, timed = 0): DayDone | null {
  if (!sched?.days.some((d) => d.date === date)) return null;
  const here = { inputs, sched, log };
  const v = viewLog(log);
  const goal = keptGoal(here, v, date, text) ?? hasNow(here, v, date, minute);
  if (!goal) return null;
  const of = sum(goal.work);
  const logged = new Map<string, number>();
  for (const c of v.checkins.values()) if (c.date === date) logged.set(c.workId, (logged.get(c.workId) ?? 0) + c.hours);
  let got = (workedOn(v).get(date) ?? 0) + timed;
  for (const [id, h] of Object.entries(goal.work)) if (v.done.get(id) === date) got += Math.max(0, h - (logged.get(id) ?? 0));
  // (a hundredth of an hour is only rounding)
  return { goal, of, got, done: got >= of - 0.01 || (goal.met !== undefined && got >= goal.met - 0.01) };
}

/**
 * Called as the plan or the log changes. The goal is kept once the day has begun, as it was just before (`was`), or as it
 * is with nothing known of before. `mine`: whether anything was logged here just now, and whether that was work. If it
 * was the last block still open, the day is done with what was done, however much was planned. Blocks that leave the day
 * by themselves don't do that: what was missed is still to do.
 */
export function settleGoal(was: Here | null, here: Here, mine: { any: boolean; worked: boolean }, date: ISODate, minute: number) {
  // (a List day has its hours, and no goal)
  if (!here.sched || isListDay(here.inputs, date)) return;
  const v = viewLog(here.log);
  // (logged elsewhere, it is surely the same plan only when nothing but the log changed)
  const before = was?.sched && was.log !== here.log && (mine.any || was.inputs === here.inputs) ? was : null;
  const had = before && viewLog(before.log);
  if (before && had && !keptGoal(before, had, date, dayGoalText()) && !touched(had, date)) {
    const goal = hasNow(before, had, date, minute);
    if (goal && begun(v, date, goal)) keepDayGoal(goal);
    // (one of a start that was undone since)
    else if (mine.any && !goal) keepDayGoal(null);
  }
  if (!touched(v, date) && !keptGoal(here, v, date, dayGoalText())) return;
  const d = dayDone(here.inputs, here.sched, here.log, date, minute, dayGoalText());
  if (!d) return;
  let { met } = d.goal;
  if (met !== undefined && d.got < met - 0.01) met = undefined; // undone
  if (before && had && mine.worked && d.got > 0 && d.got < d.of - 0.01) {
    const { open } = blocksOf(before, had, date, minute);
    const left = open.filter((b) => !v.done.has(b.workId) && !v.checkins.has(checkinKey(b.workId, date, toClock(b.start))));
    const short = [...v.checkins.values()].some((c) => c.date === date && (c.outcome === "skipped" || c.outcome === "partial") && !v.done.has(c.workId));
    if (open.length && !left.length && !short) met = Math.min(d.got, met ?? d.got);
  }
  keepDayGoal({ date, work: d.goal.work, ...(met !== undefined && { met }) });
}
