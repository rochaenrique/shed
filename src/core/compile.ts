import { nextSlot } from "./quick-time";
import { addDays, dateRange, daysBetweenInclusive, formatShort, inRange, weekdayIndex, weekStart, WEEKDAY_SHORT, type ISODate } from "./dates";
import type { Bucket, DayInput, Demand, PlanInput, SolveInput } from "./schema";
import { QUANTUM } from "./layout";
import { checklistMinutes } from "./markers";
import { resolveDateRefs } from "./date-ref";
import { reminderIds, reminderMinutes, withoutReminders } from "./reminders";
import { withGenerated } from "./generate";
import { asTemplates, deferUnpicked } from "./repeat";
import { farCellStarts, nearEndFor, type CoarseOptions } from "./coarse";
import { stateIds, type Aggregate, type Lazy } from "./lazy";
import { isTimed, taskHours, withSetTimes } from "./set-time";
import { dueMinute } from "./due-time";
import { onRoute } from "./places";
import { taskLabel } from "./projects";
import { subtract, toMinutes } from "./events";
import { busyIntervals, fitWindows, freedParts, freeWindows, isTail, layDay, merge, occurrencesOn, total, withCommutes, type Interval, type Occurrence } from "./events";
import { movedParts } from "./part-wait";
import { formatHours } from "./text-format";
import { flattenDeps, flattenWork, inherited } from "./work";
import { span } from "./prof";
import { hasRoutines, routineErrors, routineOn, whereAllows, type DayRoutine } from "./routines";
import { hasListDays, kindOn, type KindOfDay } from "./day-kind";
import { hoursLeft } from "./list-layout";
import { withRoughLengths } from "./rough-length";

/**
 * Compile step (DESIGN §4.1): turns layered user input into flat numbers the
 * solver can use. Pure and deterministic. Modifiers are applied here and never
 * mutate the user's base input.
 */

export interface CompiledDay {
  index: number;
  date: ISODate;
  weekday: number;
  /** capacity from the weekday template + concrete exceptions only */
  concrete: number;
  /** expected capacity after statistical rules, before buffer */
  expected: number;
  /** what the solver may allocate (after buffer) */
  capacity: number;
  /** true when this day is in the past of a re-plan and fixed to actuals */
  frozen: boolean;
  /** events on this date (after one-off changes and holidays) */
  events: Occurrence[];
  /** time blocked by events and their buffers, minutes since midnight */
  busy: Interval[];
  /** free clock windows matching `concrete` hours, minutes since midnight */
  windows: Interval[];
  /** a List day (day-kind.ts): `capacity` is its hours, and nothing on it has a clock time but events and set times */
  list?: { hours: number; typed: boolean; /** the events in its work hours came out of them */ clock?: true };
  /** true without a week grid: the windows are the day's hours laid out from 09:00, a guess */
  soft: boolean;
  /** the time zone this day's clock times are in, when not home (TODO 30) */
  tz?: string;
  /**
   * Work time on commutes (PlanInput.commuteWork): part of `capacity`, but only for tasks allowed
   * on that commute (`Bucket.commutes`). `span` is where it is (minutes, inside `windows`).
   */
  commutePools?: { from: string; to: string; span: Interval; hours: number }[];
  /** the routine this day follows, when the plan has ranges (routines.ts); `place` where you are */
  routine?: { id: string; name: string };
  place?: string;
}

export type BucketMode = "fixed" | "share" | "fill";

export interface CompiledBucket {
  index: number;
  bucket: Bucket;
  from: ISODate;
  /** last day it may get time: the deadline, or earlier with finishEarly */
  to: ISODate;
  /**
   * Its deadline has a time (due-time.ts): on that day (its index) it only uses free time before `minute`. Unset with
   * finishEarly: it is planned to end days before.
   */
  dueAt?: { day: number; minute: number };
  /** the deadline as set (capped at the horizon end), for display */
  deadline: ISODate;
  /** day indices inside the window */
  days: number[];
  mode: BucketMode;
  /** planned hours (fixed mode, includes review extra), else 0 */
  demand: number;
  /** of `demand`, what can't be cut: below this the bucket is short (= demand without a range) */
  minDemand: number;
  /** locked or logged hours up to this are not overshoot (= demand without a range) */
  maxDemand: number;
  /** of `demand`, how many must land in the review period */
  reviewHours: number;
  /** day indices of the review period */
  reviewDays: number[];
  /** share weight (share) or 0 */
  weight: number;
  /** eligible weekdays for fill */
  fillWeekdays: number[];
  minSession: number;
  maxPerDay: number;
  /** at most one day with time in any `spread` days in a row; 1 = no limit */
  spread: number;
  mixing: number;
  priority: number;
  /** ids of buckets that must be finished before this one may get time (DESIGN §3.6) */
  preds: number[];
  /** the waits for part of others it is in (CompiledPlan.gates) */
  gates: number[];
  /** earliest day index it could start, given its prerequisites (window start if none) */
  earliestStart: number;
  /** earliest day index it could be finished with nothing else scheduled; null = not inside its window */
  earliestFinish: number | null;
  /** the prerequisite that sets earliestStart, for explanations */
  waitsOn: number | null;
  /** the name with its project, "IRM · Prep Thu 3 Dec", for messages (TODO 26) */
  label: string;
  /** weekly totals: one target per calendar week instead of one over the window */
  weeks?: CompiledWeek[];
  /**
   * A summed far task (lazy.ts): its occurrences' windows, first and last day index (finish-early
   * applied; they may reach outside the plan's days). Each holds 1/n of the demand: the far cells keep each occurrence's hours inside its own
   * window (model.ts), not anywhere in their union.
   */
  occurrences?: [number, number][];
  /**
   * Compiled from today (CompileOptions.fromToday, CompiledPlan.past): the part of its window before
   * the first open day, which `days` no longer holds. Its hours there are the log's, constants in the model.
   */
  past?: {
    /** days of its window before today (where it may work: `where` applied), for rates' periods */
    days: number;
    /** hours logged on them (the log's, done work's) */
    hours: number;
    /** of `hours`, on its review days */
    review: number;
    /** the latest of them with hours, as a day index before today (-1 = yesterday), for `spread`; null if none */
    last: number | null;
    /** what they could have held (capacity, at most maxPerDay a day): edfCheck's "its window only holds" counts it, as before */
    room: number;
  };
}

export interface CompiledWeek {
  /** day indices of this week inside the window */
  days: number[];
  demand: number;
  min: number;
  max: number;
  /** compiled from today: hours logged this week before today (a week that started in the past) */
  past?: number;
}

/**
 * The settled days before the first open day, left out of the plan's `days` (CompileOptions.fromToday):
 * as compile built them (their own indices, 0 = the plan's start), and their hours from the log.
 */
export interface CompiledPast {
  days: CompiledDay[];
  /** hours keyed fixedKey(bucket, past day index): what the log (and done work) says happened */
  fixed: Map<string, number>;
}

/**
 * The hours a day has before a deadline's time, for the tasks that must fit in them together: those due by then and
 * what they wait for (DESIGN §3.8). One task's own limit is in `ceiling`.
 */
export interface DueRoom {
  day: number;
  /** the time, minutes since midnight */
  minute: number;
  /** hours before it, what is checked in or fixed later for these tasks included */
  room: number;
  buckets: number[];
  /** of them, those due by then; unset on the row that leaves a commute's work time out */
  due?: number[];
}

export interface CompiledGate {
  preds: number[];
  succs: number[];
  need: number;
  /** the first day they could be in with nothing else scheduled; null = never in the plan */
  earliest: number | null;
  /** once open, `succs` go before the rest of `preds` */
  first: boolean;
}

export interface CompiledPlan {
  input: SolveInput;
  days: CompiledDay[];
  buckets: CompiledBucket[];
  /** fixed hours keyed `${bucketIndex}:${dayIndex}` (locks and actuals) */
  fixed: Map<string, number>;
  /** lower bounds keyed like `fixed`: hours already checked in today (TODO R4.2) */
  floor: Map<string, number>;
  /** the accepted plan's hours for cells that may still change, keyed like `fixed` (absent = 0); null without one */
  accepted: Map<string, number> | null;
  /** precedence between buckets: pred must be finished before succ gets time (same day allowed) */
  deps: { pred: number; succ: number }[];
  /** waits for part of others: `succs` get time from the day `need` hours of `preds` together are in (that day included) */
  gates: CompiledGate[];
  /** upper bounds keyed like `fixed`: tasks switched off in a time range get at most this much that day */
  ceiling: Map<string, number>;
  /** deadlines with a time: what each such day has before it (absent when none has one) */
  dueRooms?: DueRoom[];
  warnings: string[];
  /** what must be resolved before the plan can be trusted (two routines' ranges overlap with no choice) */
  errors?: string[];
  /** work kept but not planned: due (or starting) after the plan ends */
  afterEnd: AfterEnd[];
  /**
   * Set when compile's lazy pass ran (CompileOptions.lazy): the near window's last day it chose, and
   * the far occurrences summed per series and cell, by their bucket's id (lazy.ts).
   */
  lazy?: { nearEnd: ISODate; aggregates: Map<string, Aggregate> };
  /**
   * Set when compiled from today (CompileOptions.fromToday): the settled days before it. `days`, the
   * buckets' days, `fixed` and the other day-keyed maps then start at the first open day (index 0).
   */
  past?: CompiledPast;
}

