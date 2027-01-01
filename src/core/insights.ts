import { isListDay } from "./day-kind";
import { changesSinceAccepted, seriesItem } from "./accept";
import { addDays, dateRange, daysBetweenInclusive, formatShort, weekStart, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "./dates";
import { subtract, toMinutes, total, withCommutes, type Interval } from "./events";
import { genName, generatedSource } from "./gen-name";
import { withGenerated } from "./generate";
import { isAggregate } from "./lazy";
import { acceptedTo, acceptsOf, viewLog, type Accepted, type LogEntry, type LogView } from "./log";
import { isExamCategory } from "./project-link";
import { capacityStages, type CapacityStages } from "./capacity-stages";
import { sureShort } from "./overcommit";
import { areaLookup, rangeTitle, type ReviewRange } from "./review";
import { fmtH, fmtLogged, type Schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { dueKey, withTime } from "./due-time";
import type { FreeCheck, TimeOffMiss } from "./free-check";
import { eventGives, type EventGives } from "./event-give";
import { doneOn, freeTime, fullness, isTight, type FreeTime } from "./free-time";

/**
 * Review as insight (DESIGN §8.5): where the time went, how much of the accepted plan was kept and how much it
 * changed, the room before each deadline, and a short summary written from those numbers. Pure reads. What
 * happened comes from the log and names from the plan's work, never from the schedule: a past week reads the same
 * when its tasks are no longer planned. Only the room ahead reads the schedule.
 */
export interface InsightNow {
  date: ISODate;
  /** minutes since midnight */
  minute: number;
}

/** Hours of one task, with the days they fall on: what's behind a number. */
export interface TaskHours {
  workId: string;
  name: string;
  hours: number;
  dates: ISODate[];
  /** the time of day it is due at, for work behind a deadline */
  time?: string;
  /** no longer in the plan: there is nothing to open */
  gone?: true;
}

type Named = (id: string) => { name: string; gone?: true };

/** Names from the plan's work; an occurrence no longer made goes by what made it and its date. */
export function namer(input: PlanInput): Named {
  const byId = new Map(input.work.map((w) => [w.id, w]));
  let made: Map<string, Work> | undefined;
  return (id) => {
    const own = byId.get(id);
    if (own) return { name: own.name };
    if (!id.includes("@")) return { name: "Deleted task", gone: true };
    const now = (made ??= new Map(withGenerated(input).work.map((w) => [w.id, w]))).get(id);
    if (now) return { name: now.name };
    const src = generatedSource(input, id.replace("@~", "@"));
    if (!src) return { name: "Deleted task", gone: true };
    const base = src.kind === "work" ? byId.get(src.workId)!.name : input.events.find((e) => e.id === src.eventId)!.title;
    return { name: genName(base, src.date), gone: true };
  };
}

/** Adds up hours per task, then lists them, most first. */
function tally(named: Named) {
  const by = new Map<string, { hours: number; dates: Set<ISODate> }>();
  return {
    add(id: string, hours: number, date: ISODate) {
      if (hours < 1e-9) return;
      const t = by.get(id) ?? { hours: 0, dates: new Set() };
      t.hours += hours;
      t.dates.add(date);
      by.set(id, t);
    },
    list: (): TaskHours[] => [...by].map(([workId, t]) => ({ workId, ...named(workId), hours: t.hours, dates: [...t.dates].sort() })).sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name)),
  };
}

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
/** less than this is rounding, not time */
const EPS = 0.01;

// ───────────── where the time went ─────────────

export interface WhereRow {
  /** the project's id (its top-level task); "" for hours no project has */
  id: string;
  name: string;
  color: string;
  hours: number;
  /** of all the hours logged, 0–1 */
  share: number;
  tasks: TaskHours[];
}

export interface WherePeriod extends ReviewRange {
  hours: number;
  /** per row of `rows`, in its order */
  parts: { id: string; hours: number }[];
  /** hours of events (and commutes) */
  events: number;
  tasks: TaskHours[];
}

export interface WhereTime {
  logged: number;
  loggedDays: ISODate[];
  rows: WhereRow[];
  /** logged beyond what the plan accepted for that day had for the task: part of `logged`, not beside it */
  outside: { hours: number; tasks: TaskHours[] };
  /** the calendar's hours on the days so far, each minute counted once */
  events: { category: string; hours: number; titles: { title: string; hours: number; days: number }[] }[];
  eventHours: number;
  /** the days so far that the plan covers */
  days: number;
  /** a row per day up to two weeks, else per week */
  unit: "day" | "week";
  periods: WherePeriod[];
}

/** A range longer than this is drawn by week. */
const MAX_DAY_ROWS = 14;
/** hours no project has: not one of the projects' colours */
const NO_AREA = "#8b93a1";

