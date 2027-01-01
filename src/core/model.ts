import { fixedKey, waitLinks, type CompiledPlan } from "./compile";
import { wholeQuarters } from "./whole-quarters";
import type { CoarseLayout } from "./coarse";
import { QUANTUM } from "./layout";
import { onRoute } from "./places";
import { span } from "./prof";
import { DEFAULT_ABS_GAP } from "./solver";

/** The model works in integer 15-minute quanta: x is a count of quanta, so every allocation is 15-min aligned. */
export const Q = 1 / QUANTUM;

/**
 * L1 — daily MILP (DESIGN §4.2).
 *
 * Variables per free cell (bucket b, day d):
 *   x  quanta allocated (integer; hours = x / Q)           y  binary "session happens"
 *   u,v  deviation above/below the ideal-pace target t[b,d]
 * Per bucket: s (shortfall below its min), k (shrink: planned → min, range
 * estimates only), e (locked hours above planned up to max, free),
 * o (overshoot beyond that, only possible via locks), r (review shortfall).
 *
 * Objective (minimise), in decreasing order of magnitude:
 *   priority-weighted shortfall  ≫  shrink  ≫  deviation from ideal pace  +  mixing penalty/reward  −  use of spare capacity
 */

export const WEIGHTS = {
  shortfall: 1000,
  /** shortfall multiplier for essential work: above any priority (priorities top out around 3–5) */
  essential: 20,
  /** floor for the per-quantum cost of shrinking a range estimate (see shrinkWeight) */
  shrinkFloor: 50,
  overshoot: 100,
  reviewShortfall: 500,
  devFixed: 1,
  devElastic: 0.5,
  /** per quantum of cumulative drift from the ideal pace at each week end (fixed buckets) */
  devWeekly: 1,
  /** hours-equivalent cost (blocks) or reward (interleaved) of one extra session in a day */
  mixing: 1.5,
  useSpare: 0.05,
  /**
   * per quantum moved away from the accepted plan (TODO R4.2). Above pace
   * deviation, which the accepted plan already reflects (else a small change
   * would reshuffle everything toward a slightly different pace), and far
   * below shrinking and shortfall, so it never costs any work its time.
   */
  stability: 2,
  /** per day a fixed item gets time (TODO 14): fewer, longer days per item when the pace allows */
  dayUsed: 3,
  /** hours the ideal pace is grouped into, unless mixing is high (TODO 14) */
  sittingHours: 1.5,
} as const;

/** A coefficient and a variable. */
export type Term = [coef: number, v: string];

/** A constraint row of the model: its name (`cap_3`, `mx_12_4`…), terms, sense and right-hand side. */
export interface ModelRow {
  name: string;
  terms: Term[];
  op: "<=" | ">=" | "=";
  rhs: number;
  /** printed with every coefficient after the first, 1 included (`x - 1 y`) */
  explicit?: boolean;
}

/** A variable's bounds: `eq` printed as `v = lo`, else `lo <= v <= hi`. Variables not listed are 0 to +∞. */
export interface ModelBound {
  v: string;
  lo: number;
  hi: number;
  eq?: boolean;
}

/**
 * The model as data (planning/speed/README.md §7): the LP text is printed from exactly these, so the two can't
 * drift. The heuristic (heuristic.ts) reads it instead of the text. The objective may name a variable twice
 * (its coefficients add up).
 */
export interface ModelIR {
  obj: Term[];
  rows: ModelRow[];
  bounds: ModelBound[];
  /** integer columns (General) and binary ones (Binary) */
  ints: string[];
  bins: string[];
}

export interface BuiltModel {
  lp: string;
  /** the same model as data */
  ir: ModelIR;
  /** target[b][d], hours — the "ideal pace" each bucket would follow alone */
  target: number[][];
  /** upper bound per cell, 0 when the cell is outside the window */
  upper: number[][];
  freeCells: number;
  binaries: number;
  /**
   * The solver may stop once its plan is provably within this many objective units of the best
   * one: just under the cheapest quarter hour of shortfall, shrink or review the model can
   * have, so a stop never leaves one of those behind, only pace differences (see absGap).
   */
  absGap: number;
  /** what absGap came from: the cheapest unpaid quarter hour (of all work, of work with near days), free cells near and far, far cells */
  gapParts: { cheapest: number; cheapestNear: number; nearFree: number; farFree: number; farCells: number };
  /** of `binaries`, the day-by-day "done" switches that "after" links need (DESIGN §3.6): the costly ones */
  orderBinaries: number;
  /**
   * The same model with whole numbers relaxed: quarter hours may be fractional, the session and
   * order switches anywhere in 0–1. A plan of every task's time that ignores minimum sessions and
   * strict order, solved in a fraction of the time: the fallback when the solver runs out of time
   * on the real model with a poor plan (schedule.ts).
   */
  relaxed(): string;
  /**
   * The session switches relax-and-fix may fix at 0 (schedule.ts): those the fractional plan
   * (`relaxed()`'s values) leaves at 0, except where its choice of days can't be trusted:
   * - work that waits for other work: in fractions a prerequisite half done lets half of it
   *   through, so it lands on days before the prerequisite can really be done;
   * - the first `openDays` days with switches, where the overdue and short-window work competes.
   */
  locks(fractional: Record<string, number>, openDays: number): Set<string>;
  /** The model with these session switches (`y_…`) fixed at 0: relax-and-fix's second solve. */
  withOff(off: ReadonlySet<string>): string;
  /** What a solution leaves unpaid (shortfall, shrink, review shortfall), priced as the objective prices it. */
  unpaidCost(values: Record<string, number>): number;
  /** constraint rows */
  rows: number;
  /** with a two-level horizon (coarse.ts): each far cell's variable per bucket, keyed `${bucket}:${cell}` */
  cellVars?: Map<string, string>;
  /** with a two-level horizon: a far cell's review part (its hours on the task's review days there), keyed like cellVars */
  reviewVars?: Map<string, string>;
  /**
   * with a two-level horizon: parts of a far cell's hours that belong on some of its days (the review part,
   * a summed task's occurrences), keyed like cellVars, for the spread back to days (coarse.ts spreadCell)
   */
  cellParts?: Map<string, { v: string; days: number[] }[]>;
}

/** A far cell's task (or its review part): its variable, the first and last day it may use there, its bound and fixed hours. */
interface CellItem {
  b: number;
  v: string;
  lo: number;
  hi: number;
  ub: number;
  fx: number;
  /** may work on a commute on some day there */
  pool: boolean;
  review?: CellItem;
  /** a summed task's occurrences' parts here */
  parts?: CellItem[];
}