export interface CompileOptions {
  /**
   * Compile from today (two-level horizon, planning/two-level.md item 2): the settled days before the
   * first open day (`settledBefore`) are left out of `days` and so out of the model. Their hours come
   * from the log as constants: each bucket's `past` (demand, review, weekly totals, pace, spread) and
   * CompiledPlan.past (the days themselves, for the schedule's output and the deadline checks).
   */
  fromToday?: boolean;
  /**
   * Lazy repeats and generated work for a two-level horizon (coarse.ts, lazy.ts): the near window is
   * found from the plan's own work first; occurrences starting `coarse.lookahead` days after it and
   * later, without state of their own, are summed per series and far cell. Off when `coarse.lazy`
   * is false or the near window covers the plan.
   */
  lazy?: { coarse: CoarseOptions; today: ISODate };
}

/** A task the plan doesn't give time to because its dates are past the plan's end (extend the plan to plan it). */
export interface AfterEnd {
  workId: string;
  label: string;
  /** its deadline, or its start when it only starts after the end */
  date: ISODate;
  reason: "due" | "starts";
}

/** "due Jan 20" / "starts Jan 20" */
const afterEndWhen = (a: AfterEnd) => `${a.reason} ${formatShort(a.date)}`;

/** Several, for one line: "Essay (due Jan 20), Trip (starts Feb 2)". */
export const afterEndList = (xs: AfterEnd[], max = 4) =>
  xs
    .slice(0, max)
    .map((a) => `${a.label} (${afterEndWhen(a)})`)
    .join(", ") + (xs.length > max ? `, and ${xs.length - max} more` : "");

/** Where the task shows: "Not planned: due Jan 20, after the plan ends Dec 19 (extend the plan to plan it)." */
export const afterEndNote = (a: AfterEnd, end: ISODate) => `Not planned: ${afterEndWhen(a)}, after the plan ends ${formatShort(end)} (extend the plan to plan it).`;

/** A sitting: a task with mixing at its minimum (0) and this much or less left is done in one go. */
export const SITTING_HOURS = 1.5;

export const fixedKey = (b: number, d: number) => `${b}:${d}`;

/** `only`: these days of the plan instead of all of them (approximate rules would then spread over too few). */
export function compileCapacity(input: DayInput, only?: ISODate[]): Omit<CompiledDay, "index" | "frozen">[] {
  const { horizon, capacity, modifiers } = input;
  const dates = only ?? dateRange(horizon.start, horizon.end);
  // the routine each day follows (routines.ts): its week, zone and place; without ranges every day follows the typical week
  const routines = hasRoutines(input) ? dates.map((date) => routineOn(input, date)) : null;

  // 1. weekday template (or week grid) minus events, 2. concrete exceptions (in order)
  const lists = hasListDays(input);
  const clock = dates.map((date, di) => {
    if (lists) {
      const k = kindOn(input, date, routines?.[di]);
      if (k.kind === "list") return listClock(input, date, k, routines?.[di]);
    }
    return { ...workTime(input, date, routines?.[di], withCommutes(input, date)), list: undefined };
  });
  const concrete = dates.map((date, i) => {
    let c = clock[i].hours;
    // a List day's hours are worked out with its changes (listClock)
    if (clock[i].list) return c;
    for (const ex of capacity.exceptions) {
      if (!inRange(date, ex.from, ex.to) || ex.op === "windows") continue;
      if (ex.op === "set") c = ex.value;
      else if (ex.op === "add") c += ex.value;
      else c *= ex.value;
    }
    return clamp(c);
  });

  // 3. statistical rules, as expected value
  const expected = [...concrete];
  for (const rule of capacity.stats) {
    const idx = dates.flatMap((d, i) => (inRange(d, rule.from, rule.to) && !clock[i].list?.typed ? [i] : []));
    if (rule.kind === "fraction") {
      for (const i of idx) {
        const full = expected[i];
        expected[i] = rule.fullFraction * full + (1 - rule.fullFraction) * Math.min(full, rule.reducedHours);
      }
    } else {
      // smear count × hoursEach over the range, proportional to each day's capacity
      const total = idx.reduce((s, i) => s + expected[i], 0);
      const loss = Math.min(total, rule.count * rule.hoursEach);
      if (total > 0) for (const i of idx) expected[i] -= (loss * expected[i]) / total;
    }
  }

  // 4. buffer modifier
  return dates.map((date, i) => {
    const windows = fitWindows(clock[i].windows, concrete[i], clock[i].busy);
    const cap = clamp(expected[i] * (1 - modifiers.buffer) + (clock[i].list?.over ?? 0));
    // a commute's work time counts as far as the day's windows still hold it, and never above the day's capacity
    let pools = clock[i].pools
      .map((p) => ({ ...p, hours: subtract([p.span], subtract([p.span], windows)).reduce((a, [s0, e0]) => a + e0 - s0, 0) / 60 }))
      .filter((p) => p.hours > 1e-9);
    const total = pools.reduce((a, p) => a + p.hours, 0);
    if (total > cap) pools = pools.map((p) => ({ ...p, hours: (p.hours * cap) / total }));
    return {
      date,
      weekday: weekdayIndex(date),
      concrete: concrete[i],
      expected: clamp(expected[i]),
      capacity: cap,
      events: clock[i].events,
      busy: clock[i].busy,
      windows,
      soft: !clock[i].grid && !clock[i].real,
      ...(clock[i].list && { list: { hours: cap, typed: clock[i].list!.typed, ...(clock[i].list!.clock && { clock: true as const }) } }),
      ...(clock[i].tz && { tz: clock[i].tz }),
      ...(routines && { routine: { id: routines[i].id, name: routines[i].name } }),
      ...(routines?.[i].place && { place: routines[i].place }),
      ...(pools.length && { commutePools: pools }),
    };
  });
}

/**
 * The time a day has for work: its week less its events (with places, its commutes too), what is cleared, a trip's
 * travel and reminders' minutes, up to the day's limit. A Timeline day is laid out in it; a List day has as many hours.
 */