function whereTime(input: PlanInput, v: LogView, plans: DayPlans, range: ReviewRange, now: InsightNow, together: boolean, named: Named): WhereTime {
  const areaOf = areaLookup(input, together);
  const logged = v.actuals.filter((a) => a.date >= range.from && a.date <= range.to && a.hours > 0);
  const all = sum(logged, (a) => a.hours);
  const areas = new Map<string, { area?: Work; hours: number; tasks: ReturnType<typeof tally> }>();
  let gone = false;
  for (const a of logged) {
    const area = areaOf(a.workId);
    gone ||= !area && !a.workId.includes("@");
    const r = areas.get(area?.id ?? "") ?? { area, hours: 0, tasks: tally(named) };
    r.hours += a.hours;
    r.tasks.add(a.workId, a.hours, a.date);
    areas.set(area?.id ?? "", r);
  }
  const apart = `${together ? "In no area" : "Repeating tasks and what events make"}${gone ? ", or deleted" : ""}`;
  const rows = [...areas]
    .map(([id, r]): WhereRow => ({ id, name: r.area?.name ?? apart, color: r.area?.color ?? NO_AREA, hours: r.hours, share: r.hours / all, tasks: r.tasks.list() }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || b.hours - a.hours);

  const outside = tally(named);
  for (const a of logged) {
    const plan = plans.get(a.date);
    if (plan) outside.add(a.workId, a.hours - sum(plan.filter((x) => x.workId === a.workId), (x) => x.hours), a.date);
  }

  // the calendar, on the days so far; what overlaps counts for the event that began first
  const first = range.from > input.horizon.start ? range.from : input.horizon.start;
  const last = [range.to, input.horizon.end, now.date].sort()[0];
  const cats = new Map<string, Map<string, { hours: number; days: Set<ISODate> }>>();
  const eventsOn = new Map<ISODate, number>();
  for (const date of first <= last ? dateRange(first, last) : []) {
    let busy: Interval[] = [];
    if (date === now.date) busy = [[now.minute, 24 * 60]];
    for (const o of withCommutes(input, date)) {
      const own: Interval = [o.start, Math.min(o.end, 24 * 60)];
      const h = total(subtract([own], busy)) / 60;
      busy = [...busy, own];
      if (h <= 0) continue;
      const category = o.category.trim() || "other events";
      const cat = cats.get(category) ?? new Map<string, { hours: number; days: Set<ISODate> }>();
      cats.set(category, cat);
      const t = cat.get(o.title) ?? { hours: 0, days: new Set<ISODate>() };
      t.hours += h;
      t.days.add(date);
      cat.set(o.title, t);
      eventsOn.set(date, (eventsOn.get(date) ?? 0) + h);
    }
  }
  const events = [...cats]
    .map(([category, titles]) => ({ category, hours: sum([...titles.values()], (t) => t.hours), titles: [...titles].map(([title, t]) => ({ title, hours: t.hours, days: t.days.size })).sort((a, b) => b.hours - a.hours) }))
    .sort((a, b) => b.hours - a.hours);

  // the days so far, from where the plan or the log begins
  const loggedDays = [...new Set(logged.map((a) => a.date))].sort();
  const start = loggedDays[0] && loggedDays[0] < first ? loggedDays[0] : first;
  const end = loggedDays.length && loggedDays.at(-1)! > last ? loggedDays.at(-1)! : last;
  const unit = daysBetweenInclusive(range.from, range.to) <= MAX_DAY_ROWS ? "day" : "week";
  const periods: WherePeriod[] = [];
  for (let from = start; from <= end; ) {
    const stop = unit === "day" ? from : [addDays(weekStart(from), 6), end].sort()[0];
    const mine = logged.filter((a) => a.date >= from && a.date <= stop);
    const tasks = tally(named);
    const per = new Map<string, number>();
    for (const a of mine) {
      tasks.add(a.workId, a.hours, a.date);
      const id = areaOf(a.workId)?.id ?? "";
      per.set(id, (per.get(id) ?? 0) + a.hours);
    }
    periods.push({
      from,
      to: stop,
      hours: sum(mine, (a) => a.hours),
      parts: rows.filter((r) => per.has(r.id)).map((r) => ({ id: r.id, hours: per.get(r.id)! })),
      events: sum(dateRange(from, stop), (d) => eventsOn.get(d) ?? 0),
      tasks: tasks.list(),
    });
    from = addDays(stop, 1);
  }
  const out = outside.list();
  return {
    logged: all,
    loggedDays,
    rows,
    outside: { hours: sum(out, (t) => t.hours), tasks: out },
    events,
    eventHours: sum(events, (e) => e.hours),
    days: first <= last ? daysBetweenInclusive(first, last) : 0,
    unit,
    periods,
  };
}

// ───────────── how much of the plan was kept ─────────────

/** What became of a planned hour. `notNeeded`: the task was already finished; it counts for nothing. */
export const KEPT_KINDS = ["asPlanned", "another", "skipped", "untouched", "notNeeded"] as const;
export type KeptKind = (typeof KEPT_KINDS)[number];
type KeptHours = Record<KeptKind, number>;

export interface KeptDay extends KeptHours {
  date: ISODate;
  tasks: (KeptHours & { workId: string; name: string; gone?: true })[];
  /** nothing at all was logged that day */
  silent: boolean;
}

export interface PlanKept extends KeptHours {
  /** hours planned that were still needed: what the shares are of */
  planned: number;
  days: KeptDay[];
  /** days so far without an accepted plan of their own (none, or one that only had the week's total then) */
  noPlan: ISODate[];
  /** why there's no share to say */
  missing: "future" | "no-log" | "no-plan" | "nothing-planned" | null;
}

type Blocks = Accepted["alloc"];
export type DayPlans = Map<ISODate, Blocks>;

const inCells = (a: Accepted, d: ISODate) => !!a.cells?.some((c) => c.from <= d && d <= c.to);

/**
 * The plan standing on each day: the last one accepted that covers it (an accept starts on the day it's made, so
 * it is never one from afterwards). As Review's "planned" on earlier weeks. A day it only had by week has none.
 */
export function plansOf(accepts: Accepted[], from: ISODate, to: ISODate): DayPlans {
  const out: DayPlans = new Map();
  if (from > to) return out;
  const on = new Map<Accepted, ISODate[]>();
  for (const d of dateRange(from, to)) {
    const a = accepts.findLast((x) => x.from <= d && acceptedTo(x) >= d);
    if (!a || inCells(a, d)) continue;
    out.set(d, []);
    on.set(a, [...(on.get(a) ?? []), d]);
  }
  // one pass over each accepted plan: it holds every block of half a year
  for (const [a, days] of on) {
    const mine = new Set(days);
    for (const x of a.alloc) if (mine.has(x.date)) out.get(x.date)!.push(x);
  }
  return out;
}

const overlap = (xs: Interval[], ys: Interval[]) => total(xs) - total(subtract(xs, ys));

function keptDay(date: ISODate, plan: Blocks, v: LogView, checkins: Checkin[], input: Map<string, Work>, nowMin: number | null, named: Named, list: boolean): KeptDay {
  const day: KeptDay = { date, asPlanned: 0, another: 0, skipped: 0, untouched: 0, notNeeded: 0, tasks: [], silent: checkins.length === 0 };
  const byTask = new Map<string, Blocks>();
  for (const x of plan) byTask.set(x.workId, [...(byTask.get(x.workId) ?? []), x]);
  for (const [workId, blocks] of byTask) {
    const mine = checkins.filter((c) => c.workId === workId);
    // the time each check-in says was worked, and the time it says wasn't
    const worked: Interval[] = [];
    const cut: Interval[] = [];
    const spans = blocks.flatMap((b): Interval[] => (b.start ? [[toMinutes(b.start), toMinutes(b.start) + Math.round(b.hours * 60)]] : []));
    for (const c of mine) {
      if (!/^\d\d:\d\d$/.test(c.block)) continue;
      const at = toMinutes(c.block);
      const end = at + Math.round(c.hours * 60);
      if (c.hours > 0) worked.push([at, end]);
      const planned = spans.find(([a, b]) => a <= at && at < b);
      if (c.outcome === "skipped" || c.outcome === "partial") cut.push([end, c.until ? toMinutes(c.until) : (planned?.[1] ?? end)]);
    }
    // today, a block still ahead (or on now) isn't untouched yet
    const over = (s: Interval) => nowMin === null || s[1] <= nowMin || overlap([s], [...worked, ...cut]) > 0;
    const due = spans.filter(over);
    const untimed = nowMin === null ? sum(blocks.filter((b) => !b.start), (b) => b.hours) : 0;
    const planned = total(due) / 60 + untimed;
    if (planned < EPS) continue;
    // a List day plans at no time: whenever it was worked on, it was as planned
    const asPlanned = spans.length || !list ? overlap(due, worked) / 60 : Math.min(planned, sum(mine, (c) => c.hours));
    const another = Math.max(0, Math.min(planned - asPlanned, sum(mine, (c) => c.hours) - asPlanned));
    const rest = Math.max(0, planned - asPlanned - another);
    let finished = false;
    for (let w: string | undefined = workId; w && !finished; w = input.get(w)?.parent) finished = (v.done.get(w) ?? "9999") <= date;
    const skipped = finished ? 0 : Math.min(rest, overlap(subtract(due, worked), cut) / 60);
    const t = { asPlanned, another, skipped, untouched: finished ? 0 : rest - skipped, notNeeded: finished ? rest : 0 };
    for (const k of KEPT_KINDS) day[k] += t[k];
    day.tasks.push({ workId, ...named(workId), ...t });
  }
  return day;
}

type Checkin = LogView["checkins"] extends Map<string, infer C> ? C : never;

function planKept(input: PlanInput, v: LogView, plans: DayPlans, range: ReviewRange, now: InsightNow, named: Named): PlanKept {
  const byDate = new Map<ISODate, Checkin[]>();
  for (const c of v.checkins.values()) if (c.date >= range.from && c.date <= range.to) byDate.set(c.date, [...(byDate.get(c.date) ?? []), c]);
  const byId = new Map(input.work.map((w) => [w.id, w]));
  const days = [...plans].map(([date, plan]) => keptDay(date, plan, v, byDate.get(date) ?? [], byId, date === now.date ? now.minute : null, named, isListDay(input, date))).filter((d) => d.tasks.length);
  const first = range.from > input.horizon.start ? range.from : input.horizon.start;
  // today without a plan is a day still to accept, not a hole
  const last = [range.to, input.horizon.end, addDays(now.date, -1)].sort()[0];
  const totals = Object.fromEntries(KEPT_KINDS.map((k) => [k, sum(days, (d) => d[k])])) as KeptHours;
  const planned = totals.asPlanned + totals.another + totals.skipped + totals.untouched;
  return {
    ...totals,
    planned,
    days,
    noPlan: first <= last ? dateRange(first, last).filter((d) => !plans.has(d)) : [],
    missing: range.from > now.date ? "future" : byDate.size === 0 ? "no-log" : plans.size === 0 ? "no-plan" : planned < EPS ? "nothing-planned" : null,
  };
}

/** The tasks behind one kind of planned hour ("skipped"). */
export function keptTasks(days: KeptDay[], kind: KeptKind): TaskHours[] {
  const by = new Map<string, TaskHours>();
  for (const d of days)
    for (const t of d.tasks) {
      if (t[kind] < EPS) continue;
      const x = by.get(t.workId) ?? { workId: t.workId, name: t.name, ...(t.gone && { gone: t.gone }), hours: 0, dates: [] };
      x.hours += t[kind];
      x.dates.push(d.date);
      by.set(t.workId, x);
    }
  return [...by.values()].sort((a, b) => b.hours - a.hours);
}

// ───────────── how much the plan changed ─────────────

export interface ReplanTask {
  workId: string;
  name: string;
  gone?: true;
  /** hours that went to other days, `back` among them */
  moved: number;
  /** of those, hours from days already past: not done there, so planned again */
  back: number;
  /** hours the task gained (a new task: all of them) or lost (finished or removed: all of them) */
  more: number;
  less: number;
  kind: "new" | "finished" | "removed" | "changed";
  /** the days that lost and gained hours; days planned by week aren't named */
  from: ISODate[];
  to: ISODate[];
}

/** One accepted plan against the one accepted before it. */
export interface Replan {
  id: string;
  /** the day it was accepted, and the plan before it */
  date: ISODate;
  before: ISODate;
  moved: number;
  back: number;
  more: number;
  less: number;
  tasks: ReplanTask[];
  /** what happened in between that can move hours, from the log and the versions */
  why: string[];
}

export interface PlanChanged {
  replans: Replan[];
  moved: number;
  /** tasks whose days differ now from the accepted plan; null when the range has no today, or nothing is accepted */
  since: { date: ISODate; tasks: TaskHours[] } | null;
}

/** The plan's setup at a time (a version, history.ts), to say what was changed between two accepts. */
export interface InsightVersion {
  at: number;
  inputs: PlanInput;
}

/** Hours below this are the quarter-hour grid, not a move. */
const QUARTER = 0.25 - 1e-9;
const near0 = (h: number) => (h < QUARTER ? 0 : h);

function replan(prev: Accepted, next: Accepted, v: LogView, named: Named): Omit<Replan, "why"> {
  const end = [acceptedTo(prev), acceptedTo(next)].sort()[0];
  const rough = (d: ISODate) => inCells(prev, d) || inCells(next, d);
  interface Side {
    total: number;
    days: Map<ISODate, number>;
  }
  const was = new Map<string, Side>();
  const is = new Map<string, Side>();
  /** planned on days gone by since, per task and day */
  const past = new Map<string, Map<ISODate, number>>();
  // occurrences told one by one now and summed then (lazy.ts) are the same hours: neither new nor gone
  const summed = new Set<string>();
  const put = (into: Map<string, Side>, x: Blocks[number]) => {
    if (isAggregate(x.workId)) return void summed.add(seriesItem(x.workId)!);
    const s = into.get(x.workId) ?? { total: 0, days: new Map() };
    s.total += x.hours;
    if (!rough(x.date)) s.days.set(x.date, (s.days.get(x.date) ?? 0) + x.hours);
    into.set(x.workId, s);
  };
  for (const x of prev.alloc) {
    if (x.date < next.from) {
      const p = past.get(x.workId) ?? new Map<ISODate, number>();
      past.set(x.workId, p.set(x.date, (p.get(x.date) ?? 0) + x.hours));
    } else if (x.date <= end) put(was, x);
  }
  for (const x of next.alloc) if (x.date >= next.from && x.date <= end) put(is, x);
  const logged = new Map<string, Map<ISODate, number>>();
  for (const a of v.actuals) if (a.date >= prev.from && a.date < next.from) logged.set(a.workId, (logged.get(a.workId) ?? new Map<ISODate, number>()).set(a.date, a.hours));

  const tasks: ReplanTask[] = [];
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    if (summed.has(seriesItem(id) ?? "")) continue;
    const a = was.get(id) ?? { total: 0, days: new Map<ISODate, number>() };
    const b = is.get(id) ?? { total: 0, days: new Map<ISODate, number>() };
    const before = past.get(id);
    const done = logged.get(id);
    const missed = Math.max(0, sum([...(before?.values() ?? [])], (h) => h) - sum([...(done?.values() ?? [])], (h) => h));
    const from: ISODate[] = [];
    const to: ISODate[] = [];
    let less = 0;
    let more = 0;
    for (const d of new Set([...a.days.keys(), ...b.days.keys()])) {
      const diff = (b.days.get(d) ?? 0) - (a.days.get(d) ?? 0);
      if (diff <= -QUARTER) from.push(d);
      if (diff >= QUARTER) to.push(d);
      if (diff < 0) less -= diff;
      else more += diff;
    }
    const grow = Math.max(0, b.total - a.total);
    const shrink = Math.max(0, a.total - b.total);
    const back = near0(Math.min(grow, missed));
    if (back) for (const [d, h] of before!) if (h - (done?.get(d) ?? 0) >= QUARTER) from.push(d);
    const t: ReplanTask = {
      workId: id,
      ...named(id),
      moved: near0(Math.max(less - shrink, more - grow)) + back,
      back,
      more: near0(grow - back),
      less: near0(shrink),
      kind: !was.has(id) && !before ? "new" : is.has(id) ? "changed" : v.done.has(id) ? "finished" : "removed",
      from: from.sort(),
      to: to.sort(),
    };
    if (t.moved || t.more || t.less) tasks.push(t);
  }
  tasks.sort((x, y) => y.moved - x.moved || y.more + y.less - x.more - x.less);
  return { id: next.id, date: next.from, before: prev.from, moved: sum(tasks, (t) => t.moved), back: sum(tasks, (t) => t.back), more: sum(tasks, (t) => t.more), less: sum(tasks, (t) => t.less), tasks };
}

