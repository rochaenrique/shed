import { fixedKey, upToQuantum, type CompiledBucket, type CompiledPlan } from "./compile";

const odd = (h: number) => Math.abs(h - upToQuantum(h)) > 1e-9;

/**
 * The plan as the model reads it: logged time in whole quarter hours. The log has real minutes (a task finished after
 * 26m), and the model counts in quarters: the quick planner can't plan around a part of one. So a task's logged hours
 * round up, all its days together (not each day up to a quarter), and the day gets what that adds, so nothing is taken
 * from what's left of it. Only for the model: the log, the results and every time shown stay as they were. A plan with
 * no odd minutes comes back as it is.
 */
export function wholeQuarters(plan: CompiledPlan): CompiledPlan {
  if (![...plan.fixed.values()].some(odd) && !plan.buckets.some((b) => odd(b.past?.hours ?? 0) || odd(b.past?.review ?? 0))) return plan;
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
