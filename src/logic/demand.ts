import { baseDerivedHours, demandHours, upToQuantum } from "@/core/compile";
import type { Demand, Work } from "@/core/schema";
import { uid } from "./ids";

/** How much time a task takes (its demand), as its editor shows and changes it. */

type Fixed = Extract<Demand, { kind: "fixed" }>;
type Derived = Extract<Demand, { kind: "derived" }>;

/** Another way to say how much time: as many hours where that carries over, else a start to change. */
export function demandAs(kind: Demand["kind"], prev: Demand, isParent = false): Demand {
  const prevHours = demandHours(prev, 28) ?? (isParent ? 0 : 10);
  switch (kind) {
    case "fixed":
      return { kind, hours: Math.round(prevHours) };
    case "derived":
      return { kind, items: [{ id: uid(), label: "Topics", units: 5, hoursPerUnit: 2 }], difficulty: 1, volume: 1 };
    case "rate":
      return { kind, hours: 5, per: "week" };
    case "share":
      return { kind, weight: 1 };
    case "fill":
      return { kind, weekdays: [1] };
  }
}

/** Hours the plan rounds up to its 15-minute slots: what it plans, or null when it is what was asked. */
export const roundedUp = (dm: Demand): number | null => (dm.kind === "fixed" && dm.hours > 0 && Math.abs(upToQuantum(dm.hours) - dm.hours) > 1e-6 ? upToQuantum(dm.hours) : null);

/** Time from content: its items' hours, and with difficulty and volume. */
export const contentHours = (dm: Derived) => ({ base: baseDerivedHours(dm), total: demandHours(dm, 1) ?? 0 });

/** A range around the planned time (half to double it, to start with), or that time alone. */
export function setRanged(b: Work, on: boolean) {
  const d = b.demand as Fixed;
  if (on) {
    d.min = Math.round(d.hours * 2) / 4;
    d.max = d.hours * 2;
  } else {
    delete d.min;
    delete d.max;
  }
}
/** One number of a range changed: the others follow, so at least ≤ plan ≤ at most. */
export function setInRange(b: Work, which: "min" | "hours" | "max", v: number) {
  const d = b.demand as Fixed;
  d[which] = v;
  if (which !== "min" && (d.min ?? 0) > d.hours) d.min = d.hours;
  if (which !== "max" && (d.max ?? Infinity) < d.hours) d.max = d.hours;
  if (which === "min" && v > d.hours) d.hours = v;
  if (which === "max" && v < d.hours) d.hours = v;
  if (d.min !== undefined && d.max !== undefined && d.min > d.max) d.max = d.min;
}
