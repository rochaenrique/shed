import { archivedIds, isArchived, withoutArchived } from "./archive";
import { routineOn } from "./routines";
import { addDays, addMonths, dateRange, daysBetweenInclusive, formatMonth, formatShort, monthStart, weekStart, type ISODate } from "./dates";
import { withGenerated } from "./generate";
import { acceptedTo, acceptsOf, viewLog, type LogEntry } from "./log";
import { dueKey, duePassed } from "./due-time";
import { deadlineOf, deadlineTimeOf } from "./markers";
import { eventProject } from "./project-link";
import { reminderIds, reminderStreak } from "./reminders";
import type { Schedule } from "./schedule";
import type { Marker, PlanInput, Work } from "./schema";

/**
 * Review and lists (TODO R4.2, R4.3) over a week or any range of dates: estimated
 * vs actual per area, what's overdue, the inbox to triage, the backlog, what got
 * done, checklist streaks and the markers of the week after. Pure reads of plan,
 * schedule and log.
 */
export interface ReviewRange {
  from: ISODate;
  to: ISODate;
}

/** The ranges one press away; "Last 4 weeks" ends today, the others are whole weeks, months or the plan. */
export const REVIEW_PRESETS = [
  { key: "this-week", label: "This week" },
  { key: "last-week", label: "Last week" },
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "last-4-weeks", label: "Last 4 weeks" },
  { key: "whole-plan", label: "Whole plan" },
] as const;
export type ReviewPreset = (typeof REVIEW_PRESETS)[number]["key"];

const weekOf = (d: ISODate): ReviewRange => ({ from: weekStart(d), to: addDays(weekStart(d), 6) });
const monthOf = (d: ISODate): ReviewRange => ({ from: monthStart(d), to: addDays(addMonths(monthStart(d), 1), -1) });
const isWeek = (r: ReviewRange) => r.from === weekStart(r.from) && r.to === addDays(r.from, 6);
const isMonth = (r: ReviewRange) => r.from === monthStart(r.from) && r.to === monthOf(r.from).to;

export function presetRange(preset: ReviewPreset, today: ISODate, horizon: { start: ISODate; end: ISODate }): ReviewRange {
  switch (preset) {
    case "this-week":
      return weekOf(today);
    case "last-week":
      return weekOf(addDays(today, -7));
    case "this-month":
      return monthOf(today);
    case "last-month":
      return monthOf(addDays(monthStart(today), -1));
    case "last-4-weeks":
      return { from: addDays(today, -27), to: today };
    case "whole-plan":
      return { from: horizon.start, to: horizon.end };
  }
}

/** The range before (-1) or after (1): the next month for a month, else as many days on. */
export function stepRange(r: ReviewRange, by: 1 | -1): ReviewRange {
  if (isMonth(r)) return monthOf(addMonths(r.from, by));
  const n = daysBetweenInclusive(r.from, r.to) * by;
  return { from: addDays(r.from, n), to: addDays(r.to, n) };
}

/** What a step goes over: "week", "month", "10 days". */
export const rangeUnit = (r: ReviewRange) => (isWeek(r) ? "week" : isMonth(r) ? "month" : `${daysBetweenInclusive(r.from, r.to)} days`);

/** "Week of Dec 7 – Dec 13", "Dec 2026", "Nov 25 – Dec 22"; with the years when they differ. */
export function rangeTitle(r: ReviewRange): string {
  if (isMonth(r)) return formatMonth(r.from);
  const year = (d: ISODate) => (r.from.slice(0, 4) === r.to.slice(0, 4) ? "" : `, ${d.slice(0, 4)}`);
  return `${isWeek(r) ? "Week of " : ""}${formatShort(r.from)}${year(r.from)} – ${formatShort(r.to)}${year(r.to)}`;
}

export interface AreaRow {
  /** top-level work id (the area) */
  id: string;
  name: string;
  color: string;
  /** hours the accepted plan (or, without one, the current plan) had for these days */
  planned: number;
  /** hours checked in */
  actual: number;
}

export interface Review extends ReviewRange {
  areas: AreaRow[];
  /** hours of generated tasks (a repeat's occurrences, what events make), which `areas` leaves out */
  generated: { planned: number; actual: number };
  overdue: Work[];
  inbox: Work[];
  backlog: Work[];
  done: { work: Work; date: ISODate }[];
  streaks: { id: string; title: string; ticked: number; due: number; streak: number }[];
  nextMarkers: Marker[];
  /**
   * The range by routine (TODO "Before more days" D3): its days, hours planned and done under each,
   * so a family week reads as its own pace. One "Default" row for a week of the typical routine.
   */
  routines: { name: string; days: number; planned: number; actual: number }[];
}

/** The review of one week, from its Monday. */
export const weeklyReview = (input: PlanInput, sched: Schedule | null, log: LogEntry[], week: ISODate, today: ISODate): Review =>
  rangeReview(input, sched, log, { from: week, to: addDays(week, 6) }, today);

