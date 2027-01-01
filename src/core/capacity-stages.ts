import { compileCapacity, type CompiledDay } from "./compile";
import { addDays, dateRange, daysBetweenInclusive, weekStart, type ISODate } from "./dates";
import { isTail, subtract, total, type Interval } from "./events";
import { sureShort } from "./overcommit";
import type { ReviewRange } from "./review";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { withSetTimes } from "./set-time";
import { isTight, type FreeRoom } from "./free-time";

/**
 * Capacity by planning stage (DESIGN §8.5): the hours of the days ahead, from what the routine gives to what no task
 * has, with what took each part. A pure read of the plan and its schedule. The first stages are the compile step run
 * again on the plan with less in it (no events, then only the repeating ones, …), so they follow every rule it has;
 * from "to plan" on they are the schedule's own numbers. Each step is a difference, so they always add up.
 */
export const STAGE_KEYS = ["routine", "around", "fixed", "due", "free"] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

export const STEP_KEYS = ["repeating", "oneOff", "changes", "reminders", "reserve", "gone", "outside", "fixed", "due", "other", "over"] as const;
export type StepKey = (typeof STEP_KEYS)[number];

/** Which steps lead to a stage, from the one before it (the first: from the hours set). */
export const STAGE_STEPS: Record<StageKey, readonly StepKey[]> = {
  routine: ["repeating"],
  around: ["oneOff", "changes", "reminders", "reserve", "gone"],
  fixed: ["outside", "fixed"],
  due: ["due"],
  free: ["other", "over"],
};

/** What Review and `shed_insights` call them. */
export const STAGE_NAMES: Record<StageKey, string> = {
  routine: "Your routine leaves",
  around: "After events and changes",
  fixed: "After what you fixed",
  due: "After work with a deadline",
  free: "Nothing planned, after the whole plan",
};
export const STEP_NAMES: Record<StepKey, string> = {
  repeating: "Repeating events",
  oneOff: "One-off events, and changes to the repeating ones",
  changes: "Changes to your hours on these dates",
  reminders: "Reminders and the daily checklist",
  reserve: "Kept back: approximate rules and the buffer",
  gone: "Already gone today",
  outside: "Fixed outside your work time",
  fixed: "Tasks you fixed to a day or time",
  due: "Work with a deadline",
  other: "Everything else in the plan",
  over: "More planned than the day holds",
};

/** A part of a step: a task, an event by its title, or a change to the hours. Signed as the step. */
export interface StepPart {
  name: string;
  workId?: string;
  hours: number;
  dates: ISODate[];
}

export interface StageDay {
  date: ISODate;
  /** the hours set for that weekday */
  set: number;
  /** signed: what each step takes (−) or gives (+) */
  steps: Record<StepKey, number>;
  /** what is left at the end */
  free: number;
}

export interface StagePeriod extends ReviewRange {
  days: StageDay[];
  set: number;
  steps: Record<StepKey, number>;
  /** hours there are to plan: after everything but tasks */
  toPlan: number;
  free: number;
  /** its days with time to plan and none of it left */
  full: ISODate[];
}

/** Where the plan runs out of time, over all of it, and the hours after that. */
export interface Bottleneck {
  /** short: work due by then doesn't fit; tight: little room before the critical deadline (free-time.ts) */
  kind: "short" | "tight";
  /** null: hours are missing, with no one deadline by which they are too many */
  date: ISODate | null;
  time?: string;
  /** hours missing (short) or still free (tight) by then */
  hours: number;
  /** hours no task has on the days after it, to the plan's end */
  after: number;
  /** the first of those days with a free hour or more */
  next: ISODate | null;
}

export interface CapacityStages {
  /** the days counted: those of the range from today on that the plan covers; null when it has none */
  dates: ReviewRange | null;
  /** today is one of them, counted from now (after "Re-plan from now") or whole; unset when it isn't */
  today?: "from-now" | "whole";
  set: number;
  /** hours left after each stage */
  stages: { key: StageKey; hours: number }[];
  /** the steps that took or gave time, in order, with what is behind each */
  steps: { key: StepKey; hours: number; parts: StepPart[] }[];
  unit: "day" | "week";
  periods: StagePeriod[];
  bottleneck: Bottleneck | null;
  /** the plan's first and last day */
  planStart: ISODate;
  planEnd: ISODate;
}

