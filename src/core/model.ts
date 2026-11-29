import { fixedKey, type CompiledPlan } from "./compile";
import { QUANTUM } from "./layout";

/** The model works in integer 15-minute quanta: x is a count of quanta, so every allocation is 15-min aligned. */
export const Q = 1 / QUANTUM;

/**
 * L1 — daily MILP (DESIGN §4.2).
 *
 * Variables per free cell (bucket b, day d):
 *   x  quanta allocated (integer; hours = x / Q)           y  binary "session happens"
 *   u,v  deviation above/below the ideal-pace target t[b,d]
 * Per bucket: s (shortfall), o (overshoot, only possible via locks), r (review shortfall).
 *
 * Objective (minimise), in decreasing order of magnitude:
 *   priority-weighted shortfall  ≫  deviation from ideal pace  +  mixing penalty/reward  −  use of spare capacity
 */

export const WEIGHTS = {
  shortfall: 1000,
  overshoot: 100,
  reviewShortfall: 500,
  devFixed: 1,
  devElastic: 0.5,
  /** per quantum of cumulative drift from the ideal pace at each week end (fixed buckets) */
  devWeekly: 1,
  /** hours-equivalent cost (blocks) or reward (interleaved) of one extra session in a day */
  mixing: 1.5,
  useSpare: 0.05,
} as const;

export interface BuiltModel {
  lp: string;
  /** target[b][d], hours — the "ideal pace" each bucket would follow alone */
  target: number[][];
  /** upper bound per cell, 0 when the cell is outside the window */
  upper: number[][];
  freeCells: number;
  binaries: number;
}

