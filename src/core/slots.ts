import { addDays, type ISODate } from "./dates";
import { busyIntervals, merge, subtract, toClock, toMinutes, withCommutes, type Interval } from "./events";
import { viewLog, type LogEntry } from "./log";
import { projectOf } from "./projects";
import type { Schedule } from "./schedule";
import type { PlanInput, Slot } from "./schema";
import { flattenDeps } from "./work";

/**
 * Slots (TODO: change your schedule to what you'd rather do): a time range on
 * one day, chosen by you, that stays grouped. What it does:
 *
 * - focus / split: the range's free time (minus events and commutes) goes to
 *   one task or is divided between several, as timed pins tagged with the
 *   slot's id. A task keeps the hours it had that day outside the range.
 * - clear: no work in that range; the planner moves what was there.
 * - free: what was there is skipped there (capped that day, kept out of the
 *   range); the planner refills the time with other work.
 *
 * Removing a slot removes its pins. Applying one with the same id replaces it.
 */

export type SlotKind = Slot["kind"];

/** The range's free time: minus events, commutes and other slots' cleared time. */
export function slotFree(input: PlanInput, date: ISODate, start: number, end: number, exceptSlot?: string): Interval[] {
  const cleared = (input.slots ?? []).filter((s) => s.date === date && s.kind === "clear" && s.id !== exceptSlot).map((s) => [toMinutes(s.start), toMinutes(s.end)] as Interval);
  return subtract([[start, end]], merge([...busyIntervals(withCommutes(input, date)), ...cleared]));
}

export const minutesOf = (xs: Interval[]) => xs.reduce((s, [a, b]) => s + (b - a), 0);

export interface SlotItem {
  workId: string;
  label: string;
  color: string;
  /** minutes inside the range */
  minutes: number;
  /** first start inside the range */
  start: number;
}

/** What the plan has in the range now, by task, in order. */
export function slotContents(sched: Schedule | null, date: ISODate, start: number, end: number): SlotItem[] {
  const day = sched?.days.find((d) => d.date === date);
  if (!sched || !day) return [];
  const by = new Map<string, SlotItem>();
  for (const s of day.sessions) {
    const a = Math.max(start, s.start * 60);
    const b = Math.min(end, (s.start + s.duration) * 60);
    if (b - a < 1) continue;
    const bk = sched.buckets[s.bucketIndex];
    const it = by.get(bk.id) ?? { workId: bk.id, label: bk.label, color: bk.color, minutes: 0, start: a };
    it.minutes += b - a;
    it.start = Math.min(it.start, a);
    by.set(bk.id, it);
  }
  return [...by.values()].sort((x, y) => x.start - y.start);
}

/** Hours a task has that day in the plan. */
function dayHours(sched: Schedule | null, workId: string, date: ISODate): number {
  if (!sched) return 0;
  const bi = sched.buckets.findIndex((b) => b.id === workId);
  const di = sched.days.findIndex((d) => d.date === date);
  return bi < 0 || di < 0 ? 0 : sched.alloc[bi][di];
}

const q15 = (m: number) => Math.round(m / 15) * 15;

/**
 * Divide free intervals between tasks in order: each gets its `minutes`, or
 * an even share of what's left when unset; the last takes the remainder.
 */
export function divide(free: Interval[], tasks: { workId: string; minutes?: number }[]): { workId: string; start: number; minutes: number }[] {
  const total = minutesOf(free);
  const fixed = tasks.reduce((s, t) => s + (t.minutes ?? 0), 0);
  const open = tasks.filter((t) => t.minutes === undefined).length;
  const share = open ? Math.max(0, q15((total - fixed) / open)) : 0;
  // the last task without its own minutes takes what's left (rounding)
  const lastOpen = tasks.map((t) => t.minutes === undefined).lastIndexOf(true);
  const want = tasks.map((t, i) => (t.minutes !== undefined ? t.minutes : i === lastOpen ? Infinity : share));
  const out: { workId: string; start: number; minutes: number }[] = [];
  let k = 0;
  let left = want[0];
  for (const [a, b] of free) {
    let at = a;
    while (at < b - 1e-6 && k < tasks.length) {
      const take = Math.min(b - at, left);
      if (take > 1e-6) out.push({ workId: tasks[k].workId, start: at, minutes: take });
      at += take;
      left -= take;
      if (left <= 1e-6) {
        k++;
        left = want[k];
      }
    }
  }
  return out;
}