const EPS = 0.01;
/** less room than this holds no block */
const QUARTER = 0.25;
const MAX_DAY_ROWS = 14;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const noSteps = () => Object.fromEntries(STEP_KEYS.map((k) => [k, 0])) as Record<StepKey, number>;
const freeOf = (d: Schedule["days"][number]) => Math.max(0, d.capacity - d.allocated);

type Cap = Omit<CompiledDay, "index" | "frozen">;

/** Hours each event takes from the day's hours, by title, an overlap counted once (for the first one). */
function covered(day: Cap, open: Interval[], asTimeline?: { day: Cap; open: Interval[] }): Map<string, number> {
  const out = new Map<string, number>();
  // on a List day an event takes what it says, else what of it is in the work hours, if those are known
  if (day.list) for (const o of day.events) if (o.takes && !isTail(o)) out.set(o.title, (out.get(o.title) ?? 0) + o.takes / 60);
  if (day.list && !(day.list.clock && asTimeline)) return out;
  let left = day.list ? asTimeline!.open : open;
  for (const o of day.list ? asTimeline!.day.events.filter((x) => x.takes === undefined) : day.events) {
    const own: Interval[] = [[Math.max(0, o.start - o.before), Math.min(24 * 60, o.end + o.after)]];
    const next = subtract(left, own);
    const h = (total(left) - total(next)) / 60;
    left = next;
    if (h > 0) out.set(o.title, (out.get(o.title) ?? 0) + h);
  }
  return out;
}