/**
 * The hours planned per day of a range, by item. From this week on: the accepted plan's where it has the day,
 * else the current schedule's. Before this week the schedule only holds what was logged, and the latest accept
 * starts later, so those days read the plan that was accepted then (without one, as this week's).
 */
function plannedPerDay(sched: Schedule | null, log: LogEntry[], { from, to }: ReviewRange, today: ISODate, logged: { workId: string; date: ISODate; hours: number }[]): Map<ISODate, Map<string, number>> {
  const out = new Map<ISODate, Map<string, number>>();
  const put = (date: ISODate, id: string, h: number) => {
    const day = out.get(date) ?? new Map<string, number>();
    out.set(date, day.set(id, (day.get(id) ?? 0) + h));
  };
  const accepts = acceptsOf(log);
  const latest = accepts[accepts.length - 1];
  const thisWeek = weekStart(today);
  // the plan standing on each past day, by index in `accepts`; -1: none
  const standing = new Map<ISODate, number>();
  if (from < thisWeek)
    for (const d of dateRange(from, to < thisWeek ? to : addDays(thisWeek, -1))) standing.set(d, accepts.findLastIndex((a) => a.from <= d && acceptedTo(a) >= d));
  accepts.forEach((a, i) => {
    for (const x of a.alloc) {
      if (x.date < from || x.date > to) continue;
      const s = standing.get(x.date) ?? -1;
      if (s >= 0 ? s === i : a === latest) put(x.date, x.workId, x.hours);
    }
  });
  // archived work left the schedule with what was logged on it: the same hours, from the log
  const open = new Map(logged.filter((a) => a.hours > 0).map((a) => [a.date, [] as typeof logged]));
  for (const a of logged) open.get(a.date)?.push(a);
  sched?.days.forEach((d, di) => {
    if (d.date < from || d.date > to || out.has(d.date) || (standing.get(d.date) ?? -1) >= 0) return;
    for (const a of open.get(d.date) ?? []) put(d.date, a.workId, a.hours);
    sched.buckets.forEach((b, bi) => {
      if (sched.alloc[bi][di] > 0) put(d.date, b.id, sched.alloc[bi][di]);
    });
  });
  return out;
}

/**
 * The area (top-level work) each task's hours count in: Review's areas and "where the time went" (insights.ts) share
 * it, so they never disagree. A repeating task's occurrences and what events make have none, unless counted `together`.
 */
export function areaLookup(input: PlanInput, together: boolean): (id: string) => Work | undefined {
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const area = (id: string): Work | undefined => {
    let w = byId.get(id);
    while (w?.parent && byId.get(w.parent)) w = byId.get(w.parent);
    return w;
  };
  if (!together) return area;
  const events = new Map(input.events.map((e) => [e.id, e]));
  const made = new Map(withGenerated(input).work.map((w) => [w.id, w]));
  // counted together: an occurrence is its repeating task's, and what an event makes its project's
  const madeArea = (id: string): Work | undefined => {
    // the task as made today knows its group (an event can make work for other projects); a past one no longer made goes by its owner
    for (let p = made.get(id)?.parent; p; p = made.get(p)?.parent) if (byId.has(p)) return area(p);
    const owner = id.slice(0, id.lastIndexOf("@"));
    const e = events.get(owner);
    return area(owner) ?? (e && eventProject(input, e));
  };
  return (id) => area(id) ?? madeArea(id);
}

/**
 * The review of a range. Hours on repeating tasks' occurrences and on what events make are said apart
 * (`generated`); `together` counts them in the area they belong to, and only what has none stays apart.
 */
