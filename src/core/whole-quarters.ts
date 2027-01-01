import { fixedKey, upToQuantum, type CompiledBucket, type CompiledPlan } from "./compile";
import { QUANTUM } from "./layout";

const odd = (h: number) => Math.abs(h - upToQuantum(h)) > 1e-9;

/**
 * The plan as the model reads it: in whole quarter hours. The log has real minutes, and the model counts in quarters:
 * the quick planner can't plan around a part of one. The one rule for odd minutes (DESIGN §8.9): minutes are added up
 * first and rounded once, so what is under on one cancels what is over on another.
 * - What was logged: a task's hours round up, all its days together (not each day up to a quarter), and the day gets
 *   what that adds, so nothing is taken from what's left of it.
 * - What is left of the tasks still open: added up in the order they are due, and a task gets its last quarter when the
 *   sum needs one. So what is left by any deadline is never short of the real minutes, and never a quarter over them.
 * Only for the model: the log, the results and every time shown stay as they were. A plan with no odd minutes comes
 * back as it is.
 */
export function wholeQuarters(plan: CompiledPlan): CompiledPlan {
  if (![...plan.fixed.values()].some(odd) && ![...plan.floor.values()].some(odd) && !plan.buckets.some((b) => odd(b.past?.hours ?? 0) || odd(b.past?.review ?? 0))) return plan;
  const more = lastQuarters(plan);
  const fixed = new Map(plan.fixed);
  const added = new Map<string, number>();
  const capacity = plan.days.map((d) => d.capacity);

  const buckets = plan.buckets.map((b): CompiledBucket => {
    // the running total, and what it is in quarters. A task still open that was checked in today is rounded up in the
    // model itself (floorQ): that much less here, else it would be rounded up twice
    let sum = b.past?.hours ?? 0;
    for (const d of plan.days) {
      const f = fixed.has(fixedKey(b.index, d.index)) ? 0 : (plan.floor.get(fixedKey(b.index, d.index)) ?? 0);
      sum -= upToQuantum(f) - f;
    }
    let whole = Math.max(0, upToQuantum(sum));
    const before = whole;
    for (const d of plan.days) {
      const k = fixedKey(b.index, d.index);
      const h = fixed.get(k);
      if (!h) continue;
      sum += h;
      const q = Math.max(whole, upToQuantum(sum)) - whole;
      whole += q;
      fixed.set(k, q);
      added.set(k, q - h);
      if (!d.frozen) capacity[d.index] += q - h;
    }
    return {
      ...b,
      // (a finished task needs what was logged on it)
      ...(b.mode === "fixed" && { demand: upToQuantum(b.demand), minDemand: upToQuantum(b.minDemand), maxDemand: upToQuantum(b.maxDemand) }),
      ...(more.has(b.index) && { demand: b.demand + QUANTUM, minDemand: b.minDemand + QUANTUM, maxDemand: b.maxDemand + QUANTUM }),
      ...(b.past && { past: { ...b.past, hours: before, review: Math.min(before, upToQuantum(b.past.review)) } }),
      ...(b.past && b.weeks && { weeks: b.weeks.map((w) => ({ ...w, past: upToQuantum(w.past ?? 0) })) }),
    };
  });
  return {
    ...plan,
    buckets,
    fixed,
    days: plan.days.map((d) => (capacity[d.index] === d.capacity ? d : { ...d, capacity: capacity[d.index] })),
    ...(plan.dueRooms && { dueRooms: plan.dueRooms.map((r) => ({ ...r, room: r.room + r.buckets.reduce((s, b) => s + (added.get(fixedKey(b, r.day)) ?? 0), 0) })) }),
  };
}

/**
 * The open tasks whose last, partly used quarter is still needed. Logged hours round up, so a task with 38 of its 45
 * minutes done has nothing left in the model: one is nothing, but a week of them is hours that are in no day.
 */
function lastQuarters(plan: CompiledPlan): Set<number> {
  const out = new Set<number>();
  const open = plan.buckets.filter((b) => b.mode === "fixed" && !b.weeks && !b.occurrences && b.reviewHours <= 0 && b.days.length && !plan.input.done?.has(b.bucket.id));
  // what is left so far, and the quarters given for it. A task left with less than its shortest session would get all of
  // one for its minutes: another takes the quarter if it can
  let [sum, given] = [0, 0];
  const short: { index: number; left: number }[] = [];
  for (const b of open.sort((x, y) => (x.to < y.to ? -1 : x.to > y.to ? 1 : 0) || x.index - y.index)) {
    const logged = plan.days.reduce((s, d) => s + (plan.fixed.get(fixedKey(b.index, d.index)) ?? plan.floor.get(fixedKey(b.index, d.index)) ?? 0), b.past?.hours ?? 0);
    const left = b.demand - logged;
    if (left <= 1e-6 || !odd(left)) continue;
    const whole = upToQuantum(left) - QUANTUM;
    sum += left;
    given += whole;
    if (upToQuantum(sum) - given < QUANTUM - 1e-6) continue;
    if (whole + QUANTUM < b.minSession - 1e-6) short.push({ index: b.index, left });
    else {
      out.add(b.index);
      given += QUANTUM;
    }
  }
  for (const s of short.sort((x, y) => y.left - x.left || x.index - y.index)) {
    if (upToQuantum(sum) - given < QUANTUM - 1e-6) break;
    out.add(s.index);
    given += QUANTUM;
  }
  return out;
}