export function capacityStages(input: PlanInput, sched: Schedule | null, range: ReviewRange, today: ISODate, logged: { workId: string; date: ISODate; hours: number }[], named: (id: string) => { name: string }, ticks?: Set<string>, critical: FreeRoom | null = null): CapacityStages | null {
  if (!sched?.days.length) return null;
  const planEnd = sched.days.at(-1)!.date;
  const ahead = sched.days.flatMap((d, i) => (d.date >= today && d.date >= range.from && d.date <= range.to && !d.frozen ? [{ d, i }] : []));
  const base = { unit: "day" as const, bottleneck: bottleneck(sched, today, critical), planStart: sched.days[0].date, planEnd };
  if (!ahead.length) return { ...base, dates: null, set: 0, stages: [], steps: [], periods: [] };
  const dates = { from: ahead[0].d.date, to: ahead.at(-1)!.d.date };

  // the compile step on the plan with less in it, only for these days
  const all = dateRange(dates.from, dates.to);
  const now = { ticks, now: { date: today, minute: 0 } };
  const plain: PlanInput = { ...input, eventChanges: [], holidays: [], slots: [], checklist: [], work: [], capacity: { ...input.capacity, exceptions: [], stats: [] }, modifiers: { ...input.modifiers, buffer: 0 } };
  const run = (x: PlanInput) => new Map(compileCapacity(x, all).map((d) => [d.date, d]));
  const set = run({ ...plain, events: [], commuteWork: undefined });
  const usual = run({ ...plain, events: input.events.filter((e) => !e.date) });
  const events = run({ ...plain, events: input.events, eventChanges: input.eventChanges, holidays: input.holidays });
  const hours = run({ ...plain, events: input.events, eventChanges: input.eventChanges, holidays: input.holidays, slots: input.slots, capacity: { ...input.capacity, stats: [] } });
  // List days have no clock of their own: where their events are in the work hours is read as on Timeline days
  const timeline = (x: PlanInput): PlanInput => ({ ...x, dayKind: undefined, dayKinds: undefined, routines: x.routines?.map((r) => ({ ...r, dayKind: undefined })) });
  const [clock0, clock1, clock2] = [...set.values()].some((d) => d.list?.clock) ? [run(timeline({ ...plain, events: [], commuteWork: undefined })), run(timeline({ ...plain, events: input.events.filter((e) => !e.date) })), run(timeline({ ...plain, events: input.events, eventChanges: input.eventChanges, holidays: input.holidays }))] : [];
  // approximate rules spread over their whole range: only then every day is needed
  const real = input.capacity.stats.length ? new Map(compileCapacity({ ...input, ...now }).map((d) => [d.date, d])) : run({ ...input, ...now });

  const locks = new Map<string, number>();
  const timed = new Set<ISODate>();
  for (const l of withSetTimes(input, today).locks) {
    locks.set(`${l.workId}|${l.date}`, (locks.get(`${l.workId}|${l.date}`) ?? 0) + l.hours);
    if (l.start) timed.add(l.date);
  }
  const doneToday = new Map<string, number>();
  for (const a of logged) if (a.date === today) doneToday.set(a.workId, (doneToday.get(a.workId) ?? 0) + a.hours);

  const parts = new Map<StepKey, Map<string, StepPart>>(STEP_KEYS.map((k) => [k, new Map()]));
  const part = (step: StepKey, key: string, name: string, h: number, date: ISODate, workId?: string) => {
    if (Math.abs(h) < 1e-6) return;
    const of = parts.get(step)!;
    const p = of.get(key) ?? { name, hours: 0, dates: [], ...(workId && { workId }) };
    p.hours += h;
    if (p.dates.at(-1) !== date) p.dates.push(date);
    of.set(key, p);
  };

  const days = ahead.map(({ d, i }): StageDay => {
    const at = (m: Map<ISODate, Cap>) => m.get(d.date)!;
    const [c0, c1, c2, c3, c4] = [set, usual, events, hours, real].map(at);
    const s = noSteps();
    s.repeating = c1.concrete - c0.concrete;
    s.oneOff = c2.concrete - c1.concrete;
    s.changes = c3.concrete - c2.concrete;
    s.reminders = c4.concrete - c3.concrete;
    s.reserve = c4.capacity - c4.concrete;
    // a time fixed outside the free hours adds itself to them (compile); without one, any difference is the reminders'
    const grown = d.concrete - c4.concrete;
    s[timed.has(d.date) ? "outside" : "reminders"] += grown;

    // what the tasks have on this day, apart from what is already done today
    let [fixed, due, other, done] = [0, 0, 0, 0];
    sched.buckets.forEach((b, bi) => {
      const had = sched.alloc[bi]?.[i] ?? 0;
      if (had < 1e-9) return;
      const past = d.date === today ? Math.min(had, doneToday.get(b.id) ?? 0) : 0;
      done += past;
      const mine = Math.min(had - past, locks.get(`${b.id}|${d.date}`) ?? 0);
      const rest = had - past - mine;
      const byDate = b.mode === "fixed" && (b.deadline < planEnd || !!b.deadlineTime);
      fixed += mine;
      if (byDate) due += rest;
      else other += rest;
      const name = named(b.id).name === "Deleted task" ? b.name : named(b.id).name;
      part("fixed", b.id, name, -mine, d.date, b.id);
      part(byDate ? "due" : "other", b.id, name, -rest, d.date, b.id);
    });
    [s.fixed, s.due, s.other] = [-fixed, -due, -other];
    // today: the hours already gone by, and those done
    s.gone = d.capacity - done - (c4.capacity + grown);
    s.over = Math.max(0, d.allocated - d.capacity);

    const open = c0.soft ? [[0, 24 * 60] as Interval] : c0.windows;
    const openOf = (c: Cap) => (c.soft ? [[0, 24 * 60] as Interval] : c.windows);
    const clocked = (m: Map<ISODate, Cap> | undefined) => (m && clock0 ? { day: m.get(d.date)!, open: openOf(clock0.get(d.date)!) } : undefined);
    const [before, after] = [covered(c1, open, clocked(clock1)), covered(c2, open, clocked(clock2))];
    for (const [title, h] of before) part("repeating", title, title, -h, d.date);
    part("repeating", "", "Of it, time you can work anyway", s.repeating + sum([...before.values()], (h) => h), d.date);
    for (const title of new Set([...before.keys(), ...after.keys()])) part("oneOff", title, title, (before.get(title) ?? 0) - (after.get(title) ?? 0), d.date);
    part("oneOff", "", s.oneOff + sum([...after.values()], (h) => h) - sum([...before.values()], (h) => h) > 0 ? "Of it, time you can work anyway" : "Time you can no longer work during events", s.oneOff + sum([...after.values()], (h) => h) - sum([...before.values()], (h) => h), d.date);
    const labels = input.capacity.exceptions.filter((e) => e.from <= d.date && e.to >= d.date).map((e) => e.label.trim()).filter(Boolean);
    const why = labels.join(", ") || (input.slots?.some((x) => x.kind === "clear" && x.date === d.date) ? "Time you cleared" : "Hours you changed");
    part("changes", why, why, s.changes, d.date);
    part("reminders", "", "Reminders and the daily checklist", s.reminders, d.date);
    part("reserve", "rules", "Approximate rules", c4.expected - c4.concrete, d.date);
    part("reserve", "buffer", "The buffer", c4.capacity - c4.expected, d.date);
    part("gone", "", "Earlier today", s.gone, d.date);
    part("outside", "", "Fixed at a time outside your work time", s.outside, d.date);
    part("over", "", "Tasks have more than the day holds", s.over, d.date);
    return { date: d.date, set: c0.concrete, steps: s, free: freeOf(d) };
  });

  const adding = (ds: StageDay[]) => ds.reduce((t, d) => (STEP_KEYS.forEach((k) => (t[k] += d.steps[k])), t), noSteps());
  const steps = adding(days);
  let left = sum(days, (d) => d.set);
  const stages = STAGE_KEYS.map((key) => ({ key, hours: (left += sum([...STAGE_STEPS[key]], (k) => steps[k])) }));
  const unit = daysBetweenInclusive(dates.from, dates.to) <= MAX_DAY_ROWS ? "day" : "week";
  const by = new Map<ISODate, StageDay[]>();
  for (const d of days) {
    const k = unit === "day" ? d.date : weekStart(d.date);
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  const toPlan = (d: StageDay) => d.set + sum([...STAGE_STEPS.routine, ...STAGE_STEPS.around, "outside" as const], (k) => d.steps[k]);
  return {
    ...base,
    dates,
    ...(dates.from === today && { today: input.replanFrom === today ? ("from-now" as const) : ("whole" as const) }),
    set: sum(days, (d) => d.set),
    stages,
    steps: STEP_KEYS.flatMap((key) => {
      const ps = [...parts.get(key)!.values()].filter((p) => Math.abs(p.hours) >= EPS).sort((a, b) => Math.abs(b.hours) - Math.abs(a.hours) || a.name.localeCompare(b.name));
      return Math.abs(steps[key]) >= EPS || ps.length ? [{ key, hours: steps[key], parts: ps }] : [];
    }),
    unit,
    periods: [...by.values()].map((ds) => ({
      from: ds[0].date,
      to: ds.at(-1)!.date,
      days: ds,
      set: sum(ds, (d) => d.set),
      steps: adding(ds),
      toPlan: sum(ds, toPlan),
      free: sum(ds, (d) => d.free),
      full: ds.filter((d) => toPlan(d) >= QUARTER && d.free < QUARTER).map((d) => d.date),
    })),
  };
}

function bottleneck(sched: Schedule, today: ISODate, critical: FreeRoom | null): Bottleneck | null {
  const oc = sched.overcommit;
  const tight = critical && isTight(critical) ? critical : null;
  const at = oc && sureShort(oc) >= QUARTER ? { kind: "short" as const, date: oc.byWhen, time: oc.byTime, hours: oc.byWhen ? oc.gapByWhen : oc.total } : tight ? { kind: "tight" as const, date: tight.date, time: tight.time, hours: tight.free } : null;
  if (!at) return null;
  const from = at.date && at.date >= today ? addDays(at.date, 1) : today;
  const later = sched.days.filter((d) => d.date >= from && !d.frozen);
  return { kind: at.kind, date: at.date, ...(at.time && { time: at.time }), hours: at.hours, after: sum(later, freeOf), next: later.find((d) => freeOf(d) >= 1)?.date ?? null };
}
