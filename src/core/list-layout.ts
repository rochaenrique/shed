import { fixedKey, gateDay, type CompiledBucket, type CompiledDay, type CompiledPlan } from "./compile";
import { toMinutes } from "./events";
import type { Session } from "./layout";

/**
 * A List day in the plan (docs/list-days-plan.md): what is planned on it, with no clock times. Its `sessions` hold only
 * what does have a time: tasks you set at one, and blocks checked in at one. So whoever reads sessions shows no false time.
 */
export interface ListItem {
  bucketIndex: number;
  /** hours for that day, those done included */
  hours: number;
  /** of them, logged already */
  done: number;
  /** you set it at this time (minutes since midnight) */
  at?: number;
  /** due that day at this time */
  by?: number;
  /** needed that day for a deadline: the days after it can't hold everything due by then */
  must?: true;
}

export interface ListHours {
  /** what the day has for work, after the buffer, with what was kept beyond its hours */
  of: number;
  /** really worked, each minute once */
  worked: number;
  /** left to plan, in quarter hours */
  left: number;
  /** the hours typed for the day, when they were */
  typed?: true;
}

/** Of a List day's hours, those left after some work: planned in quarter hours, rounded up. */
export const hoursLeft = (of: number, worked: number): number => Math.max(0, worked > 0 ? Math.ceil((Math.floor(of * 4 + 1e-6) / 4 - worked) * 4 - 1e-6) / 4 : of);

export function listDay(plan: CompiledPlan, d: CompiledDay, index: number, alloc: number[][], must: ReadonlySet<number>): { sessions: Session[]; list: ListItem[]; listHours: ListHours } {
  const { input } = plan;
  const today = input.now?.date === d.date;
  const list: ListItem[] = [];
  const sessions: Session[] = [];
  for (const b of plan.buckets) {
    const hours = alloc[b.index][index];
    const logged = d.frozen ? hours : (input.actuals.find((a) => a.workId === b.bucket.id && a.date === d.date)?.hours ?? 0);
    if (hours <= 1e-9) continue;
    const clock = input.blocks?.get(`${b.bucket.id}|${d.date}`) ?? [];
    const set = d.frozen ? [] : input.locks.filter((l) => l.start && l.workId === b.bucket.id && l.date === d.date && !clock.some((c) => c.start === toMinutes(l.start!)));
    for (const c of clock) sessions.push({ bucketIndex: b.index, start: c.start / 60, duration: c.hours, done: true });
    for (const l of set) sessions.push({ bucketIndex: b.index, start: toMinutes(l.start!) / 60, duration: l.hours, pinned: true });
    list.push({
      bucketIndex: b.index,
      hours,
      done: Math.min(hours, logged),
      ...(set.length && { at: Math.min(...set.map((l) => toMinutes(l.start!))) }),
      ...(b.dueAt && d.date === b.to && !d.frozen && { by: b.dueAt.minute }),
      ...(must.has(b.index) && { must: true as const }),
    });
  }
  sessions.sort((a, b) => a.start - b.start);
  const worked = input.worked?.get(d.date) ?? 0;
  const of = d.list?.hours ?? d.capacity;
  return { sessions, list, listHours: { of, worked, left: d.frozen ? 0 : today ? hoursLeft(of, worked) : of, ...(d.list?.typed && { typed: true as const }) } };
}

/**
 * The tasks a day has to work on for the deadlines to be met: for each deadline, when what is due by it (what others
 * due by it wait for, too) is more than the days after can hold. The first open day only: it is what "today" asks.
 */
