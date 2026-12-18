// LP-text tools for the speed study: rewrite rows of a built model (reformulations) and price a solution
// in the original model (fix its integers, solve the rest as an LP).
import { fixedKey, type CompiledPlan } from "../../src/core/compile";
import { Q, type BuiltModel } from "../../src/core/model";
import type { CoarseLayout } from "../../src/core/coarse";

export interface Sections {
  obj: string[];
  rows: string[];
  bounds: string[];
  general: string[];
  binary: string[];
}

export function split(lp: string): Sections {
  const s: Sections = { obj: [], rows: [], bounds: [], general: [], binary: [] };
  let cur: string[] | null = null;
  for (const line of lp.split("\n")) {
    const t = line.trim();
    if (t === "Minimize") cur = s.obj;
    else if (t === "Subject To") cur = s.rows;
    else if (t === "Bounds") cur = s.bounds;
    else if (t === "General") cur = s.general;
    else if (t === "Binary") cur = s.binary;
    else if (t === "End") cur = null;
    else if (cur) cur.push(line);
  }
  return s;
}

export function join(s: Sections): string {
  return [
    "Minimize",
    ...s.obj,
    "Subject To",
    ...s.rows,
    "Bounds",
    ...s.bounds,
    ...(s.general.length ? ["General", ...s.general] : []),
    ...(s.binary.length ? ["Binary", ...s.binary] : []),
    "End",
  ].join("\n");
}

/** names of the integer and binary columns */
export function integers(s: Sections): string[] {
  return [...s.general, ...s.binary].flatMap((l) => l.trim().split(/\s+/)).filter(Boolean);
}

/**
 * The original model with these integer columns fixed (rounded), solved as an LP: what the solution
 * costs in the model the app solves. Missing integers count as 0.
 */
export function fixedLP(lp: string, values: Record<string, number>): string {
  const s = split(lp);
  const ints = integers(s);
  s.bounds.push(...ints.map((v) => ` ${v} = ${Math.round(values[v] ?? 0)}`));
  s.general = [];
  s.binary = [];
  return join(s);
}

/**
 * each bucket's remaining demand at most (quanta), for fixed buckets without weekly totals; else Infinity.
 * Not for work others wait on: it may take more than its estimate (overshoot) to count as done earlier,
 * when its own pinned hours come later (seen on the January draft), so capping it changes the optimum.
 */
export function remaining(plan: CompiledPlan): number[] {
  const waitedOn = new Set(plan.deps.map((e) => e.pred));
  return plan.buckets.map((b) => {
    if (b.mode !== "fixed" || b.weeks || waitedOn.has(b.index)) return Infinity;
    let fx = 0;
    for (const d of b.days) fx += plan.fixed.get(fixedKey(b.index, d)) ?? 0;
    return Math.max(0, Math.round((b.maxDemand - (b.past?.hours ?? 0) - fx) * Q));
  });
}

export interface Reform {
  /** big-M of each session switch at most the task's remaining demand (never under its minimum session) */
  tightM?: boolean;
  /** pace targets (dv and pc right-hand sides) in whole quanta */
  intTargets?: boolean;
  /** x continuous: only the switches stay whole */
  contX?: boolean;
}

export function reform(plan: CompiledPlan, model: BuiltModel, r: Reform, layout: CoarseLayout | null = null): string {
  const s = split(model.lp);
  const rem = remaining(plan);
  const minQ = plan.buckets.map((b) => Math.ceil(Math.max(b.minSession, 0.25) * Q - 1e-9));
  if (r.tightM)
    s.rows = s.rows.map((line) => {
      const m = /^ mx_(\d+)_(\d+): (x_\d+_\d+) - ([\d.]+) (y_\d+_\d+) <= 0$/.exec(line);
      if (!m) return line;
      const b = Number(m[1]);
      const U = Number(m[4]);
      const Ut = Math.max(Math.min(U, rem[b]), Math.min(minQ[b], U));
      return Ut < U ? ` mx_${m[1]}_${m[2]}: ${m[3]} - ${Ut} ${m[5]} <= 0` : line;
    });
  if (r.intTargets)
    s.rows = s.rows.map((line) => {
      const m = /^ ((?:dv|pc)_\S+: .* = )(-?[\d.]+)$/.exec(line);
      return m ? ` ${m[1]}${Math.round(Number(m[2]))}` : line;
    });
  if (r.contX) s.general = [];
  void layout;
  return join(s);
}