function workTime(input: DayInput, date: ISODate, rt: DayRoutine | undefined, events: Occurrence[]) {
  // a cleared slot is no-work time, like an event
  const cleared = (input.slots ?? []).filter((s) => s.date === date && s.kind === "clear").map((s) => [toMinutes(s.start), toMinutes(s.end)] as Interval);
  const busy = cleared.length ? merge([...busyIntervals(events), ...cleared]) : busyIntervals(events);
  const wd = weekdayIndex(date);
  const week = rt?.week ?? input.capacity;
  // a dated change with clock windows replaces the typical day (TODO 30); the last one covering the date wins
  const win = [...input.capacity.exceptions].reverse().find((ex) => ex.op === "windows" && inRange(date, ex.from, ex.to));
  const free = win
    ? (() => {
        const ws = subtract(
          (win.windows ?? []).map((x) => [toMinutes(x.slice(0, 5)), toMinutes(x.slice(6, 11))] as Interval),
          busy,
        );
        return { windows: ws, hours: ws.reduce((a, [s0, e0]) => a + e0 - s0, 0) / 60 };
      })()
    : freeWindows(week.weekGrid?.[wd], week.weekday[wd], busy);
  // a trip's travel days: free time only from when you arrive on its first day, until you leave on its last
  const r = rt?.range;
  const travel: Interval[] = [
    ...(r?.arrive && r.from === date ? [[0, toMinutes(r.arrive)] as Interval] : []),
    ...(r?.leave && r.to === date ? [[toMinutes(r.leave), 24 * 60] as Interval] : []),
  ];
  if (travel.length) {
    free.windows = subtract(free.windows, travel);
    free.hours = free.windows.reduce((a, [s0, e0]) => a + e0 - s0, 0) / 60;
  }
  // "work during it": that part of an event is time to work, inside the window or not; at part capacity
  // only that much of it is open, from when the work starts (work 30m during a 1h lunch: its first 30m).
  // Opening all of it and counting only the share let the day's trim cut elsewhere, so a session could
  // fill 45m of a lunch meant to give 30m (TODO 8b, 16 Dec 2026)
  for (const part of freedParts(events)) {
    const extra = firstMinutes(subtract(part.spans, free.windows), Math.round(total(part.spans) * part.factor));
    if (!extra.length) continue;
    free.windows = merge([...free.windows, ...extra]);
    free.hours += total(extra) / 60;
  }
  // work on a commute ("uni → home: work 30m"): the first part of the trip is time to work, kept for the
  // tasks allowed on that commute (model.ts); the rest of the trip stays busy
  const pools: { from: string; to: string; span: Interval }[] = [];
  for (const o of events) {
    if (!o.commute?.work) continue;
    const others = busyIntervals(events.filter((x) => x !== o));
    const span = subtract([[o.start, Math.min(o.end, o.start + o.commute.work)]], merge([...others, ...free.windows]))[0];
    if (!span || span[1] - span[0] < 5) continue;
    free.windows = merge([...free.windows, span]);
    free.hours += (span[1] - span[0]) / 60;
    pools.push({ from: o.commute.from, to: o.commute.to, span });
  }
  // reminders' minutes (the old daily checklist) come off the day; never planned as time (TODO 21)
  const left = Math.max(0, free.hours - (checklistMinutes(input.checklist, date) + (input.reminded?.get(date) ?? reminderMinutes(input.work, date, input.horizon.start, input.ticks, input.now?.date))) / 60);
  // work hours: at most this much work, wherever the window leaves room
  const cap = week.workCap?.[wd];
  const hours = cap === null || cap === undefined ? left : Math.min(left, cap);
  return { events, busy, windows: fitWindows(free.windows, hours, busy), hours, real: !!win, tz: win?.tz ?? rt?.tz, pools, grid: !!week.weekGrid };
}

/**
 * Whether the events in a List day's work hours come out of them, as on a Timeline day (user, 31 Dec 2026). Not from
 * hours you typed, nor in a plan that is only so many hours a day (`plan-hours-only`): nothing says when you work there.
 */
const byClock = (input: DayInput, k: KindOfDay, rt: DayRoutine | undefined) => k.kind === "list" && k.hours === undefined && (input.dayKind !== "list" || !!(rt?.week ?? input.capacity).weekGrid);

/**
 * A List day's hours: typed, or what the day has for work (`workTime`, with the dated changes). An event that says what
 * it takes takes that, wherever it is in the day; typed hours lose only that and the reminders' minutes. The window only
 * holds the hours (from midnight, so a deadline's time that day leaves room for them): nothing is laid out in it.
 */
function listClock(input: DayInput, date: ISODate, k: KindOfDay, rt: DayRoutine | undefined) {
  const events = occurrencesOn(input, date).sort((a, b) => a.start - b.start);
  const clock = byClock(input, k, rt);
  let base = k.hours;
  if (base === undefined) {
    const week = rt?.week ?? input.capacity;
    const wd = weekdayIndex(date);
    // (commutes take their time too, and work on one is for certain tasks only, so it isn't the list's)
    base = clock ? workTime({ ...input, commuteWork: undefined }, date, rt, withCommutes(input, date).filter((o) => o.takes === undefined).map(({ commute, ...o }) => (commute ? { ...o, commute: { ...commute, work: undefined } } : o))).hours : Math.min(week.weekday[wd], week.workCap?.[wd] ?? Infinity);
    for (const ex of input.capacity.exceptions) {
      if (!inRange(date, ex.from, ex.to)) continue;
      if (ex.op === "set") base = ex.value;
      else if (ex.op === "add") base += ex.value;
      else if (ex.op === "mul") base *= ex.value;
      else if (!clock) base = (ex.windows ?? []).reduce((s, x) => s + toMinutes(x.slice(6, 11)) - toMinutes(x.slice(0, 5)), 0) / 60;
    }
  }
  const hours = clamp(base - (clock ? eventTakes(input, date, events) : listTakes(input, date, events)));
  const tz = rt?.tz;
  return { events, busy: [] as Interval[], windows: [[0, Math.round(hours * 60)]] as Interval[], hours, real: false, tz, pools: [] as { from: string; to: string; span: Interval }[], grid: false, list: { typed: k.hours !== undefined, clock, over: k.over ?? 0 } };
}

/** Minutes an event takes from a List day: what it says, else what of it is in the day's work hours. */
export function takesFromList(input: DayInput, date: ISODate, o: Occurrence): number {
  if (isTail(o) && o.takes !== undefined) return 0;
  if (o.takes !== undefined) return o.takes;
  const rt = hasRoutines(input) ? routineOn(input, date) : undefined;
  if (!byClock(input, kindOn(input, date, rt), rt)) return 0;
  // (without the day's limit, which would hide it)
  const free = { ...input, capacity: { ...input.capacity, workCap: undefined }, slots: [], checklist: [], reminded: undefined, work: [] };
  const week = rt?.week && { ...rt, week: { ...rt.week, workCap: undefined } };
  const hours = (events: Occurrence[]) => workTime(free, date, week ?? rt, events).hours;
  return Math.max(0, Math.round((hours([]) - hours([o])) * 60));
}

/** Hours a List day loses to the events that take time from it, and to its reminders. */
export function listTakes(input: DayInput, date: ISODate, events = occurrencesOn(input, date)): number {
  return eventTakes(input, date, events) + remindersTake(input, date);
}
const remindersTake = (input: DayInput, date: ISODate) => (checklistMinutes(input.checklist, date) + (input.reminded?.get(date) ?? reminderMinutes(input.work, date, input.horizon.start, input.ticks, input.now?.date))) / 60;
/** Of them, the events' part: hours. */
export const eventTakes = (input: DayInput, date: ISODate, events = occurrencesOn(input, date)): number => events.reduce((s, o) => s + (isTail(o) ? 0 : (o.takes ?? 0)), 0) / 60;

/** The hours a day is offered as a List day: what it has for work, after events and limits (docs/list-days-plan.md §1). What an event says it takes comes off after. */
export function offeredHours(input: DayInput, date: ISODate): number {
  const day = { from: date, to: date, id: "", kind: "list" as const };
  const [d] = compileCapacity({ ...input, dayKinds: [day], capacity: { ...input.capacity, stats: [] } }, [date]);
  return Math.floor(clamp((d?.concrete ?? 0) + listTakes(input, date)) * 4 + 1e-6) / 4;
}

/** Collapse a demand spec to hours over a window of `windowDays` days. null = elastic. */
export function demandHours(demand: Demand, windowDays: number): number | null {
  switch (demand.kind) {
    case "fixed":
      return demand.hours;
    case "derived":
      return baseDerivedHours(demand) * demand.difficulty * demand.volume;
    case "rate":
      return demand.hours * (windowDays / (demand.per === "week" ? 7 : 30.4375));
    case "share":
    case "fill":
      return null;
  }
}

/**
 * [min, max] around the planned hours: range estimates on fixed demand, per
 * unit on derived demand (`10 topics x 1h-2h`), per period on rates.
 */
export function demandRange(dm: Demand, planned: number, windowDays: number): [number, number] {
  if (dm.kind === "fixed") return [dm.min !== undefined ? Math.min(dm.min, planned) : planned, dm.max !== undefined ? Math.max(dm.max, planned) : planned];
  if (dm.kind === "derived") {
    const f = dm.difficulty * dm.volume;
    const lo = dm.items.reduce((s, it) => s + it.units * (it.minPerUnit ?? it.hoursPerUnit), 0) * f;
    const hi = dm.items.reduce((s, it) => s + it.units * (it.maxPerUnit ?? it.hoursPerUnit), 0) * f;
    return [Math.min(lo, planned), Math.max(hi, planned)];
  }
  if (dm.kind === "rate") {
    const periods = windowDays / (dm.per === "week" ? 7 : 30.4375);
    return [Math.min(dm.min ?? dm.hours, dm.hours) * periods, Math.max(dm.max ?? dm.hours, dm.hours) * periods];
  }
  return [planned, planned];
}

export function baseDerivedHours(demand: Extract<Demand, { kind: "derived" }>): number {
  return demand.items.reduce((s, it) => s + it.units * it.hoursPerUnit, 0);
}