/**
 * Write a slot into the plan: replace any slot with its id and its pins, then
 * pin its tasks (focus / split). `sched` gives each task's hours that day, so
 * they keep the ones outside the range.
 */
export function applySlot(d: PlanInput, slot: Slot, sched: Schedule | null): void {
  removeSlot(d, slot.id);
  d.slots = [...(d.slots ?? []), slot];
  if (slot.kind !== "focus" && slot.kind !== "split") return;
  const [a, b] = [toMinutes(slot.start), toMinutes(slot.end)];
  const free = slotFree(d, slot.date, a, b, slot.id);
  const parts = divide(free, slot.tasks ?? []);
  const inside = new Map<string, number>();
  for (const p of parts) {
    if (p.minutes < 1) continue;
    d.locks.push({ workId: p.workId, date: slot.date, hours: p.minutes / 60, start: toClock(p.start), slot: slot.id });
    inside.set(p.workId, (inside.get(p.workId) ?? 0) + p.minutes);
  }
  // its other hours that day stay (an untimed pin), so they don't all move away
  const before = sched?.days.find((x) => x.date === slot.date);
  for (const workId of inside.keys()) {
    const had = dayHours(sched, workId, slot.date);
    const wasInside = before ? (slotContents(sched, slot.date, a, b).find((x) => x.workId === workId)?.minutes ?? 0) / 60 : 0;
    const otherPins = d.locks.filter((l) => l.workId === workId && l.date === slot.date && l.slot !== slot.id).reduce((s, l) => s + l.hours, 0);
    const rest = Math.round((had - wasInside - otherPins) * 4) / 4;
    if (rest > 0) d.locks.push({ workId, date: slot.date, hours: rest, slot: slot.id });
  }
}

/** Take a slot back: it and its pins go. */
export function removeSlot(d: PlanInput, id: string): void {
  d.locks = d.locks.filter((l) => l.slot !== id);
  if (d.slots) {
    d.slots = d.slots.filter((s) => s.id !== id);
    if (!d.slots.length) delete d.slots;
  }
}

/** "free": skip what's there now; each task keeps its hours that day outside the range. */
export function freeSlot(id: string, date: ISODate, start: number, end: number, sched: Schedule | null, only?: string[]): Slot {
  const items = slotContents(sched, date, start, end).filter((x) => !only || only.includes(x.workId));
  return {
    id,
    date,
    start: toClock(start),
    end: toClock(end),
    kind: "free",
    skip: items.map((x) => ({ workId: x.workId, max: Math.max(0, Math.round((dayHours(sched, x.workId, date) - x.minutes / 60) * 4) / 4) })),
  };
}

/**
 * Swap two ranges' contents: what's in A goes to B's free time and the
 * reverse, each as a split slot with the same minutes it had (as far as the
 * other range has room).
 */
export function swapSlots(d: PlanInput, sched: Schedule | null, a: { date: ISODate; start: number; end: number }, b: { date: ISODate; start: number; end: number }, newId: () => string): void {
  const ca = slotContents(sched, a.date, a.start, a.end);
  const cb = slotContents(sched, b.date, b.start, b.end);
  const into = (to: typeof a, items: SlotItem[]): Slot => ({ id: newId(), date: to.date, start: toClock(to.start), end: toClock(to.end), kind: "split", tasks: items.map((x) => ({ workId: x.workId, minutes: x.minutes })) });
  const sa = into(b, ca);
  const sb = into(a, cb);
  applySlot(d, sa, sched);
  applySlot(d, sb, sched);
}

// ───────────────────────── suggestions ─────────────────────────

export interface Suggestion {
  workId: string;
  label: string;
  color: string;
  /** hours still needed */
  left: number;
  deadline: ISODate;
  /** why it's suggested */
  why: string;
  /** an unfinished task it waits for (allowed, with a warning) */
  waits?: string;
  score: number;
}

/**
 * What to do in a slot instead, in two lists: tasks planned that day, and
 * every other open task. Ranked: same project as what's there, can be
 * finished in the slot, behind (short), then by deadline.
 */