const TIME_FIELDS = ["horizon", "capacity", "events", "eventChanges", "holidays", "slots", "routines", "ranges", "overlaps", "places", "travel", "series"] as const;

function whyChanged(r: Omit<Replan, "why">, a: PlanInput | undefined, b: PlanInput | undefined): string[] {
  const differs = (x: unknown, y: unknown) => x !== y && JSON.stringify(x) !== JSON.stringify(y);
  const why: string[] = [];
  if (r.back) why.push("hours not done on their day");
  if (r.tasks.some((t) => t.kind === "new")) why.push("new tasks");
  if (a && b && a !== b) {
    if (differs(a.locks, b.locks)) why.push("blocks fixed or freed");
    if (TIME_FIELDS.some((k) => differs(a[k], b[k]))) why.push("events or work time changed");
    const old = new Map(a.work.map((w) => [w.id, w]));
    if (b.work.some((w) => old.has(w.id) && differs(old.get(w.id), w))) why.push("tasks edited");
  }
  return why;
}

function planChanged(sched: Schedule | null, v: LogView, accepts: Accepted[], range: ReviewRange, now: InsightNow, named: Named, versions: InsightVersion[]): PlanChanged {
  const at = (t: number) => versions.findLast((x) => x.at <= t)?.inputs;
  const replans = accepts.flatMap((next, i): Replan[] => {
    if (i === 0 || next.from < range.from || next.from > range.to) return [];
    const r = replan(accepts[i - 1], next, v, named);
    return r.tasks.length ? [{ ...r, why: whyChanged(r, at(accepts[i - 1].at), at(next.at)) }] : [];
  });
  let since: PlanChanged["since"] = null;
  if (sched && v.accepted && range.from <= now.date && now.date <= range.to) {
    const list = changesSinceAccepted(sched, v.accepted, now.date);
    since = {
      date: v.accepted.from,
      tasks: list.map((c) => ({ workId: c.workId, ...named(c.workId), hours: Math.max(sum(c.less, (x) => x.hours), sum(c.more, (x) => x.hours)), dates: [...new Set([...c.less, ...c.more].map((x) => x.date))].sort() })).sort((a, b) => b.hours - a.hours),
    };
  }
  return { replans, moved: sum(replans, (r) => r.moved), since };
}