export function buildTargets(plan: CompiledPlan): number[][] {
  const { days, buckets, fixed, input } = plan;
  const ramp = input.modifiers.rampUp;
  const T = buckets.map(() => days.map(() => 0));
  const isFree = (b: number, d: number) => !fixed.has(fixedKey(b, d));

  // fixed buckets: spread remaining demand over free window days ∝ capacity × ramp
  const fixedLoad = days.map(() => 0);
  for (const b of buckets) {
    if (b.mode !== "fixed") continue;
    const free = b.days.filter((d) => isFree(b.index, d));
    let done = 0;
    for (const d of b.days) if (!isFree(b.index, d)) done += fixed.get(fixedKey(b.index, d))!;
    const remaining = Math.max(0, b.demand - done);
    const reviewSet = new Set(b.reviewDays);
    const reviewRemaining = Math.min(remaining, b.reviewHours);
    const baseRemaining = remaining - reviewRemaining;

    const spread = (cells: number[], total: number) => {
      const w = cells.map((d, i) => {
        const pos = cells.length > 1 ? i / (cells.length - 1) : 1;
        return days[d].capacity * (ramp.enabled ? 1 + ramp.strength * pos : 1);
      });
      const sum = w.reduce((a, c) => a + c, 0);
      if (sum <= 0) return;
      cells.forEach((d, i) => (T[b.index][d] += (total * w[i]) / sum));
    };
    spread(free, baseRemaining);
    spread(free.filter((d) => reviewSet.has(d)), reviewRemaining);
    sessionShape(T[b.index], free, Math.max(b.minSession, QUANTUM));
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

export function buildModel(plan: CompiledPlan): BuiltModel {
  const { days, buckets, fixed } = plan;
  const target = buildTargets(plan);
  const upper = buckets.map(() => days.map(() => 0));

  const obj: string[] = [];
  const rows: string[] = [];
  const bounds: string[] = [];
  const bins: string[] = [];
  const ints: string[] = [];
  const x = (b: number, d: number) => `x_${b}_${d}`;
  let freeCells = 0;

  // per-cell variables and constraints
  for (const b of buckets) {
    const mixCoef = (0.5 - b.mixing) * 2 * WEIGHTS.mixing; // >0 blocks, <0 interleave
    const m = Math.max(b.minSession, 0.25);
    for (const d of b.days) {
      const day = days[d];
      const fx = fixed.get(fixedKey(b.index, d));
      if (fx !== undefined) {
        bounds.push(`${x(b.index, d)} = ${num(fx * Q)}`);
        upper[b.index][d] = fx;
        continue;
      }
      let U = Math.min(day.capacity, b.maxPerDay);
      if (b.mode === "fill" && !b.fillWeekdays.includes(day.weekday)) U = 0;
      U = Math.floor(U * Q + 1e-9) / Q;
      if (U < m) U = 0;
      upper[b.index][d] = U;
      if (U === 0) {
        bounds.push(`${x(b.index, d)} = 0`);
        continue;
      }
      freeCells++;
      const [y, u, v] = [`y_${b.index}_${d}`, `u_${b.index}_${d}`, `v_${b.index}_${d}`];
      bounds.push(`0 <= ${x(b.index, d)} <= ${num(U * Q)}`);
      bins.push(y);
      ints.push(x(b.index, d));
      rows.push(`ms_${b.index}_${d}: ${x(b.index, d)} - ${num(Math.ceil(m * Q - 1e-9))} ${y} >= 0`);
      rows.push(`mx_${b.index}_${d}: ${x(b.index, d)} - ${num(U * Q)} ${y} <= 0`);
      rows.push(`dv_${b.index}_${d}: ${x(b.index, d)} - ${u} + ${v} = ${num(target[b.index][d] * Q)}`);
      const dw = b.mode === "fixed" ? WEIGHTS.devFixed : WEIGHTS.devElastic;
      obj.push(term(dw, u), term(dw, v));
      if (mixCoef !== 0) obj.push(term(mixCoef, y));
      if (b.mode !== "fixed") obj.push(term(-WEIGHTS.useSpare * (b.mode === "fill" ? 2 : 1), x(b.index, d)));
    }
  }

  // capacity per day (frozen days are fully fixed; allow fixed values to exceed capacity)
  for (const day of days) {
    const cells = buckets.filter((b) => b.days.includes(day.index)).map((b) => x(b.index, day.index));
    if (cells.length === 0) continue;
    let fixedSum = 0;
    for (const b of buckets) fixedSum += fixed.get(fixedKey(b.index, day.index)) ?? 0;
    const cap = Math.max(Math.floor(day.capacity * Q + 1e-9), fixedSum * Q);
    rows.push(`cap_${day.index}: ${cells.join(" + ")} <= ${num(cap)}`);
  }

  // demand for fixed buckets
  for (const b of buckets) {
    if (b.mode !== "fixed") continue;
    const cells = b.days.map((d) => x(b.index, d));
    const [s, o] = [`s_${b.index}`, `o_${b.index}`];
    rows.push(`dm_${b.index}: ${[...cells, s].join(" + ")} - ${o} = ${num(b.demand * Q)}`);
    obj.push(term(WEIGHTS.shortfall * b.priority, s), term(WEIGHTS.overshoot, o));
    if (b.reviewHours > 0 && b.reviewDays.length > 0) {
      const r = `r_${b.index}`;
      rows.push(`rv_${b.index}: ${[...b.reviewDays.map((d) => x(b.index, d)), r].join(" + ")} >= ${num(b.reviewHours * Q)}`);
      obj.push(term(WEIGHTS.reviewShortfall * b.priority, r));
    }

    // weekly pace: at each week end inside the window, cumulative hours should
    // track the cumulative ideal pace. Without this, when daily shares are
    // below the min session the solver may clump sessions into some weeks.
    let cumTarget = 0;
    const upTo: string[] = [];
    b.days.forEach((d, i) => {
      const fx = fixed.get(fixedKey(b.index, d));
      cumTarget += fx ?? target[b.index][d];
      upTo.push(x(b.index, d));
      const isWeekEnd = days[d].weekday === 6 && i < b.days.length - 1;
      if (!isWeekEnd) return;
      const [pu, pv] = [`pu_${b.index}_${d}`, `pv_${b.index}_${d}`];
      rows.push(`pc_${b.index}_${d}: ${upTo.join(" + ")} - ${pu} + ${pv} = ${num(cumTarget * Q)}`);
      obj.push(term(WEIGHTS.devWeekly, pu), term(WEIGHTS.devWeekly, pv));
    });
  }

  const lp = [
    "Minimize",
    ` obj: ${obj.length ? joinTerms(obj) : "0 x_dummy"}`,
    "Subject To",
    ...(rows.length ? rows.map((r) => ` ${r}`) : [" dummy: x_dummy >= 0"]),
    "Bounds",
    ...bounds.map((b) => ` ${b}`),
    ...(ints.length ? ["General", ...chunk(ints, 20).map((c) => ` ${c.join(" ")}`)] : []),
    ...(bins.length ? ["Binary", ...chunk(bins, 20).map((c) => ` ${c.join(" ")}`)] : []),
    "End",
  ].join("\n");

  return { lp, target, upper, freeCells, binaries: bins.length };
}

/** Format a coefficient without exponent notation (LP format friendly). */
export function num(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`non-finite coefficient ${n}`);
  const s = n.toFixed(6).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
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
