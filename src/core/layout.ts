/**
 * L2 — intra-day layout (DESIGN §4.2). Turns one day's hours per bucket into
 * sessions at clock times, inside that day's free windows (the week grid or
 * the default day, minus events; see events.ts).
 *
 * - A day's time for an item stays in one piece unless its mixing is high or its
 *   sitting max is shorter (TODO 14); it is never split below its sitting min.
 * - Timed pins go first, at their time (TODO 23).
 * - Items with a time-of-day preference (`when`) are placed in that range
 *   when it has room.
 * - Prerequisites come first in the day.
 */
export const QUANTUM = 0.25; // 15 minutes

export type Interval = [start: number, end: number];

export interface Session {
  bucketIndex: number;
  /** clock time, hours since midnight (9.5 = 09:30) */
  start: number;
  duration: number;
  /** placed at a pinned time */
  pinned?: boolean;
  /** a checked-in block: it happened */
  done?: boolean;
  /**
   * no room left in the day's free time: placed after everything else. A time
   * you set is never this (compile adds it to the day's free time).
   */
  outside?: boolean;
}

export interface LayoutCell {
  bucketIndex: number;
  hours: number;
  minSession: number;
  /** 0 = blocks, 1 = interleaved */
  mixing: number;
  /** earlier deadlines go first */
  deadlineRank: number;
  /** buckets that must be finished first: their sessions this day come before this one */
  preds?: number[];
  /** sitting length in hours: never split below min, only split above max */
  sitting?: { min: number; max: number };
  /** preferred time of day, minutes since midnight */
  when?: Interval | null;
  /** not before this minute today (a task made after a class: after it ends) */
  notBefore?: number;
  /**
   * hours at a time of day (minutes since midnight): timed pins and checked-in
   * blocks; `soft` ones (where the accepted plan had them) are kept only if
   * that time is still free.
   */
  pins?: { start: number; hours: number; soft?: boolean; done?: boolean }[];
  /** never in these ranges (a freed slot it was skipped in) */
  avoid?: Interval[];
}

/**
 * Round a day's cells to 15-minute quanta without exceeding `cap`.
 * Largest-remainder rounding keeps the day total as close as possible.
 */
export function quantizeDay(hours: number[], cap: number): number[] {
  const q = hours.map((h) => Math.floor(h / QUANTUM + 1e-9) * QUANTUM);
  const capQ = Math.floor(Math.max(cap, 0) / QUANTUM + 1e-9) * QUANTUM;
  const target = Math.min(capQ, Math.round(hours.reduce((s, h) => s + h, 0) / QUANTUM) * QUANTUM);
  let total = q.reduce((s, h) => s + h, 0);
  const order = hours.map((h, i) => ({ i, rem: h - q[i] })).filter((o) => o.rem > 1e-9).sort((a, b) => b.rem - a.rem);
  for (const { i } of order) {
    if (total + QUANTUM > target + 1e-9) break;
    q[i] += QUANTUM;
    total += QUANTUM;
  }
  return q;
}

/** Default day when no windows are given: from 09:00, as long as needed. */
const DEFAULT_START = 9 * 60;

/**
 * Pieces of one item's day: whole unless its own mixing is high (interleaved)
 * or the sitting max is shorter. (It used to follow the day's average mixing,
 * so a "big blocks" task was cut up on a day of interleaved ones.)
 */
export function pieces(c: LayoutCell, hours: number): number[] {
  if (hours <= 1e-9) return [];
  const minPart = Math.min(hours, Math.max(c.minSession, c.sitting?.min ?? 0, QUANTUM));
  const size = c.sitting ? Math.max(c.sitting.max, minPart) : c.mixing > 0.66 ? Math.max(minPart, 1) : hours;
  const out: number[] = [];
  let left = hours;
  while (left > 1e-9) {
    let p = Math.min(size, left);
    // don't leave a remainder shorter than a sitting: absorb it
    if (left - p > 1e-9 && left - p < minPart - 1e-9) p = left;
    p = Math.round(p / QUANTUM) * QUANTUM || left;
    out.push(p);
    left -= p;
  }
  return out;
}

/**
 * `soft`: the windows are a guess (no week grid: the day's hours laid out from
 * 09:00), so time-of-day preferences and pins may use any time not taken by
 * `busy` events, and nothing there counts as outside.
 */
