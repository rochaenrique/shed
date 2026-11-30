import { addDays, dateRange, inRange, weekdayIndex, type ISODate } from "./dates";
import type { Bucket, Demand, PlanInput, SolveInput } from "./schema";
import { QUANTUM } from "./layout";
import { busyIntervals, fitWindows, freeWindows, occurrencesOn, type Interval, type Occurrence } from "./events";
import { flattenDeps, flattenWork } from "./work";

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
  /** true without a week grid: the windows are the day's hours laid out from 09:00, a guess */
  soft: boolean;
}

export type BucketMode = "fixed" | "share" | "fill";

export interface CompiledBucket {
  index: number;
  bucket: Bucket;
  from: ISODate;
  /** last day it may get time: the deadline, or earlier with finishEarly */
  to: ISODate;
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
  mixing: number;
  priority: number;
  /** ids of buckets that must be finished before this one may get time (DESIGN §3.6) */
  preds: number[];
  /** earliest day index it could start, given its prerequisites (window start if none) */
  earliestStart: number;
  /** earliest day index it could be finished with nothing else scheduled; null = not inside its window */
  earliestFinish: number | null;
  /** the prerequisite that sets earliestStart, for explanations */
  waitsOn: number | null;
}

export interface CompiledPlan {
  input: SolveInput;
  days: CompiledDay[];
  buckets: CompiledBucket[];
  /** fixed hours keyed `${bucketIndex}:${dayIndex}` (locks and actuals) */
  fixed: Map<string, number>;
  /** precedence between buckets: pred must be finished before succ gets time (same day allowed) */
  deps: { pred: number; succ: number }[];
  warnings: string[];
}

export const fixedKey = (b: number, d: number) => `${b}:${d}`;