export function mustToday(plan: CompiledPlan, day: number): Set<number> {
  const out = new Set<number>();
  const date = plan.days[day].date;
  // due as early as what waits for it
  const due = plan.buckets.map((b) => (b.mode === "fixed" ? b.to : "9999-12-31"));
  for (let grew = true; grew; ) {
    grew = false;
    for (const b of plan.buckets) for (const p of b.preds) {
      if (due[b.index] >= due[p]) continue;
      due[p] = due[b.index];
      grew = true;
    }
  }
  // hours still to do from this day on: less what was logged on it, and fixed on the days before
  const before = (i: number) => (plan.past?.days ?? []).reduce((s, d) => s + (plan.past!.fixed.get(fixedKey(i, d.index)) ?? 0), 0) + plan.days.slice(0, day).reduce((s, d) => s + (plan.fixed.get(fixedKey(i, d.index)) ?? 0), 0);
  const need = plan.buckets.map((b) => (b.mode === "fixed" ? Math.max(0, b.minDemand - before(b.index) - (plan.floor.get(fixedKey(b.index, day)) ?? 0)) : 0));
  // a part of one task that others wait for, due as early as they are
  const parts = plan.gates.flatMap((g) => {
    if (g.preds.length > 1) return [];
    const p = plan.buckets[g.preds[0]];
    const hours = need[p.index] - (p.minDemand - g.need);
    const by = g.succs.reduce((d, s) => (due[s] < d ? due[s] : d), due[p.index]);
    return hours > 1e-6 && by < due[p.index] ? [{ index: p.index, hours, by }] : [];
  });
  const dates = [...new Set([...due.filter((_, i) => need[i] > 1e-6), ...parts.map((p) => p.by)].filter((d) => d >= date && d < "9999"))].sort();
  let [k, room] = [day + 1, 0];
  for (const dl of dates) {
    for (; k < plan.days.length && plan.days[k].date <= dl; k++) room += plan.days[k].capacity;
    const mine = plan.buckets.filter((b) => need[b.index] > 1e-6 && due[b.index] <= dl);
    const early = new Map<number, number>();
    for (const p of parts) if (p.by <= dl && due[p.index] > dl) early.set(p.index, Math.max(early.get(p.index) ?? 0, p.hours));
    if (mine.reduce((s, b) => s + need[b.index], 0) + [...early.values()].reduce((s, h) => s + h, 0) <= room + 1e-6) continue;
    for (const b of mine) out.add(b.index);
    for (const i of early.keys()) out.add(i);
  }
  return out;
}

/** The parts of others it waits for are in by that day (an index of `alloc`). */
const opened = (plan: CompiledPlan, b: CompiledBucket, alloc: number[][], to: number) => b.gates.every((g) => gateDay(plan.gates[g], (p, d) => alloc[p][d], to + 1) !== null);

/** List days filled this far ahead: later ones are filled when they come near. */
const FILL_DAYS = 14;

/**
 * A List day's hours are what you'll work, so they are used: the solver spreads work with time to spare over the days,
 * and what it left free on a near List day is filled from the task's later days, the latest first. Most important
 * tasks first. `alloc` (hours per bucket and day, `skip` settled days in front) is changed in place, before the layout.
 */
export function fillListDays(plan: CompiledPlan, alloc: number[][], opts: { skip: number; last: number; upper: (b: CompiledBucket, day: number) => number }): void {
  const { skip, last } = opts;
  if (!plan.days.some((d) => d.list)) return;
  const start = plan.days.findIndex((d) => !d.frozen);
  if (start < 0) return;
  const open = plan.buckets
    .filter((b) => b.spread <= 1 && !b.occurrences && !plan.input.done?.has(b.bucket.id))
    .sort((a, b) => Number(!!b.bucket.essential) - Number(!!a.bucket.essential) || (b.bucket.priority ?? 1) - (a.bucket.priority ?? 1) || (a.to < b.to ? -1 : a.to > b.to ? 1 : 0) || a.index - b.index);
  const fixedOn = (b: CompiledBucket, d: number) => plan.fixed.has(fixedKey(b.index, d));
  for (let day = start; day <= Math.min(last, start + FILL_DAYS - 1); day++) {
    const d = plan.days[day];
    if (!d.list || d.frozen) continue;
    // (today's logged minutes aren't quarter hours: only whole ones that fit are added)
    let spare = Math.floor((d.capacity - alloc.reduce((s, row) => s + row[day + skip], 0)) * 4 + 1e-6) / 4;
    // a task just put on the day can be what another waits for: again until nothing more fits
    for (let grew = true; grew && spare > 1e-6; ) {
      grew = false;
      for (const b of open) {
        if (spare < 0.25 - 1e-6) break;
        if (!b.days.includes(day) || fixedOn(b, day)) continue;
        // what it waits for is done by then (that day at the latest: the list puts it first)
        if (!b.preds.every((p) => alloc[p].slice(day + skip + 1).every((h) => h <= 1e-6)) || !opened(plan, b, alloc, day + skip)) continue;
        const row = alloc[b.index];
        // (the solver's own limit is in quarter hours of the whole day: too tight on one with odd minutes logged)
        const most = opts.upper(b, day) > 0 && (plan.floor.get(fixedKey(b.index, day)) ?? 0) > 0 ? b.maxPerDay : opts.upper(b, day);
        let room = Math.floor(Math.min(spare, most - row[day + skip]) * 4 + 1e-6) / 4;
        const take: [number, number][] = [];
        for (let from = last; from > day && room > 1e-6; from--) {
          const has = row[from + skip];
          if (has <= 1e-6 || fixedOn(b, from)) continue;
          if (b.weeks && !b.weeks.some((k) => k.days.includes(from) && k.days.includes(day))) continue;
          if (b.reviewHours > 0 && b.reviewDays.includes(from) && !b.reviewDays.includes(day)) continue;
          // what stays there is nothing, or a session long enough
          const h = has <= room + 1e-6 ? has : Math.min(room, Math.floor((has - b.minSession) * 4 + 1e-6) / 4);
          if (h < 0.25 - 1e-6) continue;
          take.push([from, h]);
          room -= h;
        }
        const h = take.reduce((s, [, x]) => s + x, 0);
        const left = row.slice(day + skip + 1).reduce((s, x) => s + x, 0) - h;
        if (h < 0.25 - 1e-6 || (row[day + skip] + h < b.minSession - 1e-6 && left > 1e-6)) continue;
        for (const [from, x] of take) row[from + skip] -= x;
        row[day + skip] += h;
        spare -= h;
        grew = true;
      }
    }
    importantFirst(plan, alloc, open, day, opts);
  }
}

