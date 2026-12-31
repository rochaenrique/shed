import { fixedKey, type CompiledBucket, type CompiledPlan } from "./compile";
import { outsideMinutes, type Session } from "./layout";

const EPS = 1e-6;
/** Layouts tried per piece: a task with a long window and no room anywhere shouldn't lay out the whole plan. */
const TRIES = 40;

/**
 * Work never runs past a day's free time (the user, 22 Dec 2026). The solver only knows a day's hours, so a day of short
 * gaps can get a piece no gap holds (a 1h sitting, two half hours free), and the layout put it after everything
 * else: 22:00–22:30 with free days ahead. Such a piece goes to the nearest day of its window with room for it (later
 * ones first); with none, it isn't planned, and the task says how much it is short. Hours you put on a day yourself
 * (a fixed block, a pin) stay there.
 *
 * `alloc` (hours per bucket and day, `skip` settled days in front) and `laid` (each day's layout) are changed in
 * place. `lay` lays a day out again from `alloc`; `free` says whether a day's layout may change on its own.
 */
export function moveOverruns<L extends { sessions: Session[] }>(
  plan: CompiledPlan,
  alloc: number[][],
  laid: L[],
  opts: { skip: number; last: number; lay: (day: number) => L; free: (day: number) => boolean; upper: (b: CompiledBucket, day: number) => number },
): void {
  const { skip, last, lay } = opts;
  const total = (d: number) => alloc.reduce((s, row) => s + row[d + skip], 0);
  const succs = new Map<number, number[]>();
  for (const e of plan.deps) succs.set(e.pred, [...(succs.get(e.pred) ?? []), e.succ]);
  for (const g of plan.gates) for (const p of g.preds) succs.set(p, [...(succs.get(p) ?? []), ...g.succs]);

  const allowed = (b: CompiledBucket, from: number, to: number, h: number): boolean => {
    const row = alloc[b.index];
    const had = row[to + skip];
    if (plan.days[to].frozen || plan.fixed.has(fixedKey(b.index, to)) || !opts.free(to)) return false;
    if (had + h > opts.upper(b, to) + EPS || total(to) + h > plan.days[to].capacity + EPS || had + h < b.minSession - EPS) return false;
    // a week's own hours stay in it, a review's in its days
    if (b.weeks && !b.weeks.some((w) => w.days.includes(from) && w.days.includes(to))) return false;
    if (b.reviewHours > 0 && b.reviewDays.includes(from) && !b.reviewDays.includes(to)) return false;
    if (b.spread > 1) for (let d = Math.max(0, to - b.spread + 1); d < Math.min(plan.days.length, to + b.spread); d++) if (d !== to && row[d + skip] > EPS) return false;
    // it stays after what it waits for, and before what waits for it
    if (to < from) return b.preds.length + b.gates.length === 0;
    return (succs.get(b.index) ?? []).every((s) => alloc[s].slice(0, to + skip + 1).every((x) => x <= EPS));
  };
  /** Puts `h` hours of `b` from day `from` on the nearest day that lays out with them inside its free time. */
  const place = (b: CompiledBucket, from: number, h: number): boolean => {
    const days = [...b.days.filter((d) => d > from && d <= last), ...b.days.filter((d) => d < from).reverse()];
    let tries = TRIES;
    for (const to of days) {
      if (!allowed(b, from, to, h)) continue;
      if (tries-- <= 0) return false;
      alloc[b.index][to + skip] += h;
      const next = lay(to);
      if (outsideMinutes(next.sessions) <= outsideMinutes(laid[to + skip].sessions) + EPS) {
        laid[to + skip] = next;
        return true;
      }
      alloc[b.index][to + skip] -= h;
    }
    return false;
  };

  for (let day = 0; day <= last; day++) {
    if (plan.days[day].frozen || !opts.free(day)) continue;
    // taking a piece away can lay the rest out another way: again until nothing is left over (each round takes some)
    for (let round = 0; round < 20; round++) {
      const s = laid[day + skip].sessions.find((x) => x.outside && !plan.fixed.has(fixedKey(x.bucketIndex, day)) && !plan.buckets[x.bucketIndex].occurrences);
      if (!s) break;
      const b = plan.buckets[s.bucketIndex];
      const row = alloc[b.index];
      const all = row[day + skip];
      const h = Math.min(s.duration, all);
      row[day + skip] = all - h;
      if (!place(b, day, h) && all - h > EPS && !((plan.floor.get(fixedKey(b.index, day)) ?? 0) > 0)) {
        // too short a piece for a day of its own: the task's whole time that day goes, if there's room for it
        row[day + skip] = 0;
        if (!place(b, day, all)) row[day + skip] = all - h;
      }
      laid[day + skip] = lay(day);
    }
  }
}