/**
 * The first day still open to planning: days before it are settled, fixed to
 * what the log says happened (0 if nothing). Days before today are always
 * settled once today is inside the plan (unless `planAhead`), so editing the
 * plan re-plans from today and never puts work on days already gone. An
 * explicit `replanFrom` (re-plan from now) can only move it later.
 */
export function settledBefore(input: Pick<PlanInput, "replanFrom" | "horizon" | "planAhead">, today: ISODate | undefined): ISODate | undefined {
  const auto = !input.planAhead && today && today > input.horizon.start ? (today > input.horizon.end ? addDays(input.horizon.end, 1) : today) : undefined;
  return [input.replanFrom, auto].filter((x): x is string => !!x).sort().pop();
}

/** Commutes that don't fit in their gap, and travel times not set, from the first open day on. */
function travelWarnings(input: PlanInput, days: { date: ISODate }[], from: ISODate | undefined): string[] {
  if (!input.places?.length) return [];
  const tight = new Map<string, string[]>();
  const unknown = new Set<string>();
  for (const d of days) {
    if (from && d.date < from) continue;
    const l = layDay(input, d.date);
    for (const t of l.tight) {
      const k = `${t.from} → ${t.to} takes ${t.minutes}m`;
      tight.set(k, [...(tight.get(k) ?? []), `${WEEKDAY_SHORT[weekdayIndex(d.date)]} ${formatShort(d.date)} (${t.gap}m gap)`]);
    }
    for (const u of l.unknown) unknown.add(u);
  }
  return [
    ...[...tight].map(([k, ds]) => `Not enough time to get there: ${k}, but on ${ds.slice(0, 4).join(", ")}${ds.length > 4 ? ` and ${ds.length - 4} more` : ""} there's less. Move something, or fix a time.`),
    ...[...unknown].map((u) => `No travel time between ${u.split("|").join(" and ")}: set one in Places (counted as no time for now).`),
  ];
}

/**
 * Routines (flexible events) that couldn't move clear of a fixed event, from
 * the first open day on: one warning per routine, with its days.
 */
function stuckRoutines(input: PlanInput, days: { date: ISODate; events: Occurrence[] }[], from: ISODate | undefined): string[] {
  const byRoutine = new Map<string, { title: string; days: string[]; with: Set<string> }>();
  for (const d of days) {
    if (from && d.date < from) continue;
    for (const o of d.events) {
      if (!o.stuck) continue;
      const r = byRoutine.get(o.eventId) ?? { title: o.title, days: [], with: new Set<string>() };
      r.days.push(`${WEEKDAY_SHORT[weekdayIndex(d.date)]} ${formatShort(d.date)}`);
      r.with.add(o.stuck);
      byRoutine.set(o.eventId, r);
    }
  }
  return [...byRoutine.entries()].map(([id, r]) => {
    const f = input.events.find((e) => e.id === id)?.flex;
    const range = f ? ` (it may move ${[f.earlier && `${f.earlier}m earlier`, f.later && `${f.later}m later`].filter(Boolean).join(" and ") || "0m"})` : "";
    const shown = r.days.slice(0, 4).join(", ") + (r.days.length > 4 ? ` and ${r.days.length - 4} more` : "");
    return `${r.title} can't move clear of ${[...r.with].join(", ")} on ${shown}${range}, so it overlaps. Let it move further, or fix its time on those days.`;
  });
}

export function compile(raw: SolveInput, opts: CompileOptions = {}): CompiledPlan {
  // a deadline that follows a marker reads the marker's date
  // and work generated from events (TODO 8, 12) joins the plan here
  // an occurrence whose day is still to be picked waits at the end of its window
  // a task at a time you set is pinned there; one waiting for its time is held like a repeat's (set-time.ts)
  // reminders are never planned; a task waiting for one waits for its day (reminders.ts)
  // a deadline or start that follows a marker, an event or another task reads its date (date-ref.ts)
  const refs = resolveDateRefs(raw, raw.now?.date ?? raw.horizon.start);
  // a task without a length, or as many work days, gets its hours (rough-length.ts)
  const base = withRoughLengths(withoutReminders(refs.input, raw.done), () => compileCapacity(refs.input));
  const lazy = opts.lazy ? span("compile.lazy", () => lazyPass(base, raw, opts.lazy!)) : undefined;
  const input = span("compile.expand", () => withSetTimes(deferUnpicked(withGenerated(base, lazy), raw.now?.date), raw.now?.date));
  const warnings: string[] = [...refs.warnings];
  const settled = settledBefore(input, input.now?.date);
  const days: CompiledDay[] = span("compile.capacity", () => compileCapacity(input)).map((d, index) => ({
    ...d,
    index,
    frozen: settled !== undefined && d.date < settled,
  }));
  const dayOf = new Map(days.map((d) => [d.date, d.index]));
  const { horizon } = input;
  // the day-by-day warnings (a routine that can't move clear, a commute that doesn't fit): with a two-level
  // horizon only for the near window (coarse.ts nearWarnings), whose days are planned at clock times
  const nearOnly = !!opts.lazy && opts.lazy.coarse.nearWarnings !== false;
  const dayWarnings = (ds: CompiledDay[]) => [
    ...span("compile.stuckRoutines", () => stuckRoutines(input, ds, settled)),
    ...span("compile.travelWarnings", () => travelWarnings(input, ds, settled)),
  ];
  if (!nearOnly) warnings.push(...dayWarnings(days));

  const { buckets, afterEnd, doneOn } = span("compile.buckets", () => compileBuckets(input, days, warnings));
  if (lazy?.made.size) span("compile.aggregates", () => fitAggregates(input, days, buckets, lazy.made));
  if (nearOnly) {
    const o = opts.lazy!;
    const until = lazy ? lazy.nearEnd : nearEndFor(buckets, raw.done, o.coarse, o.today, horizon.end, raw.accepted?.near);
    warnings.unshift(...dayWarnings(until ? days.filter((d) => d.date <= until) : days));
  }

  const bucketOf = new Map(buckets.map((b) => [b.bucket.id, b.index]));
  const fixed = new Map<string, number>();
  const put = (workId: string, date: ISODate, h: number) => {
    const b = bucketOf.get(workId);
    const d = dayOf.get(date);
    if (b === undefined || d === undefined) return;
    fixed.set(fixedKey(b, d), (fixed.get(fixedKey(b, d)) ?? 0) + h);
  };
  // Past days of a re-plan are fixed to what actually happened (0 if nothing logged).
  for (const day of days) if (day.frozen) for (const b of buckets) fixed.set(fixedKey(b.index, day.index), 0);
  for (const a of input.actuals) if (settled && a.date < settled) put(a.workId, a.date, a.hours);
  for (const l of input.locks) {
    const d = dayOf.get(l.date);
    if (d !== undefined && days[d].frozen) continue; // actuals win over locks in the past
    put(l.workId, l.date, l.hours);
  }
  // a time you set is time you spend: where it falls outside the day's free time
  // (evening, a day off, over an event) the day grows by it instead of losing work time
  for (const day of days) {
    if (day.frozen || day.soft) continue;
    const spans = input.locks
      .filter((l) => l.start && l.date === day.date && bucketOf.has(l.workId) && doneOn(l.workId) === undefined)
      .map((l) => [toMinutes(l.start!), Math.min(24 * 60, toMinutes(l.start!) + Math.round(l.hours * 60))] as Interval);
    if (!spans.length) continue;
    const extra = subtract(merge(spans), day.windows);
    const h = extra.reduce((a, [s0, e0]) => a + e0 - s0, 0) / 60;
    if (h <= 1e-9) continue;
    day.windows = merge([...day.windows, ...extra]);
    day.concrete += h;
    day.expected += h;
    day.capacity += h;
  }

  for (const b of buckets) {
    // done work is history only: every day holds exactly what was logged (0 elsewhere), re-plan or not
    if (doneOn(b.bucket.id) === undefined) continue;
    const logged = new Map<string, number>();
    for (const a of input.actuals) if (a.workId === b.bucket.id) logged.set(a.date, (logged.get(a.date) ?? 0) + a.hours);
    for (const day of days) fixed.set(fixedKey(b.index, day.index), logged.get(day.date) ?? 0);
  }

  // re-planning from now (TODO R4.2): today keeps what was checked in and only the free time after now
  const floor = new Map<string, number>();
  const now = input.now;
  if (now && (input.replanFrom === now.date || days[dayOf.get(now.date) ?? -1]?.list)) {
    const di = dayOf.get(now.date);
    if (di !== undefined) {
      const day = days[di];
      const logged = input.actuals.filter((a) => a.date === now.date);
      for (const a of logged) {
        const b = bucketOf.get(a.workId);
        if (b !== undefined && a.hours > 0) floor.set(fixedKey(b, di), (floor.get(fixedKey(b, di)) ?? 0) + a.hours);
      }
      // the rest of the day starts at the quarter hour now is at, or just past (a few minutes' grace)
      const from = nextSlot(now.minute);
      // a List day has its hours less what was worked, whatever the time is
      const rest = day.list ? hoursLeft(day.capacity, input.worked?.get(now.date) ?? logged.reduce((s, a) => s + a.hours, 0)) : 0;
      const after = day.list ? (rest > 0 ? [[from, from + Math.round(rest * 60)] as [number, number]] : []) : day.windows.flatMap(([a, b]): [number, number][] => (b <= from ? [] : [[Math.max(a, from), b]]));
      const left = after.reduce((s, [a, b]) => s + b - a, 0) / 60;
      const done = logged.reduce((s, a) => s + (day.list && !bucketOf.has(a.workId) ? 0 : a.hours), 0);
      const cap = day.list ? done + left : Math.min(day.capacity, done + left);
      Object.assign(day, { capacity: cap, expected: day.list ? cap : Math.min(day.expected, done + left), windows: after });
    }
  }
  // the accepted plan, for cells the solver may still move
  let accepted: Map<string, number> | null = null;
  if (input.accepted) {
    accepted = new Map();
    const from = maxDate(input.accepted.from, settled ?? horizon.start);
    // only work the accepted plan knew about: a new task has nothing to stay close to
    const known = new Set([...input.accepted.hours.keys()].map((k) => k.split("|")[0]));
    for (const b of buckets)
      for (const d of b.days) {
        if (!known.has(b.bucket.id)) continue;
        if (days[d].date < from || fixed.has(fixedKey(b.index, d))) continue;
        // past what the accepted plan covered (the end moved later): not accepted, so no pull toward 0
        if (input.accepted.to && days[d].date > input.accepted.to) continue;
        accepted.set(fixedKey(b.index, d), input.accepted.hours.get(`${b.bucket.id}|${days[d].date}`) ?? 0);
      }
  }

  const ceiling = new Map<string, number>();
  // skipped there: at most what fits in the day's other free time (and what it already has that day)
  for (const [k, spans] of input.skips ?? []) {
    const [workId, date] = k.split("|");
    const [b, d] = [bucketOf.get(workId), dayOf.get(date)];
    // (on a List day a skipped task goes to the end of the list: dayOrders)
    if (b === undefined || d === undefined || days[d].frozen || days[d].list) continue;
    const room = subtract(days[d].windows, merge(spans)).reduce((s, [x, y]) => s + y - x, 0) / 60;
    ceiling.set(fixedKey(b, d), Math.floor(room * 4 + 1e-9) / 4 + (floor.get(fixedKey(b, d)) ?? 0));
  }
  // switched off in a time range: at most what it had outside the range that day
  for (const s of input.slots ?? []) {
    if (s.kind === "clear") continue;
    const d = dayOf.get(s.date);
    if (d === undefined || days[d].list) continue;
    for (const k of s.skip ?? []) {
      const b = bucketOf.get(k.workId);
      if (b !== undefined) ceiling.set(fixedKey(b, d), Math.min(ceiling.get(fixedKey(b, d)) ?? Infinity, k.max));
    }
  }

  // due at a time of day: that day, only its free time before it
  const beforeDue = dueLimits(input, days, buckets, fixed, floor, doneOn, dayOf);
  for (const b of buckets) {
    const at = b.dueAt;
    if (!at || fixed.has(fixedKey(b.index, at.day)) || days[at.day].windows.every(([, e]) => e <= at.minute)) continue;
    const k = fixedKey(b.index, at.day);
    ceiling.set(k, Math.min(ceiling.get(k) ?? Infinity, Math.floor(beforeDue(at.day, at.minute, [b.index]) * 4 + 1e-9) / 4));
  }
  if (base.work.some((w) => w.deadlineTime)) warnings.push(...lateFixed(base, input, days, buckets, beforeDue, dayOf, doneOn));

  const { deps, gates } = span("compile.deps", () => compileDeps(input, days, buckets, fixed, doneOn, warnings, ceiling));
  const dueRooms = dueTogether(days, buckets, beforeDue);
  const errors = hasRoutines(input) ? routineErrors(input) : [];
  const plan: CompiledPlan = { input, days, buckets, fixed, floor, accepted, deps, gates, ceiling, ...(dueRooms.length && { dueRooms }), warnings, afterEnd, ...(errors.length && { errors }), ...(lazy && { lazy: { nearEnd: lazy.nearEnd, aggregates: lazy.made } }) };
  return opts.fromToday ? span("compile.cutPast", () => cutPast(plan)) : plan;
}