export function layoutDay(cells: LayoutCell[], windows?: Interval[], opts: { soft?: boolean; busy?: Interval[] } = {}): Session[] {
  const active = cells.filter((c) => c.hours > 1e-9).sort((a, b) => a.deadlineRank - b.deadlineRank || a.bucketIndex - b.bucketIndex);
  if (active.length === 0) return [];
  const totalH = active.reduce((s, c) => s + c.hours, 0);
  let free: Interval[] = (windows && windows.length ? windows : [[DEFAULT_START, DEFAULT_START + Math.ceil(totalH * 60)]]).map((w) => [...w] as Interval);
  const busy = opts.busy ?? [];
  // without a grid, the whole day outside events is open to preferences
  let open: Interval[] = opts.soft ? busy.reduce<Interval[]>((acc, [a, b]) => cut(acc, a, b), [[0, 24 * 60]]) : [];
  const placed: (Session & { endMin: number; startMin: number })[] = [];
  const put = (bucketIndex: number, a: number, b: number, extra: Partial<Session> = {}) => {
    placed.push({ bucketIndex, start: a / 60, duration: (b - a) / 60, startMin: a, endMin: b, ...extra });
    free = cut(free, a, b);
    open = cut(open, a, b);
  };

  // 1. timed pins and checked-in blocks, at their time; then the accepted plan's blocks where they still fit
  const left = new Map(active.map((c) => [c.bucketIndex, c.hours]));
  // the accepted plan's blocks go prerequisites first, so a block kept there can be checked against them
  const softOrder: LayoutCell[] = [];
  for (let rest = [...active]; rest.length; ) {
    const ready = rest.filter((c) => !(c.preds ?? []).some((p) => rest.some((r) => r.bucketIndex === p)));
    const next = ready.length ? ready : rest; // a loop (none after flattenDeps): as they are
    softOrder.push(...next);
    rest = rest.filter((c) => !next.includes(c));
  }
  // the accepted plan's times for a chain that no longer holds (a block before what it waits for, or after
  // prerequisite time that isn't kept) are dropped on both ends: step 2 lays the chain out again, in order,
  // instead of keeping the prerequisite's late time and pushing what waits for it out of the day
  const softOf = (c: LayoutCell) => (c.pins ?? []).filter((p) => p.soft);
  const hardH = (c: LayoutCell) => (c.pins ?? []).filter((p) => !p.soft).reduce((s, p) => s + p.hours, 0);
  const relay = new Set<number>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const c of active) {
      const mine = relay.has(c.bucketIndex) ? [] : softOf(c);
      if (!mine.length) continue;
      const first = Math.min(...mine.map((p) => p.start));
      for (const pi of c.preds ?? []) {
        const p = active.find((x) => x.bucketIndex === pi);
        if (!p) continue;
        const kept = relay.has(pi) ? [] : softOf(p);
        const covered = hardH(p) + kept.reduce((s, x) => s + x.hours, 0) >= p.hours - 1e-9;
        const ends = Math.max(0, ...kept.map((x) => x.start + x.hours * 60), ...(p.pins ?? []).filter((x) => !x.soft).map((x) => x.start + x.hours * 60));
        if (!covered || ends > first + 1e-6) {
          relay.add(c.bucketIndex);
          if (kept.length) relay.add(pi);
          changed = true;
          break;
        }
      }
    }
  }
  // a kept block must come after all its prerequisites' time today; one that would come before them is laid out again (step 2 puts it after)
  const predsDoneBy = (c: LayoutCell, a: number) =>
    (c.preds ?? []).every((p) => (left.get(p) ?? 0) <= 1e-9 && placed.every((s) => s.bucketIndex !== p || s.endMin <= a + 1e-6));
  for (const soft of [false, true])
    for (const c of soft ? softOrder : active)
      for (const p of [...(c.pins ?? [])].filter((x) => !!x.soft === soft).sort((x, y) => x.start - y.start)) {
        const h = Math.min(p.hours, left.get(c.bucketIndex)!);
        if (h <= 1e-9) continue;
        const [a, b] = [p.start, p.start + h * 60];
        if (soft && !free.some(([s0, e0]) => a >= s0 - 1e-6 && b <= e0 + 1e-6)) continue;
        if (soft && c.avoid?.some(([s0, e0]) => a < e0 - 1e-6 && b > s0 + 1e-6)) continue;
        if (soft && (relay.has(c.bucketIndex) || !predsDoneBy(c, a))) continue;
        put(c.bucketIndex, a, b, soft ? {} : { pinned: !p.done, ...(p.done && { done: true }) });
        left.set(c.bucketIndex, left.get(c.bucketIndex)! - h);
      }

  // 2. the rest in pieces, round-robin by deadline, prerequisites first
  const queues = active.map((c) => ({ c, pieces: pieces(c, left.get(c.bucketIndex)!) }));
  const queueOf = new Map(queues.map((q) => [q.c.bucketIndex, q]));
  const blocked = (c: LayoutCell) => (c.preds ?? []).some((p) => (queueOf.get(p)?.pieces.length ?? 0) > 0);
  const seq: { c: LayoutCell; h: number }[] = [];
  for (let progressed = true; progressed; ) {
    progressed = false;
    for (const q of queues) {
      if (blocked(q.c)) continue;
      const p = q.pieces.shift();
      if (p === undefined) continue;
      seq.push({ c: q.c, h: p });
      progressed = true;
    }
  }

  // items with a time-of-day preference claim their range first, unless they wait on something today
  const hasPredToday = (c: LayoutCell) => (c.preds ?? []).some((p) => left.get(p) !== undefined && (left.get(p) ?? 0) > 1e-9);
  const order = [...seq.filter((x) => x.c.when && !hasPredToday(x.c)), ...seq.filter((x) => !(x.c.when && !hasPredToday(x.c)))];
  for (const { c, h } of order) {
    const minPart = Math.min(h, Math.max(c.minSession, c.sitting?.min ?? 0, QUANTUM)) * 60;
    // after every prerequisite's sessions today
    const after = Math.max(c.notBefore ?? 0, ...placed.filter((s) => (c.preds ?? []).includes(s.bucketIndex)).map((s) => s.endMin));
    const need = h * 60;
    // a freed slot keeps out what was skipped there
    const mine = (xs: Interval[]) => (c.avoid?.length ? c.avoid.reduce((acc, [a, b]) => cut(acc, a, b), xs) : xs);
    const spot = fit(mine(free), need, after, c.when ?? null) ?? (opts.soft && c.when ? fit(mine(open), need, after, c.when) : null) ?? fit(mine(free), need, after, null);
    if (spot !== null) {
      // a soft day keeps the same hours: time taken outside the windows comes off their end
      if (opts.soft && !free.some(([s0, e0]) => spot >= s0 - 1e-6 && spot + need <= e0 + 1e-6)) free = trimEnd(free, need);
      put(c.bucketIndex, spot, spot + need);
      continue;
    }
    // no room in one piece: split over the next windows, never below a sitting
    let rest = need;
    for (const [s, e] of mine(free)) {
      const a = Math.max(s, after);
      if (e - a < Math.min(minPart, rest) - 1e-6) continue;
      const take = Math.min(rest, e - a);
      if (rest - take > 1e-6 && rest - take < minPart - 1e-6) continue;
      put(c.bucketIndex, a, a + take);
      rest -= take;
      if (rest <= 1e-6) break;
    }
    if (rest > 1e-6) {
      // more planned than free time: after everything else
      const end = Math.max(after, ...placed.map((x) => x.endMin), ...(windows ?? []).map((w) => w[1]));
      placed.push({ bucketIndex: c.bucketIndex, start: end / 60, duration: rest / 60, startMin: end, endMin: end + rest, outside: true });
    }
  }

  // touching sessions of the same item become one
  placed.sort((a, b) => a.startMin - b.startMin);
  const out: Session[] = [];
  let lastEnd = -1;
  for (const s of placed) {
    const last = out[out.length - 1];
    if (last && last.bucketIndex === s.bucketIndex && Math.abs(lastEnd - s.startMin) < 1e-6 && !!last.pinned === !!s.pinned && !!last.outside === !!s.outside && !!last.done === !!s.done) last.duration += s.duration;
    else out.push({ bucketIndex: s.bucketIndex, start: s.start, duration: s.duration, ...(s.pinned && { pinned: true }), ...(s.done && { done: true }), ...(s.outside && { outside: true }) });
    lastEnd = s.endMin;
  }
  return out;
}

/** Earliest start ≥ `after` where `need` minutes fit in one free interval (within `range` if given). */
function fit(free: Interval[], need: number, after: number, range: Interval | null): number | null {
  for (const [s, e] of free) {
    const a = Math.max(s, after, range ? range[0] : -Infinity);
    const b = Math.min(e, range ? range[1] : Infinity);
    if (b - a >= need - 1e-6) return a;
  }
  return null;
}

/** Removes `minutes` from the end of the last windows. */
function trimEnd(free: Interval[], minutes: number): Interval[] {
  const out = free.map((x) => [...x] as Interval);
  let left = minutes;
  for (let i = out.length - 1; i >= 0 && left > 1e-6; i--) {
    const take = Math.min(left, out[i][1] - out[i][0]);
    out[i][1] -= take;
    left -= take;
  }
  return out.filter(([a, b]) => b - a > 1e-6);
}

function cut(free: Interval[], a: number, b: number): Interval[] {
  return free.flatMap(([s, e]): Interval[] => {
    if (b <= s || a >= e) return [[s, e]];
    const out: Interval[] = [];
    if (a > s) out.push([s, a]);
    if (b < e) out.push([b, e]);
    return out;
  });
}