export function buildTargets(plan: CompiledPlan): number[][] {
  const { days, buckets, fixed, input } = plan;
  const ramp = input.modifiers.rampUp;
  const T = buckets.map(() => days.map(() => 0));
  const isFree = (b: number, d: number) => !fixed.has(fixedKey(b, d));

  // fixed buckets: spread remaining demand over free window days ∝ capacity × ramp,
  // or, when some work waits for other work, follow a quick simulation that respects it
  const fixedLoad = days.map(() => 0);
  const sim = plan.deps.length + plan.gates.length > 0 ? simulatePace(plan) : null;
  for (const b of buckets) {
    if (b.mode !== "fixed") continue;
    const free = b.days.filter((d) => isFree(b.index, d));
    // compiled from today: what the log has before today counts as done (compile.ts cutPast)
    let done = b.past?.hours ?? 0;
    for (const d of b.days) if (!isFree(b.index, d)) done += fixed.get(fixedKey(b.index, d))!;
    const remaining = Math.max(0, b.demand - done);
    const reviewSet = new Set(b.reviewDays);
    const reviewRemaining = Math.min(remaining, b.reviewHours);
    const baseRemaining = remaining - reviewRemaining;

    // preferred weekday hours (TODO 11) shape the pace; without them it follows capacity
    const prefer = b.bucket.prefer?.length ? b.bucket.prefer : null;
    const spread = (cells: number[], total: number) => {
      const byCap = cells.map((d, i) => {
        const pos = cells.length > 1 ? i / (cells.length - 1) : 1;
        return days[d].capacity * (ramp.enabled ? 1 + ramp.strength * pos : 1);
      });
      const byPref = prefer ? cells.map((d) => Math.min(days[d].capacity, prefer.find((p) => p.weekday === days[d].weekday)?.hours ?? 0)) : null;
      const w = byPref && byPref.some((x) => x > 0) ? byPref : byCap;
      const sum = w.reduce((a, c) => a + c, 0);
      if (sum <= 0) return;
      cells.forEach((d, i) => (T[b.index][d] += (total * w[i]) / sum));
    };
    if (sim) for (const d of free) T[b.index][d] += sim[b.index][d];
    else if (b.weeks)
      // weekly totals: each week's own target over that week's free days
      for (const wk of b.weeks) {
        const inWk = new Set(wk.days);
        let doneWk = wk.past ?? 0;
        for (const d of wk.days) if (!isFree(b.index, d)) doneWk += fixed.get(fixedKey(b.index, d)) ?? 0;
        spread(free.filter((d) => inWk.has(d)), Math.max(0, wk.demand - doneWk));
      }
    else spread(free, baseRemaining);
    spread(free.filter((d) => reviewSet.has(d)), reviewRemaining);
    // the ideal pace comes in sittings, not a sliver every day (TODO 14): about 1h30 unless mixing is high
    sessionShape(T[b.index], free, Math.min(b.demand, Math.max(b.minSession, QUANTUM, b.bucket.sitting?.min ?? 0, !sim && b.mixing <= 0.66 ? WEIGHTS.sittingHours : 0)));
    for (const d of b.days) fixedLoad[d] += isFree(b.index, d) ? T[b.index][d] : fixed.get(fixedKey(b.index, d))!;
  }

  // elastic buckets: share the leftover; fill buckets own leftover on their weekdays
  for (const day of days) {
    let leftover = Math.max(0, day.capacity - fixedLoad[day.index]);
    // fixed cells of elastic buckets consume leftover too
    for (const b of buckets)
      if (b.mode !== "fixed" && !isFree(b.index, day.index)) leftover -= fixed.get(fixedKey(b.index, day.index))!;
    leftover = Math.max(0, leftover);
    const active = buckets.filter((b) => b.mode !== "fixed" && b.days.includes(day.index) && isFree(b.index, day.index));
    const fills = active.filter((b) => b.mode === "fill" && b.fillWeekdays.includes(day.weekday));
    const pool = fills.length > 0 ? fills : active.filter((b) => b.mode === "share");
    const wsum = pool.reduce((s, b) => s + (b.mode === "fill" ? 1 : b.weight), 0);
    if (wsum <= 0) continue;
    for (const b of pool) T[b.index][day.index] = (leftover * (b.mode === "fill" ? 1 : b.weight)) / wsum;
  }
  return T;
}

/**
 * Ideal pace when work depends on other work (DESIGN §3.6). An even spread
 * over each window would ask waiting work to progress before it can start,
 * which leaves the solver far from any feasible plan. Instead, day by day in
 * dependency order: every ready bucket gets its even pace (remaining hours over
 * its remaining days); spare capacity then goes to buckets others wait for, so
 * chains move along; a bucket is ready once its prerequisites are done, the
 * same day included. Review hours are left to the usual spread.
 */
export function simulatePace(plan: CompiledPlan): number[][] {
  const { days, buckets, fixed } = plan;
  const out = buckets.map(() => days.map(() => 0));
  const isFree = (b: number, d: number) => !fixed.has(fixedKey(b, d));
  const order = topoOrder(plan);
  const hasSuccs = new Set(plan.deps.map((e) => e.pred));
  const rem = buckets.map((b) => {
    if (b.mode !== "fixed") return 0;
    let done = b.past?.hours ?? 0;
    for (const d of b.days) if (!isFree(b.index, d)) done += fixed.get(fixedKey(b.index, d))!;
    const remaining = Math.max(0, b.demand - done);
    return remaining - Math.min(remaining, b.reviewHours);
  });
  const freeDays = buckets.map((b) => b.days.filter((d) => isFree(b.index, d)));
  const room = (b: number, d: number) => Math.min(days[d].capacity, buckets[b].maxPerDay) - out[b][d];
  // hours still to come of what a gate counts (review hours aren't simulated: it opens with the rest in at the latest)
  const gateLeft = plan.gates.map((g) => {
    const total = g.preds.reduce((h, p) => h + buckets[p].demand - buckets[p].reviewHours, 0);
    return Math.max(0, total - g.need);
  });
  const isOpen = (gi: number) => plan.gates[gi].preds.reduce((h, p) => h + rem[p], 0) <= gateLeft[gi] + 1e-6;
  const ready = (b: number) => buckets[b].preds.every((p) => rem[p] <= 1e-6) && buckets[b].gates.every(isOpen);
  const goesFirst = buckets.map((b) => b.gates.some((g) => plan.gates[g].first));
  const active = (b: number, d: number) => buckets[b].mode === "fixed" && rem[b] > 1e-6 && isFree(b, d) && buckets[b].days.includes(d);
  const pace = (b: number, d: number) => rem[b] / Math.max(1, freeDays[b].filter((x) => x >= d).length);

  for (const day of days) {
    const d = day.index;
    let avail = day.capacity;
    for (const b of buckets) avail -= fixed.get(fixedKey(b.index, d)) ?? 0;
    avail = Math.max(0, avail);
    const give = (b: number, want: number) => {
      const h = Math.max(0, Math.min(want, room(b, d), avail));
      out[b][d] += h;
      rem[b] -= h;
      avail -= h;
    };
    // what was asked to go first once it may start (Work.afterPart)
    for (const b of order) if (goesFirst[b] && active(b, d) && ready(b)) give(b, rem[b]);
    // 1. even pace for everything ready
    for (const b of order) if (active(b, d) && ready(b)) give(b, pace(b, d));
    // 2. spare capacity to work others wait for (may unblock more work today)
    for (const b of order) if (hasSuccs.has(b) && active(b, d) && ready(b)) give(b, rem[b]);
    // 3. work that became ready during step 2 gets its pace too
    for (const b of order) if (active(b, d) && ready(b) && out[b][d] === 0) give(b, pace(b, d));
  }
  return out;
}

/**
 * Per task, the most quanta any one free day could usefully take: what its estimate (at most) still
 * needs after logged and fixed hours, or its review hours still needed if more. Infinity where
 * that isn't a limit:
 * - work that takes spare time, and weekly totals;
 * - work others wait for: capping it removed a plan the model needed (planning/speed/README.md).
 */
export function sessionCaps(plan: CompiledPlan): number[] {
  const waitedOn = new Set([...plan.deps.map((e) => e.pred), ...plan.gates.flatMap((g) => g.preds)]);
  return plan.buckets.map((b) => {
    if (b.mode !== "fixed" || b.weeks || waitedOn.has(b.index)) return Infinity;
    const fixedOn = (ds: number[]) => ds.reduce((t, d) => t + (plan.fixed.get(fixedKey(b.index, d)) ?? 0), 0);
    const demand = b.maxDemand - (b.past?.hours ?? 0) - fixedOn(b.days);
    // review hours go on the review days, even when pins elsewhere already cover the estimate
    const review = b.reviewHours - (b.past?.review ?? 0) - fixedOn(b.reviewDays);
    return Math.max(0, Math.ceil(Math.max(demand, review) * Q - 1e-6));
  });
}

/** Bucket indices with every prerequisite before the work that waits for it. */
export function topoOrder(plan: CompiledPlan): number[] {
  const { indeg, succs } = waitLinks(plan);
  const order = plan.buckets.filter((b) => indeg[b.index] === 0).map((b) => b.index);
  for (let i = 0; i < order.length; i++) for (const s of succs[order[i]]) if (--indeg[s] === 0) order.push(s);
  return order;
}