// ───────────── room before deadlines ─────────────

export interface DeadlineRoom {
  /** work due by this day */
  date: ISODate;
  /** by this time of it (a deadline with a time); what is due any time that day has a row of its own */
  time?: string;
  /** the exam it comes before, when the day after has one */
  exam?: { title: string; date: ISODate };
  /** how much more work due by then would still fit, at most (0 when it is over) */
  room: number;
  /** hours due by then beyond the time there is */
  over: number;
  /** less free than the time left over by then: work due later needs the rest */
  later: boolean;
  /** time available from now to it, and the hours still due by it (`tasks`) */
  have: number;
  due: number;
  /** the one the status bar names: the time before it is the fullest (free-time.ts) */
  critical: boolean;
  /** how full, 0 to 1 */
  full: number;
  /** little room, in hours or for the time there is */
  tight: boolean;
  /** the solver's number, not the estimate */
  checked: boolean;
  /** inside the dates reviewed; the others are the next ones after today */
  inRange: boolean;
  tasks: TaskHours[];
}

/** With none in the range, or few, this many of the next deadlines are listed all the same. */
const NEXT_DEADLINES = 3;

/**
 * The room before each deadline from today on: the status bar's numbers (`freeTime`, free-time.ts), with the tasks due by
 * each, for the deadlines in the range, the next ones and the critical one.
 */