export function compileCapacity(input: PlanInput): Omit<CompiledDay, "index" | "frozen">[] {
  const { horizon, capacity, modifiers } = input;
  const dates = dateRange(horizon.start, horizon.end);

  // 1. weekday template (or week grid) minus events, 2. concrete exceptions (in order)
  const clock = dates.map((date) => {
    const events = occurrencesOn(input, date);
    const busy = busyIntervals(events);
    const wd = weekdayIndex(date);
    const { windows, hours } = freeWindows(capacity.weekGrid?.[wd], capacity.weekday[wd], busy);
    return { events, busy, windows, hours };
  });
  const concrete = dates.map((date, i) => {
    let c = clock[i].hours;
    for (const ex of capacity.exceptions) {
      if (!inRange(date, ex.from, ex.to)) continue;
      if (ex.op === "set") c = ex.value;
      else if (ex.op === "add") c += ex.value;
      else c *= ex.value;
    }
    return clamp(c);
  });

  // 3. statistical rules, as expected value
  const expected = [...concrete];
  for (const rule of capacity.stats) {
    const idx = dates.flatMap((d, i) => (inRange(d, rule.from, rule.to) ? [i] : []));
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
  return dates.map((date, i) => ({
    date,
    weekday: weekdayIndex(date),
    concrete: concrete[i],
    expected: clamp(expected[i]),
    capacity: clamp(expected[i] * (1 - modifiers.buffer)),
    events: clock[i].events,
    busy: clock[i].busy,
    windows: fitWindows(clock[i].windows, concrete[i], clock[i].busy),
    soft: !capacity.weekGrid,
  }));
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

export function baseDerivedHours(demand: Extract<Demand, { kind: "derived" }>): number {
  return demand.items.reduce((s, it) => s + it.units * it.hoursPerUnit, 0);
}

export function compile(input: SolveInput): CompiledPlan {
  const warnings: string[] = [];
  const days: CompiledDay[] = compileCapacity(input).map((d, index) => ({
    ...d,
    index,
    frozen: input.replanFrom !== undefined && d.date < input.replanFrom,
  }));
  const dayOf = new Map(days.map((d) => [d.date, d.index]));
  const { modifiers, horizon } = input;

  const buckets: CompiledBucket[] = flattenWork(input.work).map((bucket, index) => {
    const from = maxDate(bucket.start ?? horizon.start, horizon.start);
    const deadline = minDate(bucket.deadline ?? horizon.end, horizon.end);
    if (bucket.deadline && bucket.deadline > horizon.end)
      warnings.push(`${bucket.name}: deadline is after the horizon end; using ${horizon.end}.`);
    // finish early: plan against an earlier date, keep the real one for display
    let to = deadline;
    const early = bucket.finishEarly ?? 0;
    if (early > 0) {
      const target = addDays(deadline, -early);
      if (target < from) warnings.push(`${bucket.name}: finishing ${early} days early leaves no days to work on it; planning up to the deadline instead.`);
      else to = target;
    }
    const days_ = days.filter((d) => d.date >= from && d.date <= to).map((d) => d.index);
    const raw = demandHours(bucket.demand, days_.length);
    const mode: BucketMode = raw !== null ? "fixed" : bucket.demand.kind === "fill" ? "fill" : "share";

    let demand = raw ?? 0;
    // range estimate: min ≤ planned ≤ max (only fixed demand has one)
    const dm = bucket.demand;
    let minDemand = dm.kind === "fixed" && dm.min !== undefined ? Math.min(dm.min, demand) : demand;
    let maxDemand = dm.kind === "fixed" && dm.max !== undefined ? Math.max(dm.max, demand) : demand;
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
    // a sitting's min is also the shortest day it gets (TODO 14); a session never has to be longer than the whole item
    const minSession = Math.min(Math.max(bucket.minSession ?? modifiers.minSession, bucket.sitting?.min ?? 0), mode === "fixed" && demand > 0 ? demand : Infinity);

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
      mixing: bucket.mixing ?? modifiers.mixing,
      priority: bucket.priority,
      preds: [],
      earliestStart: days_[0] ?? 0,
      earliestFinish: null,
      waitsOn: null,
    };
  });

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
  for (const a of input.actuals) if (input.replanFrom && a.date < input.replanFrom) put(a.workId, a.date, a.hours);
  for (const l of input.locks) {
    const d = dayOf.get(l.date);
    if (d !== undefined && days[d].frozen) continue; // actuals win over locks in the past
    put(l.workId, l.date, l.hours);
  }

  const deps = compileDeps(input, days, buckets, fixed, warnings);
  return { input, days, buckets, fixed, deps, warnings };
}

/**
 * Dependencies (DESIGN §3.6): resolve links to bucket indices, then a forward
 * pass in dependency order. A bucket may start on the day its last
 * prerequisite could finish at the earliest (each with the whole day to
 * itself, so this is optimistic and safe to fix in the model). Days before
 * that leave its window, except days with fixed hours (logged or pinned).
 */
function compileDeps(input: PlanInput, days: CompiledDay[], buckets: CompiledBucket[], fixed: Map<string, number>, warnings: string[]) {
  const name = (id: string) => input.work.find((w) => w.id === id)?.name ?? id;
  const { edges, dropped } = flattenDeps(input.work);
  for (const d of dropped)
    warnings.push(
      d.why === "nested"
        ? `${name(d.a)} can’t wait for ${name(d.b)}: one is part of the other. That link is ignored.`
        : `${name(d.a)} and ${name(d.b)} wait for each other (a loop). One of those links is ignored.`,
    );
  const idx = new Map(buckets.map((b) => [b.bucket.id, b.index]));
  const elasticWarned = new Set<number>();
  const deps: { pred: number; succ: number }[] = [];
  for (const e of edges) {
    const [p, s] = [idx.get(e.pred), idx.get(e.succ)];
    if (p === undefined || s === undefined) continue;
    if (buckets[p].mode !== "fixed") {
      if (!elasticWarned.has(p)) warnings.push(`Waiting for ${buckets[p].bucket.name} is ignored: it takes spare time and is never “done”.`);
      elasticWarned.add(p);
      continue;
    }
    deps.push({ pred: p, succ: s });
    buckets[s].preds.push(p);
  }

  // dependency order (edges are acyclic after flattenDeps)
  const indeg = buckets.map((b) => b.preds.length);
  const succs = buckets.map(() => [] as number[]);
  for (const d of deps) succs[d.pred].push(d.succ);
  const queue = buckets.filter((b) => indeg[b.index] === 0).map((b) => b.index);
  for (let i = 0; i < queue.length; i++) for (const s of succs[queue[i]]) if (--indeg[s] === 0) queue.push(s);

  const room = (b: CompiledBucket, d: number) => {
    const fx = fixed.get(fixedKey(b.index, d));
    if (fx !== undefined) return fx;
    let u = Math.floor(Math.min(days[d].capacity, b.maxPerDay) / QUANTUM + 1e-9) * QUANTUM;
    if (b.mode === "fill" && !b.fillWeekdays.includes(days[d].weekday)) u = 0;
    return u < Math.max(b.minSession, QUANTUM) ? 0 : u;
  };
  for (const i of queue) {
    const b = buckets[i];
    let start = b.days[0] ?? 0;
    for (const p of b.preds) {
      const f = buckets[p].earliestFinish ?? Infinity;
      if (f > start || (f === start && b.waitsOn === null)) [start, b.waitsOn] = [f, p];
    }
    b.earliestStart = start;
    if (b.preds.length > 0) {
      b.days = b.days.filter((d) => d >= start || fixed.has(fixedKey(b.index, d)));
      if (b.reviewDays.length) b.reviewDays = b.days.slice(-b.reviewDays.length);
    }
    if (b.mode !== "fixed") continue;
    // counts as done once its min is in (a range can shrink to it)
    const need = Math.floor(b.minDemand / QUANTUM + 1e-9) * QUANTUM;
    let cum = 0;
    b.earliestFinish = need <= 0 ? (b.days.find((d) => d >= start) ?? null) : null;
    for (const d of b.days) {
      cum += room(b, d);
      if (b.earliestFinish === null && cum >= need - 1e-9 && d >= start) b.earliestFinish = d;
    }
  }
  return deps;
}

const clamp = (h: number) => Math.max(0, Math.min(24, h));
/** Round hours up to whole 15-minute quanta (tolerant of float noise). */
export const upToQuantum = (h: number) => Math.ceil(h / QUANTUM - 1e-6) * QUANTUM;
const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);
const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);
