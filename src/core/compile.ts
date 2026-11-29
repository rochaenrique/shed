import { dateRange, inRange, weekdayIndex, type ISODate } from "./dates";
import type { Bucket, Demand, PlanInput } from "./schema";
import { flattenWork } from "./work";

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
}

export type BucketMode = "fixed" | "share" | "fill";

export interface CompiledBucket {
  index: number;
  bucket: Bucket;
  from: ISODate;
  to: ISODate;
  /** day indices inside the window */
  days: number[];
  mode: BucketMode;
  /** required hours (fixed mode, includes review extra), else 0 */
  demand: number;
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
}

export interface CompiledPlan {
  input: PlanInput;
  days: CompiledDay[];
  buckets: CompiledBucket[];
  /** fixed hours keyed `${bucketIndex}:${dayIndex}` (locks and actuals) */
  fixed: Map<string, number>;
  warnings: string[];
}

export const fixedKey = (b: number, d: number) => `${b}:${d}`;

export function compileCapacity(input: PlanInput): Omit<CompiledDay, "index" | "frozen">[] {
  const { horizon, capacity, modifiers } = input;
  const dates = dateRange(horizon.start, horizon.end);

  // 1. weekday template, 2. concrete exceptions (in order)
  const concrete = dates.map((date) => {
    let c = capacity.weekday[weekdayIndex(date)];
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

export function compile(input: PlanInput): CompiledPlan {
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
    const to = minDate(bucket.deadline ?? horizon.end, horizon.end);
    if (bucket.deadline && bucket.deadline > horizon.end)
      warnings.push(`${bucket.name}: deadline is after the horizon end; using ${horizon.end}.`);
    const days_ = days.filter((d) => d.date >= from && d.date <= to).map((d) => d.index);
    const raw = demandHours(bucket.demand, days_.length);
    const mode: BucketMode = raw !== null ? "fixed" : bucket.demand.kind === "fill" ? "fill" : "share";

    let demand = raw ?? 0;
    let reviewHours = 0;
    let reviewDays: number[] = [];
    if (mode === "fixed" && modifiers.review.enabled && days_.length > 0) {
      reviewHours = demand * modifiers.review.extra;
      demand += reviewHours;
      reviewDays = days_.slice(-modifiers.review.days);
    }

    return {
      index,
      bucket,
      from,
      to,
      days: days_,
      mode,
      demand,
      reviewHours,
      reviewDays,
      weight: bucket.demand.kind === "share" ? bucket.demand.weight : 0,
      fillWeekdays: bucket.demand.kind === "fill" ? bucket.demand.weekdays : [],
      minSession: bucket.minSession ?? modifiers.minSession,
      maxPerDay: bucket.maxPerDay ?? 24,
      mixing: bucket.mixing ?? modifiers.mixing,
      priority: bucket.priority,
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

  return { input, days, buckets, fixed, warnings };
}

const clamp = (h: number) => Math.max(0, Math.min(24, h));
const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);
const minDate = (a: ISODate, b: ISODate) => (a < b ? a : b);