export function deadlineRooms(input: PlanInput, sched: Schedule | null, range: ReviewRange, today: ISODate, free: FreeTime | null, done: ReadonlyMap<string, number> = new Map(), named: Named = namer(input)): DeadlineRoom[] {
  if (!sched || !free) return [];
  const last = sched.days.at(-1)?.date ?? today;
  const t = sched.days.findIndex((d) => d.date === today && !d.frozen);
  const work = sched.buckets
    .flatMap((b, i) => {
      // (the plan's last day isn't a deadline: open-ended work ends there)
      if (b.mode !== "fixed" || b.deadline < today || (b.deadline >= last && !b.deadlineTime)) return [];
      const row = sched.alloc[i] ?? [];
      const planned = sum(row.filter((_, d) => sched.days[d].date >= today && !sched.days[d].frozen), (h) => h);
      return [{ id: b.id, by: b.deadline, time: b.deadlineTime, key: dueKey(b.deadline, b.deadlineTime), hours: planned + b.shortfall - (t < 0 ? 0 : Math.min(row[t] ?? 0, done.get(b.id) ?? 0)) }];
    })
    .filter((w) => w.hours > EPS);
  const out = free.rooms.map((r): DeadlineRoom => {
    const next = addDays(r.date, 1);
    const title = input.markers.find((m) => m.kind === "exam" && m.date === next)?.title ?? sched.days.find((d) => d.date === next)?.events.find((e) => isExamCategory(e.category))?.title;
    const mine = work.filter((w) => w.key <= r.key);
    const due = sum(mine, (w) => w.hours);
    return {
      date: r.date,
      ...(r.time && { time: r.time }),
      ...(title && !r.time && { exam: { title, date: next } }),
      room: r.free,
      over: Math.max(0, due - r.have),
      later: r.have - due - r.free >= QUARTER,
      have: r.have,
      due,
      critical: r === free.critical,
      full: fullness(r),
      tight: isTight(r),
      checked: r.checked,
      inRange: r.date >= range.from && r.date <= range.to,
      tasks: mine.map((w) => ({ workId: w.id, ...named(w.id), hours: w.hours, dates: [w.by], ...(w.time && { time: w.time }) })).sort((a, b) => dueKey(a.dates[0], a.time).localeCompare(dueKey(b.dates[0], b.time)) || b.hours - a.hours),
    };
  });
  const listed = new Set([...out.filter((r) => r.inRange || r.critical), ...out.filter((r) => !r.inRange).slice(0, Math.max(0, NEXT_DEADLINES - out.filter((r) => r.inRange).length))]);
  return out.filter((r) => listed.has(r));
}