/** Hours a day has before `minute` for these tasks together (`pools` false: without any commute's work time). */
type BeforeDue = (day: number, minute: number, set: number[], pools?: boolean) => number;

/**
 * Deadlines with a time (due-time.ts): sets each task's `dueAt`, and gives back what a day has before a time: its
 * windows up to then, less what is fixed there for other tasks, at the share of its windows the day counts (a buffer,
 * work hours); plus the tasks' own hours checked in or fixed later that day, which take none of it.
 */
function dueLimits(input: SolveInput, days: CompiledDay[], buckets: CompiledBucket[], fixed: Map<string, number>, floor: Map<string, number>, doneOn: (id: string) => string | undefined, dayOf: Map<ISODate, number>): BeforeDue {
  for (const b of buckets) {
    const day = dayOf.get(b.to);
    if (!b.bucket.deadlineTime || b.to !== b.bucket.deadline || day === undefined || days[day].frozen || !b.days.includes(day) || doneOn(b.bucket.id) !== undefined) continue;
    b.dueAt = { day, minute: dueMinute(b.bucket.deadlineTime) };
  }
  // timed pins by day: [bucket, start, end]
  const pins = new Map<number, [number, number, number][]>();
  const idx = new Map(buckets.map((b) => [b.bucket.id, b.index]));
  if (buckets.some((b) => b.dueAt))
    for (const l of input.locks) {
      const [b, d] = [idx.get(l.workId), dayOf.get(l.date)];
      if (!l.start || b === undefined || d === undefined || doneOn(l.workId) !== undefined) continue;
      const s = toMinutes(l.start);
      pins.set(d, [...(pins.get(d) ?? []), [b, s, s + Math.round(l.hours * 60)]]);
    }
  const len = (xs: Interval[]) => xs.reduce((s, [a, b]) => s + b - a, 0) / 60;
  return (d, minute, set, pools = true) => {
    const day = days[d];
    const here = pins.get(d) ?? [];
    const mine = new Set(set);
    const taken = here.filter(([b]) => !mine.has(b)).map(([, s, e]): Interval => [s, e]);
    // a commute's work time is only for the tasks allowed on it: out unless one of these is
    const shut = (day.commutePools ?? []).filter((p) => !pools || !set.some((b) => onRoute(buckets[b].bucket.commutes, p.from, p.to))).map((p) => p.span);
    const open = subtract(day.windows.filter(([s]) => s < minute).map(([s, e]): Interval => [s, Math.min(e, minute)]), merge([...taken, ...shut]));
    const checked = buckets.reduce((s, b) => s + (floor.get(fixedKey(b.index, d)) ?? 0), 0);
    const all = len(day.windows);
    const share = all > 0 ? Math.min(1, Math.max(0, day.capacity - checked) / all) : 0;
    const own = set.reduce((s, b) => s + (fixed.has(fixedKey(b, d)) ? 0 : (floor.get(fixedKey(b, d)) ?? 0)), 0);
    const later = here.filter(([b]) => mine.has(b)).reduce((s, [, a, e]) => s + Math.max(0, e - Math.max(a, minute)), 0) / 60;
    return len(open) * share + own + later;
  };
}