/**
 * On a List day the most important work comes first: while everything fits, the solver doesn't mind which task goes where,
 * but someone working down a list does. A task's later hours change places with those of a less important one on the
 * day, wherever that one can go: its deadline, what waits for it and what it waits for still hold.
 */
function importantFirst(plan: CompiledPlan, alloc: number[][], open: CompiledBucket[], day: number, { skip, last, upper }: Parameters<typeof fillListDays>[2]): void {
  const rank = (b: CompiledBucket) => (b.bucket.essential ? 1e6 : 0) + (b.bucket.priority ?? 1);
  const fixedOn = (b: CompiledBucket, d: number) => plan.fixed.has(fixedKey(b.index, d));
  const rest = (b: CompiledBucket, from: number, to = Infinity) => alloc[b.index].slice(from + skip, to === Infinity ? undefined : to + skip).reduce((s, h) => s + h, 0);
  const free = (b: CompiledBucket) => !b.weeks && b.reviewHours <= 0;
  const succs = (v: CompiledBucket) => plan.buckets.filter((b) => b.preds.includes(v.index) || b.gates.some((g) => plan.gates[g].preds.includes(v.index)));
  // (what's logged today stays: only hours still to do move)
  const logged = (b: CompiledBucket) => plan.floor.get(fixedKey(b.index, day)) ?? 0;
  const day0 = day + skip;
  const least = [...open].reverse();
  for (const b of open) {
    if (!free(b) || !b.days.includes(day) || fixedOn(b, day) || rest(b, day + 1) <= 1e-6) continue;
    if (!b.preds.every((p) => rest(plan.buckets[p], day + 1) <= 1e-6) || !opened(plan, b, alloc, day0)) continue;
    for (const v of least) {
      if (rank(v) >= rank(b) - 1e-9) break;
      const has = alloc[v.index][day0] - logged(v);
      if (!free(v) || fixedOn(v, day) || has <= 1e-6 || logged(v) > 0) continue;
      const waiting = succs(v);
      for (let from = day + 1; from <= last && alloc[v.index][day0] > 1e-6; from++) {
        const there = alloc[b.index][from + skip];
        if (there <= 1e-6 || fixedOn(b, from) || !v.days.includes(from) || fixedOn(v, from)) continue;
        if (waiting.some((s) => rest(s, day, from) > 1e-6)) break;
        const most = Math.min(alloc[v.index][day0], there, (logged(b) > 0 ? b.maxPerDay : upper(b, day)) - alloc[b.index][day0], upper(v, from) - alloc[v.index][from + skip]);
        const h = Math.floor(most * 4 + 1e-6) / 4;
        // no session gets too short: each side moves whole, or leaves enough
        const ok = (x: CompiledBucket, hours: number) => hours <= 1e-6 || hours >= x.minSession - 1e-6;
        if (h < 0.25 - 1e-6 || !ok(b, alloc[b.index][day0] + h) || !ok(b, there - h) || !ok(v, alloc[v.index][day0] - h) || !ok(v, alloc[v.index][from + skip] + h)) continue;
        alloc[b.index][day0] += h;
        alloc[b.index][from + skip] -= h;
        alloc[v.index][day0] -= h;
        alloc[v.index][from + skip] += h;
      }
    }
  }
}