/** "What if I take it off?": those days with no work, and what wouldn't get its time (none: it fits). */
export interface OffRow {
  key: "today" | "tomorrow" | "weekend";
  dates: ISODate[];
  /** hours the plan has available on them */
  hours: number;
  misses: (TimeOffMiss & { name: string; due?: ISODate; time?: string })[];
}

/** "before Jan 14" for work due on the eve of an exam, else "by Jan 13", "by Jan 13 18:00": the status bar's words. */
export const roomWhen = (r: Pick<DeadlineRoom, "date" | "time" | "exam">, today?: ISODate) => (r.exam ? `before ${formatShort(r.exam.date)}` : r.date === today ? (r.time ? `by ${r.time} today` : "by today") : `by ${withTime(formatShort(r.date), r.time)}`);
/** "Today 3h free of 5h", or all of it: the status bar's words. `about`: before the solver has said. */
export const todayFree = (t: NonNullable<FreeTime["today"]>, about = "") => (t.of < QUARTER ? "No hours left today" : t.free >= t.of - EPS ? `All of today free (${about}${fmtH(t.of)})` : t.free < QUARTER ? "Nothing free today" : `Today ${about}${fmtH(t.free)} free of ${fmtH(t.of)}`);
/** Which row it is in Review: a day can have several deadlines, at different times. */
export const roomId = (r: Pick<DeadlineRoom, "date" | "time">) => `room:${withTime(r.date, r.time)}`;