/** Each day's deadlines with a time, and the hours before each for everything that must be done by then (DueRoom). */
function dueTogether(days: CompiledDay[], buckets: CompiledBucket[], before: BeforeDue): DueRoom[] {
  const at = new Map<string, { day: number; minute: number }>();
  for (const b of buckets) if (b.dueAt) at.set(`${b.dueAt.day}:${b.dueAt.minute}`, b.dueAt);
  const out: DueRoom[] = [];
  for (const { day, minute } of at.values()) {
    if (days[day].windows.every(([, e]) => e <= minute)) continue;
    const due = buckets.filter((b) => b.dueAt?.day === day && b.dueAt.minute <= minute && b.days.includes(day)).map((b) => b.index);
    if (!due.length) continue;
    // what they wait for that day comes before them, so before the time too
    const set = new Set(due);
    for (const i of set) for (const p of buckets[i].preds) if (buckets[p].days.includes(day)) set.add(p);
    out.push({ day, minute, room: before(day, minute, [...set]), buckets: [...set], due });
    const pools = days[day].commutePools ?? [];
    if (!pools.length) continue;
    const rest = [...set].filter((b) => !pools.some((p) => onRoute(buckets[b].bucket.commutes, p.from, p.to)));
    if (rest.length && rest.length < set.size) out.push({ day, minute, room: before(day, minute, rest, false), buckets: rest });
  }
  return out;
}