/**
 * When a bucket's even daily share is below its minimum session (a 4h task over
 * 20 days is 12 min/day), no day can follow it, many day choices cost the same
 * and the MILP spends its time proving which. Instead the ideal pace becomes
 * whole sessions every few days: error diffusion over the cumulative target,
 * so the total and the spread over time are kept. Days at or above the
 * minimum are left as they are.
 */
export function sessionShape(row: number[], cells: number[], minSession: number) {
  const small = cells.filter((d) => row[d] > 0 && row[d] < minSession);
  if (small.length === 0) return;
  let carry = 0;
  let last = -1;
  for (const d of small) {
    carry += row[d];
    row[d] = 0;
    if (carry >= minSession / 2) {
      const session = Math.max(minSession, Math.round(carry / QUANTUM) * QUANTUM);
      row[d] = session;
      carry -= session;
      last = d;
    }
  }
  // what is left (positive or negative) goes to the last session, or the last day
  const at = last >= 0 ? last : small[small.length - 1];
  row[at] = Math.max(0, row[at] + carry);
}

/**
 * `allOrderSwitches` (tests): the "done" switch of every day for every "after" link, including the ones that only repeat another
 * (the same plan either way: what is left out is what repeats)
 */
export function buildModel(compiled: CompiledPlan, opts: { coarse?: CoarseLayout | null; allOrderSwitches?: boolean } = {}): BuiltModel {
  // logged time in whole quarter hours, for the model alone
  const plan = wholeQuarters(compiled);
  const { days, buckets, fixed } = plan;
  // two-level horizon (coarse.ts): days after nearEnd are planned per cell (a week or four), not per day
  const coarse = opts.coarse ?? null;
  const far = (d: number) => coarse !== null && d > coarse.nearEnd;
  const target = span("model.targets", () => buildTargets(plan));
  const upper = buckets.map(() => days.map(() => 0));

  const obj: Term[] = [];
  const rows: ModelRow[] = [];
  const bounds: ModelBound[] = [];
  const row = (name: string, terms: Term[], op: ModelRow["op"], rhs: number, explicit = false) => rows.push(explicit ? { name, terms, op, rhs, explicit } : { name, terms, op, rhs });
  const fix = (v: string, value: number) => bounds.push({ v, lo: value, hi: value, eq: true });
  const range = (v: string, lo: number, hi: number) => bounds.push({ v, lo, hi });
  const add = (coef: number, v: string) => obj.push([coef, v]);
  /** a sum of variables, each with coefficient 1 */
  const plus = (vs: string[]): Term[] => vs.map((v) => [1, v]);
  const bins: string[] = [];
  const ints: string[] = [];
  const x = (b: number, d: number) => `x_${b}_${d}`;
  let freeCells = 0;
  // of them, far cells' variables (coarse)
  let farFree = 0;
  const switches: { y: string; day: number; waits: boolean }[] = [];
  // objective terms for work left unpaid, kept apart for unpaidCost
  const unpaid = new Map<string, number>();
  const owe = (coef: number, v: string) => {
    add(coef, v);
    unpaid.set(v, coef);
  };

  // an accepted plan's far cells (log.ts Accepted.cells): their days' hours were a spread of each cell's total,
  // so the pull toward them goes by a task's total there, shared evenly over its days, not day by day
  const accCell = acceptedCells(plan, !!coarse);
  const accShare = (b: number, d: number) => {
    const t = accCell.total.get(`${b}:${accCell.of[d]}`)!;
    return t.hours / t.days;
  };
  // near days inside an accepted far cell: one pull per task and cell over them
  const nearGroups = new Map<string, string[]>();

  // per-cell variables and constraints
  const hasY = new Set<string>();
  const most = sessionCaps(plan);
  for (const b of buckets) {
    const mixCoef = (0.5 - b.mixing) * 2 * WEIGHTS.mixing; // >0 blocks, <0 interleave
    const m = Math.max(b.minSession, 0.25);
    for (const d of b.days) {
      const day = days[d];
      const fx = fixed.get(fixedKey(b.index, d));
      if (fx !== undefined) {
        upper[b.index][d] = fx;
        if (!far(d)) fix(x(b.index, d), fx * Q);
        continue;
      }
      let U = Math.min(day.capacity, b.maxPerDay, plan.ceiling?.get(fixedKey(b.index, d)) ?? Infinity);
      if (b.mode === "fill" && !b.fillWeekdays.includes(day.weekday)) U = 0;
      U = Math.floor(U * Q + 1e-9) / Q;
      if (U < m) U = 0;
      // a floor (checked in today) is kept even below the min session
      const fl = Math.min(plan.floor.get(fixedKey(b.index, d)) ?? 0, Math.max(U, Math.floor(day.capacity * Q + 1e-9) / Q));
      if (fl > U) U = fl;
      upper[b.index][d] = U;
      if (far(d)) continue;
      if (U === 0) {
        fix(x(b.index, d), 0);
        continue;
      }
      freeCells++;
      const [y, u, v] = [`y_${b.index}_${d}`, `u_${b.index}_${d}`, `v_${b.index}_${d}`];
      range(x(b.index, d), Math.ceil(fl * Q - 1e-9), U * Q);
      // stay close to the accepted plan: two-sided where it had hours, a plain cost where it had none
      const acc = plan.accepted?.get(fixedKey(b.index, d));
      if (acc !== undefined && accCell.of[d] >= 0) nearGroups.set(`${b.index}:${accCell.of[d]}`, [...(nearGroups.get(`${b.index}:${accCell.of[d]}`) ?? []), x(b.index, d)]);
      else if (acc !== undefined) {
        if (acc > 0) {
          const [su, sv] = [`su_${b.index}_${d}`, `sv_${b.index}_${d}`];
          row(`sb_${b.index}_${d}`, [[1, x(b.index, d)], [-1, su], [1, sv]], "=", Math.round(acc * Q));
          add(WEIGHTS.stability, su);
          add(WEIGHTS.stability, sv);
        } else add(WEIGHTS.stability, x(b.index, d));
      }
      bins.push(y);
      switches.push({ y, day: d, waits: b.preds.length + b.gates.length > 0 });
      hasY.add(fixedKey(b.index, d));
      ints.push(x(b.index, d));
      // a session never has to be longer than the day can hold (a floor can open a cell below the min session)
      // time already checked in that day is the session: no minimum on top (else a 45m check-in
      // under a 1h15 minimum gets 30m more, and what's left is planned again on another day)
      if (fl <= 0) row(`ms_${b.index}_${d}`, [[1, x(b.index, d)], [-Math.ceil(Math.min(m, U) * Q - 1e-9), y]], ">=", 0, true);
      // the switch's big-M: no day needs more than the task still does (sessionCaps), which makes the
      // relaxation tighter; never under the shortest session or what's checked in there
      const M = Math.max(Math.min(U * Q, most[b.index]), Math.min(Math.ceil(m * Q - 1e-9), U * Q), Math.ceil(fl * Q - 1e-9));
      row(`mx_${b.index}_${d}`, [[1, x(b.index, d)], [-M, y]], "<=", 0, true);
      row(`dv_${b.index}_${d}`, [[1, x(b.index, d)], [-1, u], [1, v]], "=", target[b.index][d] * Q);
      const dw = b.mode === "fixed" ? WEIGHTS.devFixed : WEIGHTS.devElastic;
      add(dw, u);
      add(dw, v);
      // few days per item (TODO 14): fixed work pays a little for every day it is touched
      // (only for work that could span days: a one-session item never would, and mustn't lose ties for it)
      const dayCoef = mixCoef + (b.mode === "fixed" && b.demand > 2 * m ? WEIGHTS.dayUsed : 0);
      if (dayCoef !== 0) add(dayCoef, y);
      if (b.mode !== "fixed") add(-WEIGHTS.useSpare * (b.mode === "fill" ? 2 : 1), x(b.index, d));
    }
  }

  for (const [key, vs] of nearGroups) {
    const [b, k] = key.split(":").map(Number);
    const t = accCell.total.get(`${b}:${k}`)!;
    const want = (t.hours * vs.length) / t.days;
    if (want > 0) {
      const [su, sv] = [`su_${b}_a${k}`, `sv_${b}_a${k}`];
      row(`sb_${b}_a${k}`, [...plus(vs), [-1, su], [1, sv]], "=", Math.round(want * Q));
      add(WEIGHTS.stability, su);
      add(WEIGHTS.stability, sv);
    } else for (const v of vs) add(WEIGHTS.stability, v);
  }

  // far cells (coarse.ts): one continuous amount per bucket and cell, bounded by what its days could hold,
  // with the same pace, stability and spare-time terms as a day; no session or "day used" switches
  const cellVars = new Map<string, string>();
  // a cell's review part (rv rows): the hours on the task's review days there, when those are only some of its days
  const reviewVars = new Map<string, string>();
  // per far cell, each task's (and review part's) variable with the span of days it may use there: the
  // capacity rows inside a cell (deadlines, starts and review days mid-cell; see "inside a cell" below)
  const items = new Map<number, CellItem[]>();
  const canPool = (b: CompiledPlan["buckets"][number], d: number) =>
    poolsByRoute(days[d].commutePools ?? []).some((p) => onRoute(b.bucket.commutes, p.from, p.to) && Math.max(b.minSession, b.bucket.sitting?.min ?? 0) <= p.longest + 1e-9);
  // a summed far task's occurrences (compile.ts `occurrences`): their parts per cell, for each one's row
  const cellParts = new Map<string, { v: string; days: number[] }[]>();
  if (coarse)
    for (const b of buckets) {
      // (one occurrence: its window is the task's days, nothing to add)
      const occ = coarse.inCell && (b.occurrences?.length ?? 0) > 1 && b.days.every(far) ? b.occurrences! : null;
      const occVars: string[][] = occ ? occ.map(() => []) : [];
      const occBound = new Map<string, number>();
      const byCell = new Map<number, number[]>();
      for (const d of b.days) if (far(d)) byCell.set(coarse.cellOf[d], [...(byCell.get(coarse.cellOf[d]) ?? []), d]);
      for (const [k, ds] of byCell) {
        let fx = 0;
        let tgt = 0;
        let acc: number | undefined;
        const ups: number[] = [];
        for (const d of ds) {
          const f = fixed.get(fixedKey(b.index, d));
          if (f !== undefined) {
            fx += f;
            tgt += f;
            continue;
          }
          ups.push(upper[b.index][d]);
          tgt += target[b.index][d];
          const a = plan.accepted?.get(fixedKey(b.index, d));
          if (a !== undefined) acc = (acc ?? 0) + (accCell.of[d] >= 0 ? accShare(b.index, d) : a);
        }
        // spaced sittings: at most one day in every `spread`, so only the roomiest of those days count
        const most = b.spread > 1 ? Math.ceil(coarse.cells[k].days.length / b.spread) : ups.length;
        const ub = ups.sort((p, q) => q - p).slice(0, most).reduce((a, u) => a + u, 0);
        if (fx + ub <= 0) continue;
        const xc = `x_${b.index}_c${k}`;
        cellVars.set(`${b.index}:${k}`, xc);
        if (ub <= 0) {
          fix(xc, fx * Q);
          continue;
        }
        freeCells++;
        farFree++;
        range(xc, fx * Q, (fx + ub) * Q);
        if (coarse.inCell) {
          const open = ds.filter((d) => fixed.has(fixedKey(b.index, d)) || upper[b.index][d] > 0);
          const pool = open.some((d) => canPool(b, d));
          const list = items.get(k) ?? [];
          items.set(k, list);
          const it: CellItem = { b: b.index, v: xc, lo: open[0], hi: open.at(-1)!, ub: fx + ub, fx, pool };
          list.push(it);
          // review days are only some of its days here: a part of the cell's hours bounded by those days
          const rds = b.reviewHours > 0 ? open.filter((d) => b.reviewDays.includes(d)) : [];
          if (rds.length && rds.length < open.length) {
            const rfx = rds.reduce((t, d) => t + (fixed.get(fixedKey(b.index, d)) ?? 0), 0);
            const rub = rfx + rds.reduce((t, d) => t + (fixed.has(fixedKey(b.index, d)) ? 0 : upper[b.index][d]), 0);
            const xr = `xr_${b.index}_c${k}`;
            reviewVars.set(`${b.index}:${k}`, xr);
            range(xr, rfx * Q, rub * Q);
            row(`rl_${b.index}_c${k}`, [[1, xr], [-1, xc]], "<=", 0);
            it.review = { b: b.index, v: xr, lo: rds[0], hi: rds.at(-1)!, ub: rub, fx: rfx, pool };
            cellParts.set(`${b.index}:${k}`, [{ v: xr, days: rds }]);
          }
          // a summed task: each occurrence's hours here, on its own window's days; the cell's are their sum. Only
          // where some window here is narrower than the task's days (elsewhere the occurrence rows simply don't
          // see this cell's hours: looser, never tighter than the real plan)
          const free = open.filter((d) => !fixed.has(fixedKey(b.index, d)));
          const wins = occ ? occ.map(([s0, t0]) => free.filter((d) => d >= s0 && d <= t0)) : [];
          if (occ && wins.some((w) => w.length > 0 && w.length < free.length)) {
            const parts: CellItem[] = [];
            wins.forEach((w, j) => {
              if (!w.length) return;
              const y = `xo_${b.index}_${j}_c${k}`;
              const wub = w.reduce((t, d) => t + upper[b.index][d], 0);
              occBound.set(y, wub * Q);
              parts.push({ b: b.index, v: y, lo: w[0], hi: w.at(-1)!, ub: wub, fx: 0, pool });
              occVars[j].push(y);
              cellParts.set(`${b.index}:${k}`, [...(cellParts.get(`${b.index}:${k}`) ?? []), { v: y, days: w }]);
            });
            row(`od_${b.index}_c${k}`, [[1, xc], ...parts.map((q): Term => [-1, q.v])], "=", fx * Q);
            it.parts = parts;
          } else if (occ && fx === 0 && wins.filter((w) => w.length).length === 1) occVars[wins.findIndex((w) => w.length)].push(xc);
          // (one occurrence here: the cell's hours are all its own)
        }
        if (acc !== undefined) {
          const [su, sv] = [`su_${b.index}_c${k}`, `sv_${b.index}_c${k}`];
          row(`sb_${b.index}_c${k}`, [[1, xc], [-1, su], [1, sv]], "=", Math.round((acc + fx) * Q));
          add(WEIGHTS.stability, su);
          add(WEIGHTS.stability, sv);
        }
        const [u, v] = [`u_${b.index}_c${k}`, `v_${b.index}_c${k}`];
        row(`dv_${b.index}_c${k}`, [[1, xc], [-1, u], [1, v]], "=", tgt * Q);
        const dw = b.mode === "fixed" ? WEIGHTS.devFixed : WEIGHTS.devElastic;
        add(dw, u);
        add(dw, v);
        if (b.mode !== "fixed") add(-WEIGHTS.useSpare * (b.mode === "fill" ? 2 : 1), xc);
      }
      // each occurrence gets at most its own hours (its share of the task's), so none takes another's window
      if (occ) {
        const most = Math.ceil((b.maxDemand / occ.length) * Q - 1e-9);
        occVars.forEach((vs, j) => {
          // a part in one cell only: a bound, not a row
          if (vs.length === 1 && occBound.has(vs[0])) occBound.set(vs[0], Math.min(occBound.get(vs[0])!, most));
          else if (vs.length) row(`oc_${b.index}_${j}`, plus(vs), "<=", most);
        });
        for (const y of occBound.keys()) range(y, 0, occBound.get(y)!);
      }
    }
  const cellKeyOf = new Map([...cellVars].map(([k, v]) => [v, k]));
  /** a bucket's variables over these days: near days one each, far days their cell's once */
  const xs = (b: number, ds: Iterable<number>): string[] => {
    const out: string[] = [];
    const seen = new Set<number>();
    for (const d of ds) {
      if (!far(d)) {
        out.push(x(b, d));
        continue;
      }
      const k = coarse!.cellOf[d];
      const v = cellVars.get(`${b}:${k}`);
      if (v && !seen.has(k)) {
        seen.add(k);
        out.push(v);
      }
    }
    return out;
  };

  // spaced sittings (TODO "Before more days" D2): at most one day with time in any `spread` days in a row.
  // A fixed day with hours (logged, pinned) takes its windows' one day
  for (const b of buckets) {
    if (b.spread <= 1) continue;
    if (!b.days.length) continue;
    const inB = new Set(b.days);
    // compiled from today: a day before today with logged hours takes its windows' one day too
    const last = b.past?.last ?? null;
    for (let start = b.days[0] - b.spread + 1; start <= b.days[b.days.length - 1]; start++) {
      const win = Array.from({ length: b.spread }, (_, k) => start + k).filter((d) => inB.has(d));
      const ys = win.filter((d) => hasY.has(fixedKey(b.index, d))).map((d) => `y_${b.index}_${d}`);
      if (ys.length === 0) continue;
      const taken = win.some((d) => (fixed.get(fixedKey(b.index, d)) ?? 0) > 0) || (last !== null && last >= start) ? 1 : 0;
      if (ys.length === 1 && !taken) continue;
      row(`sp_${b.index}_${start < 0 ? `m${-start}` : start}`, plus(ys), "<=", 1 - taken);
    }
  }

  // precedence (DESIGN §3.6): done[a,d] = 1 once a's cumulative hours reach its
  // demand by day d; a successor may only get time on days where every
  // prerequisite is done (the same day included). Days before a can possibly
  // finish were already removed from successors' windows in compile.
  let orderBins = 0;
  const succsOf = new Map<number, number[]>();
  for (const { pred, succ } of plan.deps) succsOf.set(pred, [...(succsOf.get(pred) ?? []), succ]);
  // a wait for part of others (compile.ts gates) is the same with fewer hours, of one task or of several together: the
  // names end in the hours, so that a task can be waited for in more ways than one
  const waits = [
    ...[...succsOf].map(([a, succs]) => ({ a: `${a}`, end: "", preds: [a], succs, need: Math.floor(buckets[a].minDemand * Q + 1e-9), earliest: buckets[a].earliestFinish, whole: true })),
    ...plan.gates.map((g, i) => ({ a: g.preds.length > 1 ? `g${i}` : `${g.preds[0]}`, end: `_h${i}`, preds: g.preds, succs: g.succs, need: Math.round(g.need * Q), earliest: g.earliest, whole: false })),
  ];
  for (const { a, end, preds, succs, need, earliest, whole } of waits) {
    if (earliest === null) continue; // successors keep only fixed days (see compile)
    const from = preds.map((p) => buckets[p]);
    // compiled from today: hours logged before today count from the start; done already, nothing waits
    const before = from.reduce((t, p) => t + Math.round((p.past?.hours ?? 0) * Q), 0);
    if (from.some((p) => p.past) && before >= need) continue;
    // its pinned and logged hours alone make it done, and compile's earliestFinish is never before the last of them
    // (compileDeps): every day a follower can use is already past that, so the switch would be 1 on each. The link is
    // a date (the follower's start) and nothing else
    const pa = from[0];
    if (whole && !opts.allOrderSwitches && before + pa.days.reduce((t, d) => t + Math.round((fixed.get(fixedKey(pa.index, d)) ?? 0) * Q), 0) >= need) continue;
    const cells = succs.flatMap((s) => buckets[s].days.filter((d) => upper[s][d] > 0 && !fixed.has(fixedKey(s, d))).map((d) => [s, d] as const));
    if (cells.length === 0) continue;
    const first = Math.max(earliest, Math.min(...cells.map(([, d]) => d)));
    const last = Math.max(...cells.map(([, d]) => d));
    // steps: each near day, then each far cell (coarse.ts) once, named by its first day
    const stepOf = (d: number) => (far(d) ? coarse!.cells[coarse!.cellOf[d]].days[0] : d);
    const stepEnd = (d: number) => (far(d) ? coarse!.cells[coarse!.cellOf[d]].days.at(-1)! : d);
    // a gets no hours after its last day, so a switch for each later day would only repeat the one for that day (same running
    // total, and `dm` keeps them in order): the last day's serves them all
    const lastA = Math.max(...from.map((p) => p.days.reduce((m, t) => (upper[p.index][t] > 0 || fixed.has(fixedKey(p.index, t)) ? Math.max(m, t) : m), -Infinity)));
    const hours = (on: (t: number) => boolean) => from.flatMap((p) => xs(p.index, p.days.filter(on))).map((v): Term => [-1, v]);
    const stop = opts.allOrderSwitches ? last : Math.min(last, Math.max(first, lastA));
    const done = (d: number) => `dn_${a}_${stepOf(Math.min(d, stop))}${end}`;
    const cum = (d: number) => `cu_${a}_${stepOf(d)}${end}`;
    // running total of a's quanta: cu[first] = Σ over a's days up to first's step, then cu[step] = cu[prev] + a's part of it
    const firstEnd = stepEnd(first);
    row(`cu0_${a}${end}`, [[1, cum(first)], ...hours((t) => t <= firstEnd)], "=", before);
    let prev = -1;
    for (let d = first; d <= stop; d = stepEnd(d) + 1) {
      if (prev >= 0) row(`cu_${a}_${stepOf(d)}${end}_r`, [[1, cum(d)], [-1, cum(prev)], ...hours((t) => t >= d && t <= stepEnd(d))], "=", 0);
      row(`dn_${a}_${stepOf(d)}${end}_r`, [[1, cum(d)], [-need, done(d)]], ">=", 0, true);
      if (prev >= 0) row(`dm_${a}_${stepOf(d)}${end}_r`, [[1, done(prev)], [-1, done(d)]], "<=", 0);
      // far cells: "done" is a fraction (linear, DESIGN §4): what waits gets at most that share of its cell
      if (far(d)) range(done(d), 0, 1);
      else {
        bins.push(done(d));
        orderBins++;
      }
      prev = d;
    }
    const gated = new Set<string>();
    for (const [s, d] of cells) {
      if (!far(d)) {
        row(`gt_${s}_${d}_${a}${end}`, [[1, x(s, d)], [-upper[s][d] * Q, done(d)]], "<=", 0, true);
        continue;
      }
      // a far cell: its whole bound, once
      const k = coarse!.cellOf[d];
      const v = cellVars.get(`${s}:${k}`);
      if (!v || gated.has(`${s}:${k}`)) continue;
      gated.add(`${s}:${k}`);
      // fixed hours there stay whatever the order (as on a near day)
      const ds = coarse!.cells[k].days.filter((e) => buckets[s].days.includes(e));
      const ub = ds.reduce((t, e) => t + (fixed.has(fixedKey(s, e)) ? 0 : upper[s][e]), 0);
      const fx = ds.reduce((t, e) => t + (fixed.get(fixedKey(s, e)) ?? 0), 0);
      row(`gt_${s}_c${k}_${a}${end}`, [[1, v], [-ub * Q, done(d)]], "<=", fx * Q, true);
    }
  }

  // capacity per day (frozen days are fully fixed; allow fixed values to exceed capacity)
  for (const day of days) {
    if (far(day.index)) continue;
    const cells = buckets.filter((b) => b.days.includes(day.index)).map((b) => x(b.index, day.index));
    if (cells.length === 0) continue;
    let fixedSum = 0;
    let floorSum = 0;
    // logged so far, in quarters: each task's odd minutes count as the quarter they are part of (its cell's lower bound)
    let floorQ = 0;
    for (const b of buckets) {
      fixedSum += fixed.get(fixedKey(b.index, day.index)) ?? 0;
      const fl = fixed.has(fixedKey(b.index, day.index)) ? 0 : (plan.floor.get(fixedKey(b.index, day.index)) ?? 0);
      floorSum += fl;
      floorQ += Math.ceil(fl * Q - 1e-9);
    }
    // work time on commutes (compile: commutePools) is only for tasks allowed on that commute: z is the part of a
    // task's day taken from a commute's pool; the rest of the day's capacity is for everything (continuous, no binaries)
    const pools = day.frozen ? [] : poolsByRoute(day.commutePools ?? []);
    const poolQ = Math.min(Math.floor(day.capacity * Q + 1e-9), pools.reduce((a, p) => a + Math.floor(p.hours * Q + 1e-9), 0));
    const zs: string[] = [];
    const perCell = new Map<number, string[]>();
    pools.forEach((p, k) => {
      const mine: string[] = [];
      for (const b of buckets) {
        const d = day.index;
        if (!b.days.includes(d) || fixed.has(fixedKey(b.index, d)) || upper[b.index][d] <= 0) continue;
        if (!onRoute(b.bucket.commutes, p.from, p.to)) continue;
        // a session that can't be cut below the longest stretch of the commute can't use it
        if (Math.max(b.minSession, b.bucket.sitting?.min ?? 0) > p.longest + 1e-9) continue;
        const z = `z_${b.index}_${d}_${k}`;
        mine.push(z);
        perCell.set(b.index, [...(perCell.get(b.index) ?? []), z]);
      }
      if (mine.length) row(`pl_${day.index}_${k}`, plus(mine), "<=", Math.floor(p.hours * Q + 1e-9));
      zs.push(...mine);
    });
    for (const [b, list] of perCell) row(`lk_${b}_${day.index}`, [...plus(list), [-1, x(b, day.index)]], "<=", 0);
    // (what the rounding of several tasks adds isn't taken from what's left)
    const cap = Math.max(Math.floor((day.capacity - floorSum) * Q + 1e-9) + floorQ - poolQ, Math.ceil(fixedSum * Q - 1e-9) + floorQ);
    row(`cap_${day.index}`, [...plus(cells), ...zs.map((z): Term => [-1, z])], "<=", cap);
  }
  // deadlines with a time (compile.ts dueRooms): what is due by then, and what it waits for, fit before it that day
  // together (one alone: its cell's bound). Left out where it can't bind
  (plan.dueRooms ?? []).forEach((r, i) => {
    if (far(r.day)) return;
    const bs = r.buckets.filter((b) => upper[b][r.day] > 0);
    const kept = bs.reduce((s, b) => s + (fixed.has(fixedKey(b, r.day)) ? fixed.get(fixedKey(b, r.day))! * Q : Math.ceil((plan.floor.get(fixedKey(b, r.day)) ?? 0) * Q - 1e-9)), 0);
    const rhs = Math.max(Math.floor(r.room * Q + 1e-9), Math.ceil(kept - 1e-9));
    if (bs.length < 2 || bs.reduce((s, b) => s + upper[b][r.day], 0) * Q <= rhs + 1e-9) return;
    row(`ic_d${r.day}_${i}`, plus(bs.map((b) => x(b, r.day))), "<=", rhs);
  });
  // far cells: the sum of their days' hours. Commute work time counts for every task there (the
  // prototype doesn't keep it for the tasks allowed on the commute)
  if (coarse)
    for (const c of coarse.cells) {
      const vs = buckets.flatMap((b) => {
        const v = cellVars.get(`${b.index}:${c.index}`);
        return v ? [v] : [];
      });
      if (!vs.length) continue;
      let capH = 0;
      let fixedSum = 0;
      for (const d of c.days) {
        capH += days[d].capacity;
        for (const b of buckets) fixedSum += fixed.get(fixedKey(b.index, d)) ?? 0;
      }
      row(`capc_${c.index}`, plus(vs), "<=", Math.max(Math.floor(capH * Q + 1e-9), Math.ceil(fixedSum * Q - 1e-9)));
      if (coarse.inCell) rows.push(...insideCell(c.index, c.days, items.get(c.index) ?? []));
    }

  /**
   * Inside a far cell (planning/two-level.md "Deadlines inside a cell"): the cell's one capacity row lets
   * a task due on its Wednesday use the whole week's hours, and review time any of its days. For each run
   * of days from one item's first day to another's last (an item: a task's hours there, or its review part),
   * the items that fit inside it get at most those days' hours; the tasks that can't work on a commute,
   * at most those hours less the commutes' work time. Rows that can never bind (their items' bounds fit)
   * are left out. Linear, no switches, a few rows per cell.
   */
  function insideCell(k: number, cds: number[], its: CellItem[]): ModelRow[] {
    if (!its.length) return [];
    const pre = [0];
    const poolPre = [0];
    const fixedPre = [0];
    for (const d of cds) {
      const pq = Math.min(days[d].capacity, (days[d].commutePools ?? []).reduce((a, p) => a + p.hours, 0));
      pre.push(pre.at(-1)! + days[d].capacity);
      poolPre.push(poolPre.at(-1)! + pq);
      fixedPre.push(fixedPre.at(-1)! + buckets.reduce((a, b) => a + (fixed.get(fixedKey(b.index, d)) ?? 0), 0));
    }
    const at = (d: number) => d - cds[0];
    const best = new Map<string, { vs: string[]; cap: number }>();
    const add = (chosen: CellItem[], hours: number) => {
      if (!chosen.length) return;
      const fx = chosen.reduce((a, i) => a + i.fx, 0);
      const cap = Math.max(Math.floor(hours * Q + 1e-9), Math.ceil(fx * Q - 1e-9));
      // never binding: every item's bound fits
      if (chosen.reduce((a, i) => a + i.ub, 0) * Q <= cap + 1e-9) return;
      const key = chosen.map((i) => i.v).join(" + ");
      if (cap < (best.get(key)?.cap ?? Infinity)) best.set(key, { vs: chosen.map((i) => i.v), cap });
    };
    // the runs: from the cell's first day to each item's last (deadlines), from each item's first day to the
    // cell's last (starts), and each item's own span
    const all = its.flatMap((i) => [i, ...(i.review ? [i.review] : []), ...(i.parts ?? [])]);
    const runs = new Map<string, [number, number]>();
    for (const i of all) for (const r of [[cds[0], i.hi], [i.lo, cds.at(-1)!], [i.lo, i.hi]] as [number, number][]) runs.set(`${r[0]}:${r[1]}`, r);
    for (const [lo, hi] of runs.values()) {
      // a task inside the run counts whole; else its review part, if that is inside
      // (a summed task: else its occurrences' parts inside it)
      const inside = (i: CellItem) => i.lo >= lo && i.hi <= hi;
      const chosen = its.flatMap((i) => {
        if (inside(i)) return [i];
        const parts = i.parts?.filter(inside) ?? [];
        if (parts.length) return parts;
        return i.review && inside(i.review) ? [i.review] : [];
      });
      // what's fixed there for tasks not counted still takes the run's hours
      const others = fixedPre[at(hi) + 1] - fixedPre[at(lo)] - chosen.reduce((a, i) => a + i.fx, 0);
      const hours = pre[at(hi) + 1] - pre[at(lo)] - Math.max(0, others);
      const whole = lo === cds[0] && hi === cds.at(-1)!;
      if (!whole) add(chosen, hours);
      const pools = poolPre[at(hi) + 1] - poolPre[at(lo)];
      if (pools > 1e-9) add(chosen.filter((i) => !i.pool), hours - pools);
    }
    // a deadline with a time: up to its day, which only has its hours before that time (compile.ts dueRooms)
    for (const r of plan.dueRooms ?? []) {
      if (!r.due || r.day < cds[0] || r.day > cds.at(-1)!) continue;
      const chosen = its.filter((i) => i.hi < r.day || (i.hi === r.day && r.buckets.includes(i.b)));
      const others = fixedPre[at(r.day)] - chosen.reduce((a, i) => a + cds.filter((d) => d < r.day).reduce((s, d) => s + (fixed.get(fixedKey(i.b, d)) ?? 0), 0), 0);
      add(chosen, pre[at(r.day)] - Math.max(0, others) + r.room);
    }
    let n = 0;
    return [...best.values()].map(({ vs, cap }): ModelRow => ({ name: `ic_${k}_${n++}`, terms: plus(vs), op: "<=", rhs: cap }));
  }

  // demand for fixed buckets
  const shrinkW = shrinkWeight(plan);
  // per-quantum costs a plan could leave unpaid: what the gap must stay under
  const quantumCosts: number[] = [];
  // of them, those of work with near days (coarse: work wholly in far cells is planned in continuous hours)
  const nearCosts: number[] = [];
  const nearB = (b: CompiledPlan["buckets"][number]) => !coarse || b.days.some((d) => !far(d));
  for (const b of buckets) {
    if (b.mode !== "fixed") continue;
    // compiled from today (compile.ts cutPast): work with no day left is all in the past, its shortfall a
    // constant; the rest owe what the log hasn't covered
    if (b.past && !b.days.length) continue;
    const before = b.past?.hours ?? 0;
    if (b.weeks) {
      // weekly totals: one demand row per calendar week, each with its own shortfall / shrink / spare tiers
      const inB = new Set(b.days);
      // far weeks grouped in one cell (coarse.ts, four-week cells) become one row: the cell can't tell them apart
      const weeks: typeof b.weeks = [];
      const byCell = new Map<number, (typeof b.weeks)[number]>();
      for (const wk of b.weeks) {
        const fd = wk.days.find((d) => far(d));
        if (fd === undefined) {
          weeks.push(wk);
          continue;
        }
        const k = coarse!.cellOf[fd];
        const m = byCell.get(k);
        if (m) Object.assign(m, { days: [...m.days, ...wk.days], demand: m.demand + wk.demand, min: m.min + wk.min, max: m.max + wk.max });
        else {
          const c = { ...wk, days: [...wk.days] };
          byCell.set(k, c);
          weeks.push(c);
        }
      }
      weeks.forEach((wk, wi) => {
        if (b.past && !wk.days.length) return;
        const cells = xs(b.index, wk.days.filter((d) => inB.has(d)));
        const [s, o, k, e] = [`s_${b.index}_w${wi}`, `o_${b.index}_w${wi}`, `k_${b.index}_w${wi}`, `e_${b.index}_w${wi}`];
        const lhs = [...cells, s];
        const shrink = (wk.demand - wk.min) * Q;
        if (shrink > 1e-9) {
          lhs.push(k);
          range(k, 0, shrink);
          owe(shrinkW(b), k);
          quantumCosts.push(shrinkW(b));
          if (nearB(b)) nearCosts.push(shrinkW(b));
        }
        const extra = (wk.max - wk.demand) * Q;
        if (extra > 1e-9) range(e, 0, extra);
        row(`dw_${b.index}_${wi}`, [...plus(lhs), [-1, o], ...(extra > 1e-9 ? [[-1, e] as Term] : [])], "=", (wk.demand - (wk.past ?? 0)) * Q);
        owe(shortfallWeight(b), s);
        add(WEIGHTS.overshoot, o);
        if (wk.demand > 0) quantumCosts.push(shortfallWeight(b));
        if (wk.demand > 0 && nearB(b)) nearCosts.push(shortfallWeight(b));
      });
      continue;
    }
    const cells = xs(b.index, b.days);
    const [s, o, k, e] = [`s_${b.index}`, `o_${b.index}`, `k_${b.index}`, `e_${b.index}`];
    const lhs = [...cells, s];
    const shrink = (b.demand - b.minDemand) * Q;
    if (shrink > 1e-9) {
      lhs.push(k);
      range(k, 0, shrink);
      owe(shrinkW(b), k);
      quantumCosts.push(shrinkW(b));
      if (nearB(b)) nearCosts.push(shrinkW(b));
    }
    const extra = (b.maxDemand - b.demand) * Q;
    if (extra > 1e-9) range(e, 0, extra);
    row(`dm_${b.index}`, [...plus(lhs), [-1, o], ...(extra > 1e-9 ? [[-1, e] as Term] : [])], "=", (b.demand - before) * Q);
    owe(shortfallWeight(b), s);
    add(WEIGHTS.overshoot, o);
    if (b.demand > 0) quantumCosts.push(shortfallWeight(b));
    if (b.demand > 0 && nearB(b)) nearCosts.push(shortfallWeight(b));
    if (b.reviewHours > 0 && b.reviewDays.length > 0) {
      const r = `r_${b.index}`;
      // far cells: their review part where the review days are only some of the cell's
      const rvs = xs(b.index, b.reviewDays).map((v) => reviewVars.get(cellKeyOf.get(v) ?? "") ?? v);
      row(`rv_${b.index}`, plus([...rvs, r]), ">=", (b.reviewHours - (b.past?.review ?? 0)) * Q);
      owe(WEIGHTS.reviewShortfall * b.priority, r);
      quantumCosts.push(WEIGHTS.reviewShortfall * b.priority);
      if (nearB(b)) nearCosts.push(WEIGHTS.reviewShortfall * b.priority);
    }

    // weekly pace: at each week end inside the window, cumulative hours should
    // track the cumulative ideal pace. Without this, when daily shares are
    // below the min session the solver may clump sessions into some weeks.
    let cumTarget = 0;
    const upTo: string[] = [];
    const seenCell = new Set<number>();
    b.days.forEach((d, i) => {
      const fx = fixed.get(fixedKey(b.index, d));
      cumTarget += fx ?? target[b.index][d];
      if (!far(d)) upTo.push(x(b.index, d));
      else if (!seenCell.has(coarse!.cellOf[d])) {
        seenCell.add(coarse!.cellOf[d]);
        upTo.push(...xs(b.index, [d]));
      }
      // far: only where a cell ends (four-week cells hide the weeks inside)
      const isWeekEnd = days[d].weekday === 6 && i < b.days.length - 1 && (!far(d) || coarse!.cells[coarse!.cellOf[d]].days.at(-1) === d);
      if (!isWeekEnd) return;
      const [pu, pv] = [`pu_${b.index}_${d}`, `pv_${b.index}_${d}`];
      row(`pc_${b.index}_${d}`, [...plus(upTo), [-1, pu], [1, pv]], "=", cumTarget * Q);
      add(WEIGHTS.devWeekly, pu);
      add(WEIGHTS.devWeekly, pv);
    });
  }

  // the LP text: whole numbers as built, all relaxed, or with some session switches locked off
  // (printed once: every variant shares the objective, rows and bounds)
  const objText = obj.length ? joinTerms(obj.map(([c, v]) => term(c, v))) : "0 x_dummy";
  const rowsText = rows.length ? rows.map((r) => ` ${rowText(r)}`) : [" dummy: x_dummy >= 0"];
  const boundsText = bounds.map((b) => ` ${boundText(b)}`);
  const assemble = (o: { relax?: boolean; off?: ReadonlySet<string> } = {}) => {
    const on = o.off ? bins.filter((y) => !o.off!.has(y)) : bins;
    return [
      "Minimize",
      ` obj: ${objText}`,
      "Subject To",
      ...rowsText,
      "Bounds",
      ...boundsText,
      ...(o.relax ? bins.map((y) => ` 0 <= ${y} <= 1`) : []),
      ...(o.off ? [...o.off].map((y) => ` ${y} = 0`) : []),
      ...(!o.relax && ints.length ? ["General", ...chunk(ints, 20).map((c) => ` ${c.join(" ")}`)] : []),
      ...(!o.relax && on.length ? ["Binary", ...chunk(on, 20).map((c) => ` ${c.join(" ")}`)] : []),
      "End",
    ].join("\n");
  };
  const lp = assemble();
  const relaxed = () => assemble({ relax: true });
  const withOff = (off: ReadonlySet<string>) => assemble({ off });
  const locks = (fractional: Record<string, number>, openDays: number) => {
    const from = switches.reduce((a, s) => Math.min(a, s.day), Infinity) + openDays;
    return new Set(switches.filter((s) => !s.waits && s.day >= from && Math.abs(fractional[s.y] ?? 0) < 1e-9).map((s) => s.y));
  };
  const unpaidCost = (values: Record<string, number>) => [...unpaid].reduce((a, [v, coef]) => a + coef * (values[v] ?? 0), 0);
  return { lp, ir: { obj, rows, bounds, ints, bins }, target, upper, freeCells, binaries: bins.length, orderBinaries: orderBins, relaxed, locks, withOff, unpaidCost, absGap: coarse?.farGap ? coarseAbsGap(quantumCosts, nearCosts, freeCells - farFree, coarse.cells.length) : absGap(quantumCosts, freeCells), gapParts: { cheapest: Math.min(...quantumCosts), cheapestNear: Math.min(...nearCosts), nearFree: freeCells - farFree, farFree, farCells: coarse?.cells.length ?? 0 }, rows: rows.length, ...(coarse && { cellVars, reviewVars, cellParts }) };
}