// ───────────── all of it, and the summary ─────────────

/** A piece of the summary; `go`: what it opens (the key of a row in Review). */
export interface SummaryPart {
  text: string;
  go?: string;
}

export interface Insights {
  range: ReviewRange;
  where: WhereTime;
  kept: PlanKept;
  changed: PlanChanged;
  rooms: DeadlineRoom[];
  /** hours of the whole plan that don't fit, and the tasks left short: the status bar's "more than you have" */
  short: { hours: number; by: ISODate | null; time?: string; tasks: TaskHours[] } | null;
  /** today's free time, the critical deadline and every room (free-time.ts); null without a schedule */
  time: FreeTime | null;
  /** null until the solver has said */
  off: OffRow[] | null;
  /** what events could give, up to where work first doesn't fit, else the critical deadline, else a week (event-give.ts) */
  gives: EventGives | null;
  /** hours no task has on each of the 7 days after today; null without a schedule */
  free: { hours: number; days: { date: ISODate; hours: number }[] } | null;
  /** the hours of the days ahead, stage by stage; null without a schedule */
  stages: CapacityStages | null;
  summary: SummaryPart[];
}

export function insights(input: PlanInput, sched: Schedule | null, log: LogEntry[], range: ReviewRange, now: InsightNow, opts: { together?: boolean; versions?: InsightVersion[]; check?: FreeCheck | null; fresh?: boolean } = {}): Insights {
  const v = viewLog(log);
  const accepts = acceptsOf(log);
  const named = namer(input);
  const plans = plansOf(accepts, range.from, range.to < now.date ? range.to : now.date);
  const where = whereTime(input, v, plans, range, now, !!opts.together, named);
  const kept = planKept(input, v, plans, range, now, named);
  const changed = planChanged(sched, v, accepts, range, now, named, opts.versions ?? []);
  const done = doneOn(v.actuals, now.date);
  const time = sched ? freeTime(input, sched, done, now, opts.check, opts.fresh) : null;
  const rooms = deadlineRooms(input, sched, range, now.date, time, done, named);
  const off =
    sched && opts.check && opts.fresh !== false
      ? opts.check.off.map((o): OffRow => ({
          ...o,
          hours: sum(sched.days.filter((d) => o.dates.includes(d.date) && !d.frozen), (d) => (d.date === now.date && time?.today ? time.today.of : d.capacity)),
          misses: o.misses.map((m) => {
            const b = sched.buckets.find((x) => x.id === m.workId);
            return { ...m, name: named(m.workId).name, ...(b && { due: b.deadline, ...(b.deadlineTime && { time: b.deadlineTime }) }) };
          }),
        }))
      : null;
  const week = sched?.days.filter((d) => d.date > now.date && d.date <= addDays(now.date, 7) && !d.frozen).map((d) => ({ date: d.date, hours: Math.max(0, d.capacity - d.allocated) }));
  const free = week?.length ? { hours: sum(week, (d) => d.hours), days: week } : null;
  const oc = sched?.overcommit;
  const short = oc && sureShort(oc) >= QUARTER ? { hours: sureShort(oc), by: oc.byWhen ?? null, ...(oc.byTime && { time: oc.byTime }), tasks: sched.buckets.filter((b) => b.shortfall > EPS).map((b) => ({ workId: b.id, ...named(b.id), hours: b.shortfall, dates: [b.deadline] })).sort((a, b) => b.hours - a.hours) } : null;
  const stages = capacityStages(input, sched, range, now.date, v.actuals, named, v.ticks, time?.critical);
  const c = time?.critical;
  const by = short?.by ? { date: short.by, ...(short.time && { time: short.time }) } : c ? { date: c.date, ...(c.time && { time: c.time }) } : { date: addDays(now.date, 6) };
  const gives = sched ? eventGives(input, now, by, v.ticks) : null;
  const x = { range, where, kept, changed, rooms, time, off, gives, short, free, stages };
  return { ...x, summary: summary(x, now, !!opts.together, areaLookup(input, !!opts.together)) };
}

export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–");

/** A project "slipped" with at least this much planned, and less than half of it done that day. */
const SLIP_HOURS = 2;