export function slotSuggestions(input: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, start: number, end: number, max = 6): { day: Suggestion[]; open: Suggestion[] } {
  if (!sched) return { day: [], open: [] };
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const status = new Map(input.work.map((w) => [w.id, w.status]));
  const here = slotContents(sched, date, start, end);
  const hereIds = new Set(here.map((x) => x.workId));
  const projects = new Set(here.map((x) => projectOf(input.work, x.workId)?.id).filter(Boolean));
  const free = minutesOf(slotFree(input, date, start, end)) / 60;
  const di = sched.days.findIndex((x) => x.date === date);
  const demand = new Map(sched.buckets.map((b) => [b.id, b.demand]));
  const finished = (id: string) => v.done.has(id) || (demand.has(id) && (logged.get(id) ?? 0) >= demand.get(id)! - 1e-9);
  const waitsFor = new Map<string, string>();
  for (const e of flattenDeps(input.work).edges) if (!finished(e.pred) && !waitsFor.has(e.succ)) waitsFor.set(e.succ, sched.buckets.find((b) => b.id === e.pred)?.label ?? e.pred);
  const all = sched.buckets
    .map((b, bi) => ({ b, bi }))
    .filter(({ b }) => b.mode === "fixed" && !v.done.has(b.id) && (status.get(b.id) ?? "next") === "next" && b.from <= date && !hereIds.has(b.id))
    .map(({ b, bi }) => {
      const left = Math.max(0, b.demand - (logged.get(b.id) ?? 0));
      const same = projects.has(projectOf(input.work, b.id)?.id);
      const fits = left > 0 && left <= free + 1e-9;
      const behind = b.shortfall >= 0.25;
      const why = same ? `same project as ${here.find((x) => projectOf(input.work, x.workId)?.id === projectOf(input.work, b.id)?.id)?.label ?? "what's there"}` : fits ? `finish it here (${fmt(left)} left)` : behind ? `${fmt(b.shortfall)} short` : `due ${b.deadline.slice(5)}`;
      const score = (same ? 8 : 0) + (fits ? 4 : 0) + (behind ? 2 : 0) - (Date.parse(b.deadline) - Date.parse(date)) / 864e5 / 100;
      return { s: { workId: b.id, label: b.label, color: b.color, left, deadline: b.deadline, why, score, ...(waitsFor.has(b.id) && { waits: waitsFor.get(b.id) }) } as Suggestion, onDay: di >= 0 && sched.alloc[bi][di] > 0 };
    })
    .filter((x) => x.s.left >= 0.25 - 1e-9)
    .sort((x, y) => y.s.score - x.s.score);
  return { day: all.filter((x) => x.onDay).map((x) => x.s).slice(0, max), open: all.filter((x) => !x.onDay).map((x) => x.s).slice(0, max) };
}

const fmt = (h: number) => {
  const m = Math.round(h * 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`;
};

/**
 * Other times for a task that's in a slot: idle time in the plan (windows
 * minus sessions) on later days up to its deadline, or a block of another
 * task of at least that length to swap with. Up to `max`.
 */
export function otherTimes(input: PlanInput, sched: Schedule | null, workId: string, minutes: number, date: ISODate, after: number, max = 3): { date: ISODate; start: number; end: number; swapWith?: string }[] {
  if (!sched) return [];
  const b = sched.buckets.find((x) => x.id === workId);
  if (!b) return [];
  const out: { date: ISODate; start: number; end: number; swapWith?: string }[] = [];
  const swaps: typeof out = [];
  for (const day of sched.days) {
    if (day.date < date || day.date > b.deadline || out.length >= max) continue;
    if (day.date > addDays(date, 21)) break;
    const taken = day.sessions.map((s) => [s.start * 60, (s.start + s.duration) * 60] as Interval);
    const idle = subtract(day.windows, taken).filter(([s0, e0]) => (day.date > date || s0 >= after) && e0 - s0 >= minutes - 1e-6);
    if (idle.length) out.push({ date: day.date, start: idle[0][0], end: idle[0][0] + minutes });
    else if (swaps.length < max)
      for (const s of day.sessions) {
        const other = sched.buckets[s.bucketIndex];
        if (other.id === workId || s.pinned || s.done || (day.date === date && s.start * 60 < after)) continue;
        if (s.duration * 60 >= minutes - 1e-6) {
          swaps.push({ date: day.date, start: s.start * 60, end: s.start * 60 + minutes, swapWith: other.label });
          break;
        }
      }
  }
  return [...out, ...swaps].slice(0, max);
}