/**
 * The accepted plan's far cells (log.ts Accepted.cells) as the plan's days: `of[d]`, the cell holding day d
 * (-1: none), and per task and cell its accepted hours on the days that still have an accepted value, and how
 * many such days. Only with a two-level horizon; otherwise no day is in one, and the model is as before.
 */
function acceptedCells(plan: CompiledPlan, on: boolean): { of: number[]; total: Map<string, { hours: number; days: number }> } {
  const of = plan.days.map(() => -1);
  const total = new Map<string, { hours: number; days: number }>();
  const cells = on ? plan.input.accepted?.cells : undefined;
  if (!cells?.length || !plan.accepted) return { of, total };
  let k = 0;
  for (const d of plan.days) {
    while (k < cells.length && cells[k].to < d.date) k++;
    if (k < cells.length && cells[k].from <= d.date) of[d.index] = k;
  }
  for (const [key, h] of plan.accepted) {
    const [b, d] = key.split(":").map(Number);
    if (of[d] < 0) continue;
    const t = total.get(`${b}:${of[d]}`) ?? { hours: 0, days: 0 };
    t.hours += h;
    t.days++;
    total.set(`${b}:${of[d]}`, t);
  }
  return { of, total };
}

/** A day's commute pools by direction: their hours added up, and the longest single stretch (hours). */
export function poolsByRoute(pools: NonNullable<CompiledPlan["days"][number]["commutePools"]>): { from: string; to: string; hours: number; longest: number }[] {
  const out: { from: string; to: string; hours: number; longest: number }[] = [];
  for (const p of pools) {
    const len = (p.span[1] - p.span[0]) / 60;
    const r = out.find((x) => x.from === p.from && x.to === p.to);
    if (r) {
      r.hours += p.hours;
      r.longest = Math.max(r.longest, Math.min(len, p.hours));
    } else out.push({ from: p.from, to: p.to, hours: p.hours, longest: Math.min(len, p.hours) });
  }
  return out;
}

