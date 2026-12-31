import { baseDerivedHours } from "./compile";
import type { ISODate } from "./dates";
import { viewLog, type LogEntry, type LogView } from "./log";
import type { Work } from "./schema";
import { marksFor, stepsNow, type Mark, type StepNow } from "./steps";
import { hasChildren, subtreeIds } from "./work";

/**
 * How fast a task goes, read from what was marked on it and the time logged (DESIGN §8.12): what the whole would take at
 * the speed so far, against its length. By day: the log says on which day time was worked and something marked, not
 * which came first. Only information: the planner goes by the task's length.
 */

/** Marks it takes before it says anything, and hours logged. */
export const PACE_MARKS = 2;
export const PACE_HOURS = 0.5;
const EPS = 1e-6;

export interface PacePoint {
  date: ISODate;
  /** logged up to that day, with it */
  hours: number;
  /** done of the whole by then, 0 to 1 */
  part: number;
}
export interface Pace {
  id: string;
  points: PacePoint[];
  /** where it began: with something marked before any time was logged, there */
  from: { hours: number; part: number };
  logged: number;
  /** its length; null when it has none of its own */
  length: number | null;
  /** the whole at this pace */
  needs: number;
  /** more (or, below 0, less) than its length */
  over: number | null;
}
export interface TaskPace extends Pace {
  /** what a bar alone counts */
  bar: StepNow | null;
}
export interface GroupPace extends Pace {
  length: number;
  over: number;
  /** its tasks that have a pace, the most over first */
  tasks: { id: string; name: string; pace: TaskPace }[];
  /** open tasks taken as planned: nothing marked on them */
  planned: number;
}

/** A task's own length in hours; null when it has none (no length, a share of what's left). */
export function ownLength(w: Work): number | null {
  if (w.noLength) return null;
  if (w.demand.kind === "fixed") return w.demand.hours || null;
  return w.demand.kind === "derived" ? baseDerivedHours(w.demand) * w.demand.difficulty * w.demand.volume : null;
}

/** How much was marked by the end of a day. */
function partOn(items: StepNow[], marks: Mark[], date: ISODate): number {
  const at = new Map(marks.filter((m) => m.date <= date).map((m) => [m.step, m.value]));
  const timed = items.every((i) => (i.hours ?? 0) > 0);
  const weight = (i: StepNow) => (timed ? i.hours! : 1);
  return items.reduce((t, i) => t + weight(i) * (Math.min(i.max, at.get(i.id) ?? 0) / i.max), 0) / items.reduce((t, i) => t + weight(i), 0);
}
const until = (days: { date: ISODate; hours: number }[], date: ISODate) => days.reduce((s, a) => s + (a.date <= date ? a.hours : 0), 0);

/** Null when there's too little to say: two marks and half an hour, something still open, and some of it done in that time. */
export function taskPace(work: Work[], log: LogEntry[], w: Work, view: LogView = viewLog(log)): TaskPace | null {
  if (!w.steps?.items.length || w.repeat || w.reminder || view.done.has(w.id) || hasChildren(work, w.id)) return null;
  const marks = marksFor(log, w, w.id);
  if (marks.length < PACE_MARKS) return null;
  const now = stepsNow(work, log, w.id, view);
  if (!now || now.all) return null;
  const worked = view.actuals.filter((a) => a.workId === w.id);
  let from = { hours: 0, part: 0 };
  const points: PacePoint[] = [];
  for (const date of [...new Set(marks.map((m) => m.date))].sort()) {
    const p = { date, hours: until(worked, date), part: partOn(now.items, marks, date) };
    if (p.hours < EPS) from = { hours: 0, part: p.part };
    else points.push(p);
  }
  const last = points.at(-1);
  if (!last || last.hours < PACE_HOURS - EPS || last.part - from.part < EPS) return null;
  const logged = until(worked, "9999");
  const needs = Math.max(logged, last.hours + ((1 - last.part) * last.hours) / (last.part - from.part));
  const length = ownLength(w);
  return { id: w.id, points, from, logged, length, needs, over: length === null ? null : needs - length, bar: now.items.length === 1 && now.items[0].bar ? now.items[0] : null };
}

/**
 * A project's (or a group's): its tasks' together, in hours, since slides and cards can't be added up. Each task still
 * needs what its own pace says; one without marks, what is left of its length. Null while none of them has a pace.
 */
export function groupPace(work: Work[], log: LogEntry[], id: string, view: LogView = viewLog(log)): GroupPace | null {
  const ids = subtreeIds(work, id);
  const parts = work.flatMap((w) => {
    if (!ids.has(w.id) || w.repeat || w.reminder || w.status === "dropped" || w.status === "backlog" || w.status === "inbox") return [];
    const length = ownLength(w);
    if (length === null) return [];
    const days = view.actuals.filter((a) => a.workId === w.id);
    const logged = until(days, "9999");
    const done = view.done.get(w.id);
    const pace = taskPace(work, log, w, view);
    const marks = marksFor(log, w, w.id);
    const items = marks.length ? stepsNow(work, log, w.id, view)?.items : undefined;
    const needs = done !== undefined ? logged : pace ? pace.needs : Math.max(logged, length);
    /** hours of its length done by the end of a day */
    const got = (date: ISODate) => (done !== undefined && date >= done ? length : items && done === undefined ? partOn(items, marks, date) * length : Math.min(length, until(days, date)));
    return [{ w, length, days, logged, done, pace, marks, needs, got }];
  });
  const tasks = parts.flatMap((p) => (p.pace ? [{ id: p.w.id, name: p.w.name, pace: p.pace }] : [])).sort((a, b) => (b.pace.over ?? 0) - (a.pace.over ?? 0));
  const length = parts.reduce((s, p) => s + p.length, 0);
  if (!tasks.length || length < EPS) return null;
  const logged = parts.reduce((s, p) => s + p.logged, 0);
  const needs = parts.reduce((s, p) => s + p.needs, 0);
  const dates = [...new Set(parts.flatMap((p) => [...p.days.filter((a) => a.hours > 0).map((a) => a.date), ...p.marks.map((m) => m.date), ...(p.done ? [p.done] : [])]))].sort();
  const points = dates.map((date) => ({ date, hours: parts.reduce((s, p) => s + until(p.days, date), 0), part: parts.reduce((s, p) => s + p.got(date), 0) / length }));
  return { id, points, from: { hours: 0, part: 0 }, logged, length, needs, over: needs - length, tasks, planned: parts.filter((p) => p.done === undefined && !p.pace && p.length - p.logged > EPS && !hasChildren(work, p.w.id)).length };
}