/** Hours you fixed after a deadline's time: they stay where you put them, and the plan says so. */
function lateFixed(base: SolveInput, input: SolveInput, days: CompiledDay[], buckets: CompiledBucket[], before: BeforeDue, dayOf: Map<ISODate, number>, doneOn: (id: string) => string | undefined): string[] {
  const out: string[] = [];
  const on = (date: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(date)]} ${formatShort(date)}`;
  for (const b of buckets) {
    const at = b.dueAt;
    if (!at) continue;
    const date = days[at.day].date;
    const time = b.bucket.deadlineTime!;
    const locks = input.locks.filter((l) => l.workId === b.bucket.id && l.date === date && l.hours > 0);
    const late = locks.find((l) => l.start && toMinutes(l.start) + l.hours * 60 > at.minute);
    if (late) out.push(`${b.label} is fixed ${on(date)} ${late.start} for ${formatHoursShort(late.hours)}, past its deadline, ${time} that day. It stays there.`);
    else if (locks.some((l) => !l.start)) {
      const hours = locks.reduce((s, l) => s + l.hours, 0);
      const room = before(at.day, at.minute, [b.index]);
      if (hours > room + 0.125) out.push(`${b.label} has ${formatHoursShort(hours)} fixed ${on(date)}, but only ${formatHoursShort(room)} of work time is left before its deadline, ${time}. The rest goes after it.`);
    }
  }
  // a set time replaces the task's dates (set-time.ts): compare it with the deadline it was given
  if (base.work.some((w) => w.setTime?.date && w.setTime.start))
    for (const own of base.work) {
      if (!isTimed(own)) continue;
      const w = { ...own, ...inherited(base.work, own.id) };
      if (!w.deadline || !w.deadlineTime || w.setTime.date !== w.deadline || dayOf.get(w.deadline) === undefined || doneOn(w.id) !== undefined) continue;
      if (toMinutes(w.setTime.start) + taskHours(w) * 60 > dueMinute(w.deadlineTime)) out.push(`${taskLabel(input.work, w.id)} is set for ${on(w.deadline)} ${w.setTime.start}, past its deadline, ${w.deadlineTime} that day.`);
    }
  return out;
}

const formatHoursShort = (h: number) => {
  const m = Math.floor((h * 60) / 15 + 1e-6) * 15;
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;
};

/**
 * The plan from its first open day (CompileOptions.fromToday): the settled days before it go to
 * `past`, every day index moves down by their count, and each bucket keeps what it had there as
 * constants (`past`). Unchanged when no day is settled, or every day is (nothing left to plan).
 */
export function cutPast(plan: CompiledPlan): CompiledPlan {
  const n = plan.days.findIndex((d) => !d.frozen);
  if (n <= 0) return plan;
  const split = (k: string) => k.split(":").map(Number) as [number, number];
  const pastFixed = new Map<string, number>();
  const fixed = new Map<string, number>();
  for (const [k, h] of plan.fixed) {
    const [b, d] = split(k);
    if (d < n) pastFixed.set(k, h);
    else fixed.set(fixedKey(b, d - n), h);
  }
  const shift = (m: Map<string, number>) => {
    const out = new Map<string, number>();
    for (const [k, h] of m) {
      const [b, d] = split(k);
      if (d >= n) out.set(fixedKey(b, d - n), h);
    }
    return out;
  };
  const later = (ds: number[]) => ds.filter((d) => d >= n).map((d) => d - n);
  const buckets = plan.buckets.map((b): CompiledBucket => {
    const at = (d: number) => pastFixed.get(fixedKey(b.index, d)) ?? 0;
    const before = b.days.filter((d) => d < n);
    const hours = before.reduce((s, d) => s + at(d), 0);
    const withHours = before.filter((d) => at(d) > 1e-9);
    return {
      ...b,
      days: later(b.days),
      ...(b.dueAt && { dueAt: { ...b.dueAt, day: b.dueAt.day - n } }),
      reviewDays: later(b.reviewDays),
      ...(b.occurrences && { occurrences: b.occurrences.map(([f, t]): [number, number] => [f - n, t - n]) }),
      earliestStart: Math.max(0, b.earliestStart - n),
      earliestFinish: b.earliestFinish === null ? null : Math.max(0, b.earliestFinish - n),
      ...(b.weeks && { weeks: b.weeks.map((w) => ({ ...w, days: later(w.days), past: w.days.filter((d) => d < n).reduce((s, d) => s + at(d), 0) })) }),
      past: {
        days: before.length,
        hours,
        review: b.reviewDays.filter((d) => d < n).reduce((s, d) => s + at(d), 0),
        last: withHours.length ? withHours[withHours.length - 1] - n : null,
        room: before.reduce((s, d) => s + Math.min(plan.days[d].capacity, b.maxPerDay), 0),
      },
    };
  });
  return {
    ...plan,
    days: plan.days.slice(n).map((d) => ({ ...d, index: d.index - n })),
    buckets,
    gates: plan.gates.map((g) => ({ ...g, earliest: g.earliest === null ? null : Math.max(0, g.earliest - n) })),
    fixed,
    floor: shift(plan.floor),
    accepted: plan.accepted && shift(plan.accepted),
    ceiling: shift(plan.ceiling),
    ...(plan.dueRooms && { dueRooms: plan.dueRooms.map((r) => ({ ...r, day: r.day - n })) }),
    past: { days: plan.days.slice(0, n), fixed: pastFixed },
  };
}

/** Every day of the plan, the settled ones left out by compiling from today included (CompiledPlan.past). */
export const allDays = (plan: CompiledPlan): CompiledDay[] => (plan.past ? [...plan.past.days, ...plan.days] : plan.days);

/**
 * The lazy pass (CompileOptions.lazy): the near window from the plan's own work (templates at no time,
 * as compile has them; no generated work), and from it where occurrences stop being made one by one.
 * Undefined when there's nothing far to sum.
 */
function lazyPass(base: SolveInput, raw: SolveInput, o: NonNullable<CompileOptions["lazy"]>): (Lazy & { nearEnd: ISODate }) | undefined {
  if (o.coarse.lazy === false) return undefined;
  const { horizon } = base;
  const own = withSetTimes({ ...base, work: asTemplates(base.work) }, raw.now?.date);
  const days = dateRange(horizon.start, horizon.end).map((date, index) => ({ date, index }));
  const { buckets } = compileBuckets(own, days, []);
  const nearEnd = nearEndFor(buckets, raw.done, o.coarse, o.today, horizon.end, raw.accepted?.near);
  if (!nearEnd) return undefined;
  return {
    nearEnd,
    from: addDays(nearEnd, 1 + (o.coarse.lookahead ?? 7)),
    cells: farCellStarts(addDays(nearEnd, 1), horizon.end, o.coarse, o.today),
    end: horizon.end,
    keep: stateIds({ ...raw, work: base.work }),
    made: new Map(),
  };
}

/**
 * A far cell's summed occurrences (lazy.ts) as their buckets: only their own days, the demand each
 * occurrence would have had (rounded to quarter hours one by one, review time included) times their
 * count, a session as short as one occurrence's, and room for overlapping ones on the same day.
 */
function fitAggregates(input: SolveInput, days: CompiledDay[], buckets: CompiledBucket[], made: Map<string, Aggregate>) {
  const { review, minSession: baseMin } = input.modifiers;
  for (const b of buckets) {
    const a = made.get(b.bucket.id);
    if (!a) continue;
    const early = b.bucket.finishEarly ?? 0;
    const spans = a.windows.map(([s, t]) => {
      const e = early > 0 ? addDays(t, -early) : t;
      return [s, e >= s ? e : t] as const;
    });
    const cover = (date: ISODate) => spans.reduce((k, [s, t]) => k + (date >= s && date <= t ? 1 : 0), 0);
    b.days = b.days.filter((d) => cover(days[d].date) > 0);
    // each occurrence's window as day indices (the plan's days are consecutive from days[0])
    const at = (date: ISODate) => daysBetweenInclusive(days[0].date, date) - 1;
    // (kept even when outside the plan, so each holds demand / their count)
    b.occurrences = spans.map(([s, t]) => [at(s), at(t)] as [number, number]);
    const overlap = Math.max(1, ...b.days.map((d) => cover(days[d].date)));
    if (overlap > 1) b.maxPerDay = Math.min(24, b.maxPerDay * overlap);
    const f = review.enabled && b.days.length ? 1 + review.extra : 1;
    let [demand, lo, hi, rev, session] = [0, 0, 0, 0, Infinity];
    for (const u of a.unit) {
      const [l, h] = demandRange(u, u.hours, 0);
      const d = upToQuantum(u.hours * f);
      demand += d;
      lo += upToQuantum(l * f);
      hi += upToQuantum(h * f);
      if (f > 1) rev += l * review.extra;
      // as compile has it for one occurrence: a short one with mixing at its minimum is one sitting
      const whole = b.mixing <= 1e-9 && d > 0 && d <= SITTING_HOURS + 1e-9 ? d : 0;
      if (d > 0) session = Math.min(session, Math.min(Math.max(b.bucket.minSession ?? baseMin, b.bucket.sitting?.min ?? 0, whole), d));
    }
    Object.assign(b, {
      demand: demand * a.n,
      minDemand: lo * a.n,
      maxDemand: hi * a.n,
      reviewHours: rev * a.n,
      reviewDays: f > 1 ? b.days.slice(-review.days) : [],
      minSession: Number.isFinite(session) ? session : b.minSession,
      earliestStart: b.days[0] ?? 0,
    });
  }
}

/**
 * One bucket per piece of work that gets time: its window, demand and session rules. `days` needs only
 * dates and indices (compile's lazy pass runs it on the plan's own work before the days are built).
 */
function compileBuckets(input: SolveInput, days: { date: ISODate; index: number }[], warnings: string[]) {
  const { modifiers, horizon } = input;
  const reminders = reminderIds(input.work);
  // only `next` work is planned (inbox, backlog and dropped are kept, not scheduled)
  const active = flattenWork(input.work).filter((b) => (b.status ?? "next") === "next" && !reminders.has(b.id));
  // due or starting after the plan ends: kept and listed, but given no time (planned as if due on the last day, it
  // took time from work that is due inside the plan)
  const afterEnd: AfterEnd[] = [];
  const planned = active.filter((b) => {
    const starts = b.start !== undefined && b.start > horizon.end;
    const due = b.deadline !== undefined && b.deadline > horizon.end;
    if (!starts && !due) return true;
    afterEnd.push({ workId: b.id, label: taskLabel(input.work, b.id), date: starts ? b.start! : b.deadline!, reason: starts ? "starts" : "due" });
    return false;
  });
  // done marks apply to a group's parts too
  const parentOf = new Map(input.work.map((w) => [w.id, w.parent]));
  const doneOn = (id: string): string | undefined => {
    let best: string | undefined;
    for (let at: string | undefined = id; at !== undefined; at = parentOf.get(at)) {
      const d = input.done?.get(at);
      if (d !== undefined && (best === undefined || d < best)) best = d;
    }
    return best;
  };
  const loggedFor = (id: string) => input.actuals.filter((a) => a.workId === id).reduce((s, a) => s + a.hours, 0);

  const buckets: CompiledBucket[] = planned.map((bucket, index) => {
    const label = taskLabel(input.work, bucket.id);
    const from = maxDate(bucket.start ?? horizon.start, horizon.start);
    const deadline = minDate(bucket.deadline ?? horizon.end, horizon.end);
    // finish early: plan against an earlier date, keep the real one for display
    let to = deadline;
    const early = bucket.finishEarly ?? 0;
    if (early > 0) {
      const target = addDays(deadline, -early);
      if (target < from) warnings.push(`${label}: finishing ${early} days early leaves no days to work on it; planning up to the deadline instead.`);
      else to = target;
    }
    const inWindow = days.filter((d) => d.date >= from && d.date <= to);
    // where: only days you're at one of its places or routines
    const days_ = (bucket.where?.length ? inWindow.filter((d) => whereAllows(input, bucket.where, d.date)) : inWindow).map((d) => d.index);
    if (bucket.where?.length && inWindow.length && !days_.length) warnings.push(`${label}: no day in its window is ${bucket.where.join(" or ")}, so it gets no time.`);
    const raw = demandHours(bucket.demand, days_.length);
    const mode: BucketMode = raw !== null ? "fixed" : bucket.demand.kind === "fill" ? "fill" : "share";

    let demand = raw ?? 0;
    // range estimate: min ≤ planned ≤ max (only fixed demand has one)
    const dm = bucket.demand;
    let [minDemand, maxDemand] = demandRange(dm, demand, days_.length);
    let reviewHours = 0;
    let reviewDays: number[] = [];
    if (mode === "fixed" && modifiers.review.enabled && days_.length > 0) {
      const f = 1 + modifiers.review.extra;
      // the review period must hold the extra on the part that can't shrink
      reviewHours = minDemand * modifiers.review.extra;
      [demand, minDemand, maxDemand] = [demand * f, minDemand * f, maxDemand * f];
      reviewDays = days_.slice(-modifiers.review.days);
    }
    // Allocation is in whole quanta, so demand is too: a 10m task takes a 15m
    // slot. Left fractional, its last part could only be met by overshooting,
    // which made tiny items the first thing cut when time is tight.
    if (mode === "fixed") [demand, minDemand, maxDemand] = [demand, minDemand, maxDemand].map(upToQuantum);
    // done: whatever was logged was enough, however much the estimate said
    // weekly totals: each calendar week is its own target (TODO 11, 18)
    let weeks: CompiledWeek[] | undefined;
    if (dm.kind === "rate" && dm.each && dm.per === "week" && days_.length > 0) {
      const groups = new Map<string, number[]>();
      for (const d of days_) groups.set(weekStart(days[d].date), [...(groups.get(weekStart(days[d].date)) ?? []), d]);
      weeks = [...groups.values()].map((ds) => {
        const f = ds.length / 7; // partial weeks are prorated
        const planned = upToQuantum(dm.hours * f);
        return { days: ds, demand: planned, min: upToQuantum(Math.min(dm.min ?? dm.hours, dm.hours) * f), max: upToQuantum(Math.max(dm.max ?? dm.hours, dm.hours) * f) };
      });
      demand = weeks.reduce((a, w) => a + w.demand, 0);
      minDemand = weeks.reduce((a, w) => a + w.min, 0);
      maxDemand = weeks.reduce((a, w) => a + w.max, 0);
      reviewHours = 0;
      reviewDays = [];
    }
    if (mode === "fixed" && doneOn(bucket.id) !== undefined) {
      demand = minDemand = maxDemand = loggedFor(bucket.id);
      reviewHours = 0;
      weeks = undefined;
    }
    // a sitting's min is also the shortest day it gets (TODO 14); a session never has to be longer than the whole item
    // mixing at its minimum (0): a short task (up to a sitting left) is done in one go, never split over
    // days (a 1h15 task, not 15m on four days). Longer ones keep blocks as a preference: making every
    // day of them a whole sitting too makes plans with many such tasks slow to solve.
    const mixing = bucket.mixing ?? modifiers.mixing;
    const left = Math.max(0, demand - loggedFor(bucket.id));
    const whole = mode === "fixed" && bucket.demand.kind === "fixed" && mixing <= 1e-9 && left > 0 && left <= SITTING_HOURS + 1e-9 ? left : 0;
    const minSession = Math.min(Math.max(bucket.minSession ?? modifiers.minSession, bucket.sitting?.min ?? 0, whole), mode === "fixed" && demand > 0 ? demand : Infinity);

    return {
      index,
      bucket,
      from,
      to,
      deadline,
      days: days_,
      mode,
      demand,
      minDemand,
      maxDemand,
      reviewHours,
      reviewDays,
      weight: bucket.demand.kind === "share" ? bucket.demand.weight : 0,
      fillWeekdays: bucket.demand.kind === "fill" ? bucket.demand.weekdays : [],
      minSession,
      maxPerDay: bucket.maxPerDay ?? 24,
      spread: bucket.spread ?? 1,
      mixing,
      priority: bucket.priority,
      preds: [],
      gates: [],
      earliestStart: days_[0] ?? 0,
      earliestFinish: null,
      waitsOn: null,
      label,
      ...(weeks && { weeks }),
    };
  });
  return { buckets, afterEnd, doneOn, loggedFor };

}

/**
 * Dependencies (DESIGN §3.6): resolve links to bucket indices, then a forward
 * pass in dependency order. A bucket may start on the day its last
 * prerequisite could finish at the earliest (each with the whole day to
 * itself, so this is optimistic and safe to fix in the model). Days before
 * that leave its window, except days with fixed hours (logged or pinned).
 *
 * A prerequisite is done only once its fixed hours have happened: never before
 * its last day with any, however much other time it has by then. Else the plan
 * could give it extra time early, counting it done with its pinned hours still
 * to come. (Work marked done waits for nothing.)
 */
function compileDeps(input: PlanInput, days: CompiledDay[], buckets: CompiledBucket[], fixed: Map<string, number>, doneOn: (id: string) => string | undefined, warnings: string[], ceiling: Map<string, number>) {
  const name = (id: string) => input.work.find((w) => w.id === id)?.name ?? id;
  const { edges, partial, dropped } = flattenDeps(input.work);
  for (const d of dropped)
    warnings.push(
      d.why === "nested"
        ? `${name(d.a)} can’t wait for ${name(d.b)}: one is part of the other. That link is ignored.`
        : `${name(d.a)} and ${name(d.b)} wait for each other (a loop). One of those links is ignored.`,
    );
  const idx = new Map(buckets.map((b) => [b.bucket.id, b.index]));
  const elasticWarned = new Set<number>();
  for (const m of movedParts(input.work))
    warnings.push(`${name(m.id)} waits for ${formatHours(m.hours)} of ${name(m.on)}, typed as ${m.percent}% of it: that is ${formatHours(m.now)} now. It still starts after ${formatHours(m.hours)}; in either's panel you can follow the new length.`);
  const deps: { pred: number; succ: number }[] = [];
  const ends = (p: number) => {
    if (buckets[p].mode === "fixed") return true;
    if (!elasticWarned.has(p)) warnings.push(`Waiting for ${buckets[p].label} is ignored: it takes spare time and is never “done”.`);
    elasticWarned.add(p);
    return false;
  };
  const wait = (p: number, s: number) => {
    if (buckets[s].preds.includes(p)) return;
    deps.push({ pred: p, succ: s });
    buckets[s].preds.push(p);
  };
  for (const e of edges) {
    const [p, s] = [idx.get(e.pred), idx.get(e.succ)];
    if (p === undefined || s === undefined || !ends(p)) continue;
    wait(p, s);
  }
  // waits for part of others: as much as there is, or more, is waiting for all of it
  const gates: CompiledGate[] = [];
  for (const g of partial) {
    const [ps, ss] = [g.preds, g.succs].map((ids) => ids.flatMap((id) => idx.get(id) ?? []));
    const preds = ps.filter(ends);
    if (!preds.length || !ss.length) continue;
    const need = Math.max(QUANTUM, Math.floor(g.hours / QUANTUM + 1e-9) * QUANTUM);
    if (need >= preds.reduce((h, p) => h + buckets[p].minDemand, 0) - 1e-9) {
      for (const p of preds) for (const s of ss) wait(p, s);
      continue;
    }
    for (const s of ss) buckets[s].gates.push(gates.length);
    gates.push({ preds, succs: ss, need, earliest: null, first: g.first });
  }

  // dependency order (edges are acyclic after flattenDeps)
  const { indeg, succs } = waitLinks({ buckets, deps, gates });
  const queue = buckets.filter((b) => indeg[b.index] === 0).map((b) => b.index);
  for (let i = 0; i < queue.length; i++) for (const s of succs[queue[i]]) if (--indeg[s] === 0) queue.push(s);

  const room = (b: CompiledBucket, d: number) => {
    const fx = fixed.get(fixedKey(b.index, d));
    if (fx !== undefined) return fx;
    let u = Math.floor(Math.min(days[d].capacity, b.maxPerDay) / QUANTUM + 1e-9) * QUANTUM;
    if (b.mode === "fill" && !b.fillWeekdays.includes(days[d].weekday)) u = 0;
    if (b.dueAt?.day === d) u = Math.min(u, ceiling.get(fixedKey(b.index, d)) ?? Infinity);
    return u < Math.max(b.minSession, QUANTUM) ? 0 : u;
  };
  for (const i of queue) {
    const b = buckets[i];
    let start = b.days[0] ?? 0;
    for (const p of b.preds) {
      const f = buckets[p].earliestFinish ?? Infinity;
      if (f > start || (f === start && b.waitsOn === null)) [start, b.waitsOn] = [f, p];
    }
    for (const gi of b.gates) {
      const g = gates[gi];
      g.earliest ??= gateDay(g, (p, d) => (buckets[p].days.includes(d) ? room(buckets[p], d) : 0), days.length);
      if ((g.earliest ?? Infinity) > start || (g.earliest === start && b.waitsOn === null)) [start, b.waitsOn] = [g.earliest ?? Infinity, g.preds[0]];
    }
    b.earliestStart = start;
    if (b.preds.length + b.gates.length > 0) {
      b.days = b.days.filter((d) => d >= start || fixed.has(fixedKey(b.index, d)));
      // a pin (Time…, a drag, Do now) before what it waits for can be done: kept, but say so
      const early = b.days.find((d) => d < start && !days[d].frozen && (fixed.get(fixedKey(b.index, d)) ?? 0) > 0 && input.locks.some((l) => l.workId === b.bucket.id && l.date === days[d].date));
      if (early !== undefined && b.waitsOn !== null)
        warnings.push(`${b.label} is pinned on ${days[early].date}, before ${buckets[b.waitsOn].label} can be done${Number.isFinite(start) && days[start] ? ` (${days[start].date})` : ""}. Remove the pin (in its settings) to let it wait.`);
      if (b.reviewDays.length) b.reviewDays = b.days.slice(-b.reviewDays.length);
    }
    if (b.mode !== "fixed") continue;
    // counts as done once its min is in (a range can shrink to it)
    const need = Math.floor(b.minDemand / QUANTUM + 1e-9) * QUANTUM;
    let cum = 0;
    const from = doneOn(b.bucket.id) === undefined ? Math.max(start, lastFixedDay(fixed, b)) : start;
    b.earliestFinish = need <= 0 ? (b.days.find((d) => d >= from) ?? null) : null;
    for (const d of b.days) {
      cum += room(b, d);
      if (b.earliestFinish === null && cum >= need - 1e-9 && d >= from) b.earliestFinish = d;
    }
  }
  return { deps, gates };
}