export function rangeReview(input: PlanInput, sched: Schedule | null, log: LogEntry[], range: ReviewRange, today: ISODate, together = false): Review {
  const v = viewLog(log);
  // what is to do is only the live work's; what was done, archived work's too
  const away = archivedIds(input, log, today);
  const live = withoutArchived(input, away);
  const { from, to } = range;
  const inside = (d: ISODate) => d >= from && d <= to;
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const area = areaLookup(input, together);

  const perDay = plannedPerDay(sched, log, range, today, away.size ? v.actuals.filter((a) => isArchived(away, a.workId)) : []);
  const rows = new Map<string, AreaRow>();
  const generated = { planned: 0, actual: 0 };
  const add = (workId: string, key: "planned" | "actual", h: number) => {
    const a = area(workId);
    if (!a && h > 0) generated[key] += h;
    if (!a || h <= 0) return;
    const r = rows.get(a.id) ?? { id: a.id, name: a.name, color: a.color, planned: 0, actual: 0 };
    r[key] += h;
    rows.set(a.id, r);
  };
  for (const day of perDay.values()) for (const [id, h] of day) add(id, "planned", h);
  const donePerDay = new Map<ISODate, number>();
  for (const a of v.actuals) {
    if (!inside(a.date)) continue;
    add(a.workId, "actual", a.hours);
    donePerDay.set(a.date, (donePerDay.get(a.date) ?? 0) + a.hours);
  }

  // the same hours by routine: planned per day (accepted where it has the day), done per day
  const byRoutine = new Map<string, { name: string; days: number; planned: number; actual: number }>();
  const first = from > input.horizon.start ? from : input.horizon.start;
  const last = to < input.horizon.end ? to : input.horizon.end;
  for (const date of first <= last ? dateRange(first, last) : []) {
    const name = routineOn(input, date).name;
    const r = byRoutine.get(name) ?? { name, days: 0, planned: 0, actual: 0 };
    r.days++;
    for (const h of perDay.get(date)?.values() ?? []) r.planned += h;
    r.actual += donePerDay.get(date) ?? 0;
    byRoutine.set(name, r);
  }

  const overdue = overdueWork(live, log, today);

  // repeating reminders (the old daily checklist): how these days went, and the streak up to today
  const streaks = live.work
    .filter((w) => w.reminder && w.repeat && (w.status ?? "next") === "next")
    .map((w) => {
      const s = reminderStreak(w, from, today < to ? today : to, input.horizon.start, v);
      return { id: w.id, title: w.name, ...s };
    })
    .filter((s) => s.due > 0);

  return {
    from,
    to,
    areas: [...rows.values()].sort((a, b) => b.planned + b.actual - (a.planned + a.actual)),
    generated,
    overdue,
    inbox: live.work.filter((w) => w.status === "inbox" && !v.done.has(w.id)),
    backlog: live.work.filter((w) => w.status === "backlog" && !v.done.has(w.id)),
    done: [...v.done].filter(([, d]) => inside(d)).flatMap(([id, date]) => (byId.get(id) ? [{ work: byId.get(id)!, date }] : [])),
    streaks,
    nextMarkers: input.markers.filter((m) => m.date > to && m.date <= addDays(to, 7)).sort((a, b) => (a.date < b.date ? -1 : 1)),
    routines: [...byRoutine.values()],
  };
}

/**
 * Overdue, the one definition (task-state.ts): the deadline has passed and it isn't done, dropped or in the backlog:
 * stored tasks and generated ones (a repeat's occurrence, a task an event
 * makes) alike. Past its deadline a task gets no more time, so it waits here
 * for you: done, a new deadline, backlog, or removed. Done means marked done,
 * or as much logged as it needed. A repeating task's template isn't work itself. `minute`: now, since midnight: a
 * deadline with a time passes on its day once that time has (due-time.ts); without it only days count.
 */
export function overdueWork(input: PlanInput, log: LogEntry[], today: ISODate, minute?: number): Work[] {
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const work = withGenerated(input).work;
  const all = { ...input, work, now: { date: today } };
  const byId = new Map(work.map((w) => [w.id, w]));
  const chain = (w: Work) => {
    const out: Work[] = [];
    for (let x: Work | undefined = w; x; x = x.parent ? byId.get(x.parent) : undefined) out.push(x);
    return out;
  };
  const template = (w: Work) => !w.id.includes("@") && chain(w).some((x) => x.repeat);
  const enough = (w: Work) => w.demand.kind === "fixed" && w.demand.hours > 0 && (logged.get(w.id) ?? 0) >= w.demand.hours - 1e-9;
  // reminders aren't work: a late one shows in Today, not here
  const reminders = reminderIds(work);
  const parents = new Set(work.map((w) => w.parent));
  const leaves = work.filter((w) => !reminders.has(w.id) && (!parents.has(w.id) || w.demand.kind !== "fixed" || w.demand.hours > 0));
  return leaves.filter((w) => {
    if (template(w) || enough(w)) return false;
    const own = deadlineOf(all, w);
    const dl = own ? { date: own, time: deadlineTimeOf(all, w) } : ancestorDeadline(all, w, byId);
    const status = chain(w).find((x) => x.status)?.status ?? "next";
    return dl !== undefined && duePassed(dl.date, dl.time, today, minute) && (status === "next" || status === "inbox") && !chain(w).some((x) => v.done.has(x.id));
  });
}

function ancestorDeadline(input: PlanInput, w: Work, byId: Map<string, Work>): { date: ISODate; time?: string } | undefined {
  let best: { date: ISODate; time?: string } | undefined;
  for (let p = w.parent ? byId.get(w.parent) : undefined; p; p = p.parent ? byId.get(p.parent) : undefined) {
    const d = deadlineOf(input, p);
    const time = deadlineTimeOf(input, p);
    if (d && (!best || dueKey(d, time) < dueKey(best.date, best.time))) best = { date: d, time };
  }
  return best;
}

/** "12 in the backlog, last looked at 5 weeks ago" (`looked`: the day, by backlog-looked.ts) */
export function backlogText(n: number, looked: ISODate | undefined, today: ISODate): string {
  const days = looked ? Math.max(0, daysBetweenInclusive(looked, today) - 1) : 0;
  const ago = days === 0 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : days < 61 ? `${Math.floor(days / 7)} weeks ago` : `${Math.round(days / 30.4)} months ago`;
  return `${n} in the backlog, ${looked ? `last looked at ${ago}` : "not looked at yet"}`;
}