/**
 * Per-quantum cost of shrinking a range estimate from its planned value toward
 * its min. It stays below every bucket's shortfall cost, so any item's min wins
 * over any item's planned extra, and scales with priority so more important
 * work shrinks last. The floor keeps it well above pace deviation and the
 * solver's absolute gap.
 */
export function shrinkWeight(plan: CompiledPlan): (b: CompiledPlan["buckets"][number]) => number {
  const ps = plan.buckets.filter((b) => b.mode === "fixed" && b.demand > 0 && b.priority > 0).map((b) => b.priority);
  if (ps.length === 0) return () => WEIGHTS.shrinkFloor;
  const [pMin, pMax] = [Math.min(...ps), Math.max(...ps)];
  return (b) => Math.max(WEIGHTS.shrinkFloor, 0.5 * WEIGHTS.shortfall * pMin * (b.priority / pMax));
}

/**
 * The solver's stopping gap, in objective units: it may stop once its plan is provably within
 * this of the best one.
 * - Pace noise grows with the plan: one unit (a quarter hour off the ideal pace) per 24 free
 *   cells (task-days), at least DEFAULT_ABS_GAP. A week of a few tasks stays at 8; the 8-week
 *   fixture (1495 cells) reaches the cap.
 * - At most 45, and under 90% of the cheapest quarter hour the plan could leave unpaid
 *   (`costs`: shortfall, shrink, review), so a stop never leaves one behind. Moving an accepted
 *   plan costs 2 a quarter hour, so 45 lets at most ~5 h of an 8-week plan move for nothing.
 * - No relative gap: it scales with the objective, which on a plan with overdue work is mostly
 *   unavoidable shortfall (12.2 M on the 8-week fixture, so 1% allowed 122 000 units, ~30 h of
 *   shortfall the solver could have avoided).
 * - Proving the 8-week plan within 8 takes 6–8 s; within 32–48 it stops where 1% did, ~1.4 s,
 *   with the same plan (planning/native/README.md).
 */