/** The first day by which a gate's hours are in, with `hours` of each task per day; null when they never are. */
export function gateDay(g: Pick<CompiledGate, "preds" | "need">, hours: (pred: number, day: number) => number, days: number): number | null {
  let got = 0;
  for (let d = 0; d < days; d++) {
    for (const p of g.preds) got += hours(p, d);
    if (got >= g.need - 1e-6) return d;
  }
  return null;
}

/** What waits for each bucket, and on how many each waits (for all of them or for part), to go through them in order. */
export function waitLinks(plan: Pick<CompiledPlan, "buckets" | "deps" | "gates">): { indeg: number[]; succs: number[][] } {
  const indeg = plan.buckets.map((b) => b.preds.length);
  const succs = plan.buckets.map(() => [] as number[]);
  for (const d of plan.deps) succs[d.pred].push(d.succ);
  for (const g of plan.gates)
    for (const s of g.succs) {
      indeg[s] += g.preds.length;
      for (const p of g.preds) succs[p].push(s);
    }
  return { indeg, succs };
}

/** The last of a bucket's days with fixed hours (logged or pinned); -Infinity without any. */
export function lastFixedDay(fixed: Map<string, number>, b: { index: number; days: number[] }): number {
  return b.days.reduce((last, d) => ((fixed.get(fixedKey(b.index, d)) ?? 0) > 0 ? Math.max(last, d) : last), -Infinity);
}

const clamp = (h: number) => Math.max(0, Math.min(24, h));
/** Round hours up to whole 15-minute quanta (tolerant of float noise). */
export const upToQuantum = (h: number) => Math.ceil(h / QUANTUM - 1e-6) * QUANTUM;
const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);
const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);

/** The first `minutes` of the intervals, in order. */
function firstMinutes(xs: Interval[], minutes: number): Interval[] {
  const out: Interval[] = [];
  let left = minutes;
  for (const [a, b] of xs) {
    if (left <= 0) break;
    const take = Math.min(left, b - a);
    out.push([a, a + take]);
    left -= take;
  }
  return out;
}