function summary(x: Omit<Insights, "summary">, now: InsightNow, together: boolean, areaOf: (id: string) => Work | undefined): SummaryPart[] {
  const { range, where, kept, changed, rooms, time, short, free, stages } = x;
  const out: SummaryPart[] = [{ text: `${rangeTitle(range)}: ` }];
  const say = (text: string, go?: string) => void out.push(go ? { text, go } : { text });
  const soFar = range.from <= now.date && now.date < range.to ? " so far" : "";
  if (range.from > now.date) say("these dates haven't come yet.");
  else if (where.logged < EPS && kept.missing === "no-log") say(`not enough logged yet to say where the time went or how much of the plan was kept.`);
  else {
    if (where.logged < EPS) say(`nothing done${soFar}.`);
    else {
      say(`${fmtLogged(where.logged)} logged`, "where:all");
      say(` on ${where.loggedDays.length} ${where.loggedDays.length === 1 ? "day" : "days"}${soFar}`);
      const [a, b, more] = where.rows;
      // (a row of its own has a longer name in Review)
      const part = (r: WhereRow) => (r.id ? r.name : together ? "work in no area" : "repeating and event tasks");
      if (!b) {
        say(", all on ");
        say(part(a), `where:${a.id}`);
      } else {
        say(more ? ", mostly " : ": ");
        say(`${part(a)} (${fmtLogged(a.hours)}, ${percent(a.share, 1)})`, `where:${a.id}`);
        say(" and ");
        say(`${part(b)} (${fmtLogged(b.hours)}, ${percent(b.share, 1)})`, `where:${b.id}`);
      }
      say(".");
    }
    if (kept.missing === "no-plan") say(" No plan was accepted for these days, so how much of it was kept can't be said.");
    else if (kept.missing === null) {
      say(" ");
      say(`${percent(kept.asPlanned, kept.planned)} of the planned hours`, "kept:asPlanned");
      say(` were done as planned (${fmtH(kept.asPlanned)} of ${fmtH(kept.planned)})`);
      const rest = [
        [kept.another, "at another time that day", "another"],
        [kept.skipped, "skipped or cut short", "skipped"],
        [kept.untouched, "not checked in", "untouched"],
      ] as const;
      rest.filter(([h]) => h >= QUARTER).forEach(([h, words, kind], i) => {
        say(i ? ", " : "; ");
        say(`${fmtH(h)} ${words}`, `kept:${kind}`);
      });
      say(".");
      // the project furthest behind, when there are others to tell it from
      const by = new Map<string, { w: Work; planned: number; done: number }>();
      for (const d of kept.days)
        for (const t of d.tasks) {
          const w = areaOf(t.workId);
          if (!w) continue;
          const r = by.get(w.id) ?? { w, planned: 0, done: 0 };
          r.done += t.asPlanned + t.another;
          r.planned += t.asPlanned + t.another + t.skipped + t.untouched;
          by.set(w.id, r);
        }
      const slipped = by.size > 1 ? [...by.values()].filter((r) => r.planned >= SLIP_HOURS && r.done < r.planned / 2).sort((a, b) => b.planned - b.done - (a.planned - a.done))[0] : undefined;
      if (slipped) say(` ${slipped.w.name} slipped: ${fmtH(slipped.done)} done of ${fmtH(slipped.planned)}.`);
    }
    if (changed.moved >= QUARTER) {
      say(" ");
      say(`${fmtH(changed.moved)} moved to other days`, `replan:${changed.replans.reduce((m, r) => (r.moved > m.moved ? r : m)).id}`);
      const n = changed.replans.filter((r) => r.moved).length;
      say(` in ${n === 1 ? "a re-plan" : `${n} re-plans`}.`);
    }
  }
  const critical = rooms.find((r) => r.critical);
  if (short) {
    say(" ");
    say(`${fmtH(short.hours)} more than you have`, "room:short");
    say(short.by ? `, first by ${withTime(formatShort(short.by), short.time)}` : "");
    const after = stages?.bottleneck?.after ?? 0;
    if (short.by && after >= QUARTER) {
      say("; ");
      say(`${fmtH(after)} free after that`, "stage:bottleneck");
    }
    say(".");
  } else {
    const about = time?.checked ? "" : "about ";
    if (time?.today && time.today.of >= QUARTER) {
      say(" ");
      say(todayFree(time.today, about), "room:today");
      say(".");
    }
    if (critical) {
      say(" ");
      say(critical.over >= QUARTER ? `${fmtH(critical.over)} too much ${roomWhen(critical, now.date)}` : `${about ? "About " : ""}${fmtH(critical.room)} free ${roomWhen(critical, now.date)}`, roomId(critical));
      say(", the critical deadline.");
    }
  }
  if (free) {
    // the one or two days that hold most of it
    const top = [...free.days].sort((a, b) => b.hours - a.hours);
    const most = [1, 2].map((n) => top.slice(0, n)).find((ds) => sum(ds, (d) => d.hours) >= free.hours * 0.6);
    say(" ");
    say(`${fmtH(free.hours)} with no task in the next 7 days`, "room:free");
    say(`${free.hours >= QUARTER && most ? `, mostly ${most.map((d) => WEEKDAY_SHORT[weekdayIndex(d.date)]).join(" and ")}` : ""}.`);
  }
  return out;
}

export const summaryText = (parts: SummaryPart[]) => parts.map((p) => p.text).join("");