export function absGap(costs: number[], freeCells: number): number {
  const cheapest = costs.filter((c) => c > 0).reduce((a, c) => Math.min(a, c), Infinity);
  return Math.max(DEFAULT_ABS_GAP, Math.min(45, 0.9 * cheapest, freeCells / 24));
}

/** CoarseOptions.farGap: objective units the stop gap allows per far cell */
export const FAR_CELL_GAP = 1;

export function coarseAbsGap(costs: number[], nearCosts: number[], nearFree: number, farCells: number): number {
  const cheapest = costs.filter((c) => c > 0).reduce((a, c) => Math.min(a, c), Infinity);
  return Math.max(DEFAULT_ABS_GAP, Math.min(0.9 * cheapest, Math.min(45, nearFree / 24) + FAR_CELL_GAP * farCells));
}

/** Per-quantum cost of a bucket falling short of its min: priority-weighted, essential work a tier above. */
export function shortfallWeight(b: CompiledPlan["buckets"][number]): number {
  return WEIGHTS.shortfall * (b.bucket.essential ? WEIGHTS.essential * Math.max(b.priority, 0.2) : b.priority);
}

/** Format a coefficient without exponent notation (LP format friendly). */
export function num(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`non-finite coefficient ${n}`);
  const s = n.toFixed(6).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
}

/** A row as the LP text prints it. */
export function rowText(r: ModelRow): string {
  let s = `${r.name}: `;
  r.terms.forEach(([c, v], i) => {
    // (-0: the explicit rows subtract, "- 0 dn" when nothing is needed)
    const sign = c < 0 || Object.is(c, -0) ? "-" : "+";
    if (i === 0) s += c === 1 ? v : `${c < 0 ? "-" : ""}${num(Math.abs(c))} ${v}`;
    else s += !r.explicit && Math.abs(c) === 1 ? ` ${sign} ${v}` : ` ${sign} ${num(Math.abs(c))} ${v}`;
  });
  return `${s} ${r.op} ${num(r.rhs)}`;
}

/** A bound as the LP text prints it. */
export function boundText(b: ModelBound): string {
  return b.eq ? `${b.v} = ${num(b.lo)}` : `${num(b.lo)} <= ${b.v} <= ${num(b.hi)}`;
}

function term(coef: number, v: string): string {
  return `${coef < 0 ? "-" : "+"} ${num(Math.abs(coef))} ${v}`;
}

function joinTerms(terms: string[]): string {
  // break long objective into lines; LP format allows expressions to span lines
  return chunk(terms, 8)
    .map((c) => c.join(" "))
    .join("\n  ")
    .replace(/^\+ /, "");
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
