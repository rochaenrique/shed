import type { ISODate } from "./dates";
import { busyIntervals, merge, subtract, toClock, toMinutes, withCommutes, type Interval } from "./events";
import { viewLog, type LogEntry } from "./log";
import { projectOf } from "./projects";
import { generatedWork } from "./generate";
import { summedOccurrence, type Schedule } from "./schedule";
import type { Lock, PlanInput, Slot } from "./schema";
import { taskHours } from "./set-time";
import { flattenDeps } from "./work";

/**
 * Time ranges ("slots" in the code): a range of one day that says "this is the time I have; these tasks may go
 * here". One switch per task (22 Dec 2026):
 *
 * - `tasks`: switched on. They share the range's free time as timed pins tagged with the range's id: a task alone
 *   has the whole range (up to what it has left), several share it by how much each has left and how soon it is due
 *   (`shareRange`). `minutes` and `start` are what you set yourself; they stay, and the others share the rest.
 * - `skip`: switched off. It leaves and isn't put back in the range.
 * - What the tasks don't use (or all of it, with none on: kind "free") shed fills with other work.
 * - kind "clear": no work here at all. `tasks` and `skip` are kept for when it's switched back, and do nothing.
 *
 * What is fixed in the range (a set time, a fixed block) stays, and the tasks share the time around it. "focus" and
 * "split" are both "tasks are on" (one, several): older plans have them, and they read the same.
 */

export type SlotKind = Slot["kind"];

/** What is fixed in a range, by task: a task at a set time, or a block you fixed. */
export function fixedIn(input: Pick<PlanInput, "work" | "locks">, date: ISODate, start: number, end: number): Map<string, "set time" | "fixed"> {
  const out = new Map<string, "set time" | "fixed">();
  for (const x of fixedSpans(input, date)) if (x.span[0] < end && x.span[1] > start && out.get(x.workId) !== "set time") out.set(x.workId, x.how);
  return out;
}
export function fixedSpans(input: Pick<PlanInput, "work" | "locks">, date: ISODate): { workId: string; how: "set time" | "fixed"; span: Interval }[] {
  const at = (start: string, hours: number): Interval => [toMinutes(start), Math.min(24 * 60, toMinutes(start) + Math.round(hours * 60))];
  const setTime = new Set(input.work.filter((w) => w.setTime?.date && w.setTime.start).map((w) => w.id));
  return [
    ...input.work.flatMap((w) => (w.setTime?.date === date && w.setTime.start && !w.repeat ? [{ workId: w.id, how: "set time" as const, span: at(w.setTime.start, taskHours(w)) }] : [])),
    ...input.locks.flatMap((l) => (l.date === date && l.start && !l.slot && l.hours > 0 && !setTime.has(l.workId) ? [{ workId: l.workId, how: "fixed" as const, span: at(l.start, l.hours) }] : [])),
  ];
}

/** The range's free time: minus events, commutes, what is fixed there and other ranges with no work. */
export function slotFree(input: PlanInput, date: ISODate, start: number, end: number, exceptSlot?: string): Interval[] {
  const cleared = (input.slots ?? []).filter((s) => s.date === date && s.kind === "clear" && s.id !== exceptSlot).map((s) => [toMinutes(s.start), toMinutes(s.end)] as Interval);
  return subtract([[start, end]], merge([...busyIntervals(withCommutes(input, date)), ...cleared, ...fixedSpans(input, date).map((x) => x.span)]));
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

/** Hours the plan gives a task on a day. */
export function dayHours(sched: Schedule | null, workId: string, date: ISODate): number {
  if (!sched) return 0;
  const bi = sched.buckets.findIndex((b) => b.id === workId);
  const di = sched.days.findIndex((d) => d.date === date);
  return bi < 0 || di < 0 ? 0 : sched.alloc[bi][di];
}

/** A task switched on, with what decides its share. */
export interface Sharer {
  workId: string;
  /** set by you: the time it gets, and where it starts */
  minutes?: number;
  start?: number;
  /** minutes it can still use (Infinity: no limit, elastic work) */
  left: number;
  /** its shortest session */
  min: number;
  /** how much it needs a day until its deadline: who gets more */
  weight: number;
}

const STEP = 15;

/**
 * The minutes each task gets of `total`. What you set stays. The others each get their shortest session (15 minutes
 * when that's too much for all of them), then the rest a quarter hour at a time to the one furthest behind its
 * share (`weight`), never more than it has left. What none can use is left for shed to fill.
 */
export function shareRange(total: number, tasks: Sharer[]): number[] {
  const out = tasks.map((t) => (t.minutes === undefined ? 0 : t.minutes));
  const open = tasks.map((_, i) => i).filter((i) => tasks[i].minutes === undefined);
  let rest = total - out.reduce((s, m) => s + m, 0);
  if (!open.length || rest <= 0) return out;
  const cap = (i: number) => Math.max(STEP, Math.ceil(tasks[i].left / STEP - 1e-9) * STEP);
  const least = (i: number) => Math.min(cap(i), Math.max(STEP, Math.ceil(tasks[i].min / STEP) * STEP));
  const whole = open.reduce((s, i) => s + least(i), 0) <= rest;
  for (const i of open) {
    const m = Math.min(rest, whole ? least(i) : STEP);
    out[i] = m;
    rest -= m;
  }
  while (rest >= STEP) {
    const next = open.filter((i) => out[i] + STEP <= cap(i)).sort((a, b) => out[a] / tasks[a].weight - out[b] / tasks[b].weight)[0];
    if (next === undefined) break;
    out[next] += STEP;
    rest -= STEP;
  }
  // a free time that isn't whole quarters (an event ending at 10:20): its odd minutes go with the last that can use them
  const odd = open.filter((i) => out[i] < tasks[i].left).pop();
  if (rest > 0 && rest < STEP && odd !== undefined) out[odd] += rest;
  return out;
}

export interface Piece {
  workId: string;
  start: number;
  minutes: number;
}

/** Puts each task's minutes in the free time: those with a start of yours there, then the others in order around them. */
export function placeRange(free: Interval[], tasks: { workId: string; minutes: number; start?: number }[]): Piece[] {
  const out: Piece[] = [];
  let open = free;
  const pour = (workId: string, minutes: number, from: number): number => {
    let left = minutes;
    for (const [a0, b] of open) {
      const a = Math.max(a0, from);
      if (left <= 1e-6 || b - a <= 1e-6) continue;
      const take = Math.min(b - a, left);
      out.push({ workId, start: a, minutes: take });
      left -= take;
    }
    open = subtract(open, out.map((p) => [p.start, p.start + p.minutes] as Interval));
    return left;
  };
  // one that starts too late to hold its time starts earlier: what you set is how long
  const lastStart = (minutes: number) => {
    let left = minutes;
    for (const [a, b] of [...open].reverse()) {
      if (b - a >= left - 1e-6) return b - left;
      left -= b - a;
    }
    return open[0]?.[0] ?? 0;
  };
  for (const t of tasks.filter((t) => t.start !== undefined).sort((a, b) => a.start! - b.start!)) {
    const left = pour(t.workId, t.minutes, Math.min(t.start!, lastStart(t.minutes)));
    if (left > 1e-6) pour(t.workId, left, 0);
  }
  for (const t of tasks) if (t.start === undefined) pour(t.workId, t.minutes, 0);
  return out.sort((a, b) => a.start - b.start);
}

/** What decides a task's share of a range: what it has left, how soon it's due, its shortest session. */
export function sharerOf(d: PlanInput, sched: Schedule | null, log: LogEntry[], slot: Pick<Slot, "id" | "date" | "start" | "end">, t: { workId: string; minutes?: number; start?: string }): Sharer {
  const b = sched?.buckets.find((x) => x.id === t.workId);
  const here = slotContents(sched, slot.date, toMinutes(slot.start), slotEnd(slot)).find((x) => x.workId === t.workId)?.minutes ?? 0;
  const set = { ...(t.minutes !== undefined && { minutes: t.minutes }), ...(t.start !== undefined && { start: toMinutes(t.start) }) };
  const min = 60 * (d.work.find((w) => w.id === t.workId)?.minSession ?? d.modifiers.minSession);
  if (!b) {
    // not planned one by one yet (a far occurrence), or gone: its own length
    const w = [...d.work, ...generatedWork(d)].find((x) => x.id === t.workId);
    const left = Math.round((w ? taskHours(w) : 0) * 60);
    return { workId: t.workId, ...set, left, min, weight: Math.max(1, left) };
  }
  if (b.mode !== "fixed") return { workId: t.workId, ...set, left: Infinity, min, weight: Math.max(STEP, here) };
  const logged = viewLog(log).actuals.reduce((s, a) => s + (a.workId === t.workId ? a.hours : 0), 0);
  const elsewhere = d.locks.reduce((s, l) => s + (l.workId === t.workId && l.start && l.slot !== slot.id && l.date >= slot.date ? l.hours : 0), 0);
  const left = Math.max(0, Math.round((b.demand - logged - elsewhere) * 60));
  const days = Math.max(1, (Date.parse(b.deadline) - Date.parse(slot.date)) / 864e5 + 1);
  return { workId: t.workId, ...set, left, min, weight: Math.max(1, left) / days };
}

/** The tasks' pieces in a range, as `applySlot` pins them. */
export function rangePieces(d: PlanInput, slot: Slot, sched: Schedule | null, log: LogEntry[] = []): Piece[] {
  if (slot.kind === "clear") return [];
  const [a, b] = [toMinutes(slot.start), slotEnd(slot)];
  const free = slotFree(d, slot.date, a, b, slot.id);
  // a task at a set time happens then, whatever a range says
  const atSetTime = new Set(d.work.filter((w) => w.setTime).map((w) => w.id));
  const on = (slot.tasks ?? []).filter((t) => !atSetTime.has(t.workId)).map((t) => sharerOf(d, sched, log, slot, t));
  const minutes = shareRange(minutesOf(free), on);
  return placeRange(free, on.map((t, i) => ({ workId: t.workId, minutes: minutes[i], ...(t.start !== undefined && { start: t.start }) })));
}

/**
 * Write a range into the plan: it replaces the one with its id and that one's pins, and its tasks are pinned in it.
 * `sched` gives each task's hours that day, so they keep the ones outside the range.
 */
export function applySlot(d: PlanInput, slot: Slot, sched: Schedule | null, log: LogEntry[] = []): void {
  // the hours held outside the range by the version before: still right, whatever plan is on screen by now
  const heldBefore = new Map(d.locks.filter((l) => l.slot === slot.id && !l.start).map((l) => [l.workId, l.hours]));
  const wasOn = new Set(d.locks.filter((l) => l.slot === slot.id && l.start).map((l) => l.workId));
  removeSlot(d, slot.id);
  d.slots = [...(d.slots ?? []), slot];
  const [a, b] = [toMinutes(slot.start), slotEnd(slot)];
  const inside = new Map<string, number>();
  for (const p of rangePieces(d, slot, sched, log)) {
    if (p.minutes < 1) continue;
    d.locks.push({ workId: p.workId, date: slot.date, hours: p.minutes / 60, start: toClock(p.start), slot: slot.id });
    inside.set(p.workId, (inside.get(p.workId) ?? 0) + p.minutes);
  }
  // its other hours that day stay (an untimed pin), so they don't all move away; never more than it has left
  for (const [workId, minutes] of inside) {
    const had = dayHours(sched, workId, slot.date);
    const wasInside = (slotContents(sched, slot.date, a, b).find((x) => x.workId === workId)?.minutes ?? 0) / 60;
    const otherPins = d.locks.filter((l) => l.workId === workId && l.date === slot.date && l.slot !== slot.id).reduce((s, l) => s + l.hours, 0);
    const left = sharerOf(d, sched, log, slot, { workId }).left / 60;
    const held = wasOn.has(workId) ? (heldBefore.get(workId) ?? 0) : had - wasInside - otherPins;
    const rest = Math.round(Math.min(held, left - minutes / 60) * 4) / 4;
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

/**
 * Switched off: the task leaves the range and isn't put back. It keeps its hours that day outside the range, and the
 * rest goes to other days; one that has no later day can still use the rest of this one.
 */
export function skipOf(sched: Schedule | null, date: ISODate, start: number, end: number, workId: string): NonNullable<Slot["skip"]>[number] {
  const hours = dayHours(sched, workId, date);
  const last = (sched?.buckets.find((b) => b.id === workId)?.to ?? "9999") <= date;
  const inside = (slotContents(sched, date, start, end).find((x) => x.workId === workId)?.minutes ?? 0) / 60;
  return { workId, max: last ? hours : Math.max(0, Math.round((hours - inside) * 4) / 4) };
}

/** What the panel's switches change. */
export type RangeEdit =
  | { do: "on" | "off" | "only"; workId: string }
  /** the time it gets, as you set it (undefined: shed decides again) */
  | { do: "minutes"; workId: string; minutes?: number }
  /** what you set for it (its time, its start) goes: shed decides both again */
  | { do: "auto"; workId: string }
  | { do: "none"; on: boolean }
  | { do: "range"; start: number; end: number };

/**
 * The range as the panel shows it: with nothing changed yet, what is planned there is on (in its order) and shed
 * has decided nothing by itself. `filled`: what shed put in, which is not switched on.
 */
export function rangeState(d: PlanInput, sched: Schedule | null, r: { id?: string; date: ISODate; start: number; end: number }) {
  const slot = d.slots?.find((s) => s.id === r.id && s.date === r.date);
  const fixed = fixedIn(d, r.date, r.start, r.end);
  // a far day's task planned by week (lazy.ts): the occurrence whose days hold this one
  const own = (id: string) => {
    const b = sched?.buckets.find((x) => x.id === id);
    return b?.summed ? summedOccurrence(b, r.date) : id;
  };
  const here = slotContents(sched, r.date, r.start, r.end).map((x) => ({ ...x, workId: own(x.workId) })).filter((x) => !fixed.has(x.workId));
  const on = slot ? (slot.tasks ?? []) : here.map((x) => ({ workId: x.workId }) as NonNullable<Slot["tasks"]>[number]);
  const off = new Set((slot?.skip ?? []).map((k) => k.workId));
  const onIds = new Set(on.map((t) => t.workId));
  return { slot, on, off, fixed, none: slot?.kind === "clear", filled: slot && slot.kind !== "clear" ? here.filter((x) => !onIds.has(x.workId)) : [] };
}

/** One press in the panel, applied: the range's new version, its pins with it. */
export function editRange(d: PlanInput, sched: Schedule | null, log: LogEntry[], r: { id: string; date: ISODate; start: number; end: number }, e: RangeEdit): void {
  const st = rangeState(d, sched, r);
  let { start, end } = r;
  let on = [...st.on];
  let skip = [...(st.slot?.skip ?? [])];
  let none = st.none;
  const leave = (workId: string) => {
    on = on.filter((t) => t.workId !== workId);
    if (!skip.some((k) => k.workId === workId)) skip.push(skipOf(sched, r.date, start, end, workId));
  };
  if (e.do !== "range") takeOver(d, sched, log, r);
  if (e.do === "on" || e.do === "only") {
    // from "no work here", a task switched on is the only one: what was on before comes back with that switch instead
    if (none) on = [];
    none = false;
    if (e.do === "only") for (const t of st.on) if (t.workId !== e.workId) leave(t.workId);
    skip = skip.filter((k) => k.workId !== e.workId);
    // alone: the whole range, whatever it was set to before
    on = e.do === "only" ? [{ workId: e.workId }] : on.some((t) => t.workId === e.workId) ? on : [...on, { workId: e.workId }];
  } else if (e.do === "off") {
    // a block you fixed there: switching it off lets it go
    if (st.fixed.get(e.workId) === "fixed") d.locks = d.locks.filter((l) => !(l.workId === e.workId && l.date === r.date && !l.slot && l.start && toMinutes(l.start) < end && toMinutes(l.start) + l.hours * 60 > start));
    leave(e.workId);
  } else if (e.do === "minutes") on = on.map((t) => (t.workId === e.workId ? { workId: t.workId, ...(t.start && { start: t.start }), ...(e.minutes && { minutes: e.minutes }) } : t));
  else if (e.do === "auto") on = on.map((t) => (t.workId === e.workId ? { workId: t.workId } : t));
  else if (e.do === "none") none = e.on;
  else if (e.do === "range") [start, end] = [e.start, e.end];
  // "no work here" switched back with nothing chosen before: as if there were no range
  if (e.do === "none" && !e.on && !skip.length && (!on.length || !st.slot?.tasks)) return removeSlot(d, r.id);
  const kept = st.slot || e.do !== "none" ? { ...(on.length && { tasks: on }), ...(skip.length && { skip }) } : {};
  applySlot(d, { id: r.id, date: r.date, start: toClock(start), end: clockEnd(end), kind: none ? "clear" : on.length > 1 ? "split" : on.length ? "focus" : "free", ...kept }, sched, log);
}

/** Another range over the same time gives that time up: one range decides at a time. One with no work stays as it is. */
function takeOver(d: PlanInput, sched: Schedule | null, log: LogEntry[], r: { id: string; date: ISODate; start: number; end: number }): void {
  for (const s of [...(d.slots ?? [])]) {
    if (s.id === r.id || s.date !== r.date || s.kind === "clear" || toMinutes(s.start) >= r.end || slotEnd(s) <= r.start) continue;
    const left = subtract([[toMinutes(s.start), slotEnd(s)]], [[r.start, r.end]]).filter(([a, b]) => b - a >= STEP);
    if (!left.length) removeSlot(d, s.id);
    left.forEach(([a, b], i) => applySlot(d, { ...s, id: i ? `${s.id}-${i + 1}` : s.id, start: toClock(a), end: clockEnd(b) }, sched, log));
  }
}

/** Where a range ends, in minutes (23:59 is the end of the day). */
export const slotEnd = (s: Pick<Slot, "end">) => (s.end === "23:59" ? 24 * 60 : toMinutes(s.end));

/** An end of day is written 23:59 (a clock time stops there). */
const clockEnd = (m: number) => (m >= 24 * 60 ? "23:59" : toClock(m));

/** The range that made a task's pin starting inside [start, end) that day. */
export const rangePinAt = (d: Pick<PlanInput, "locks">, workId: string, date: ISODate, start: number, end: number): Lock | undefined =>
  d.locks.find((l) => l.workId === workId && l.date === date && !!l.slot && !!l.start && toMinutes(l.start) >= start && toMinutes(l.start) < end);

/**
 * A block a range made, moved or resized by hand: the range keeps it, with the start or the length you gave, and the
 * others share the rest around it. The range grows when they no longer fit. False when it was moved out of the range:
 * the range lets the task go, and the block is an ordinary one again.
 */
export function moveInRange(d: PlanInput, sched: Schedule | null, log: LogEntry[], slotId: string, b: { workId: string; date: ISODate; start: number; minutes: number; from: { start: number; end: number } }): boolean {
  const slot = d.slots?.find((s) => s.id === slotId);
  if (!slot) return false;
  const [a, z] = [toMinutes(slot.start), slotEnd(slot)];
  const others = (slot.tasks ?? []).filter((t) => t.workId !== b.workId);
  if (b.date !== slot.date || b.start < a || b.start >= z) {
    if (others.length || slot.skip?.length) applySlot(d, { ...slot, kind: others.length > 1 ? "split" : others.length ? "focus" : "free", tasks: others }, sched, log);
    else removeSlot(d, slot.id);
    return false;
  }
  const mine = d.locks.filter((l) => l.slot === slotId && l.workId === b.workId && l.start).sort((x, y) => x.start!.localeCompare(y.start!));
  const total = Math.round(mine.reduce((s, l) => s + l.hours * 60, 0));
  const by = b.minutes - (b.from.end - b.from.start);
  // in pieces around an event: the first one's start moves by as much
  const start = toMinutes(mine[0].start!) + b.start - b.from.start;
  const moved = b.start !== b.from.start;
  const tasks = (slot.tasks ?? []).map((t) => (t.workId !== b.workId ? t : { ...t, ...(moved && { start: toClock(Math.max(a, start)) }), ...(by !== 0 && { minutes: Math.max(STEP, total + by) }) }));
  const me = tasks.find((t) => t.workId === b.workId)!;
  // room for what is set, and a quarter hour for each of the others
  const need = tasks.reduce((s, t) => s + (t.minutes ?? (t.workId === b.workId ? total : STEP)), 0);
  let end = z;
  const fits = (to: number) => {
    const free = slotFree(d, slot.date, a, to, slot.id);
    const from = me.start ? toMinutes(me.start) : null;
    return minutesOf(free) >= need && (from === null || minutesOf(subtract(free, [[0, from]])) >= (me.minutes ?? total));
  };
  while (!fits(end) && end < 24 * 60) end = Math.min(24 * 60, end + STEP);
  applySlot(d, { ...slot, end: end === z ? slot.end : clockEnd(end), tasks }, sched, log);
  return true;
}

/** The date's ranges and pins as they are, for "Restore". */
export interface RangeSnapshot {
  slots: Slot[];
  locks: Lock[];
}
export const rangeSnapshot = (d: PlanInput, date: ISODate): RangeSnapshot => ({ slots: (d.slots ?? []).filter((s) => s.date === date), locks: d.locks.filter((l) => l.date === date) });

/**
 * Puts a range back to a snapshot: only what the range changed, so an edit made elsewhere stays. That is the range,
 * the ranges it took time from, and the blocks of yours it let go (`dropped`: their tasks).
 */
export function restoreRange(d: PlanInput, id: string, snap: RangeSnapshot, dropped: string[] = []): void {
  const now = d.slots?.find((s) => s.id === id);
  const took = (s: Slot) => !!now && s.date === now.date && s.kind !== "clear" && toMinutes(s.start) < slotEnd(now) && slotEnd(s) > toMinutes(now.start);
  const back = snap.slots.filter((s) => s.id === id || took(s));
  const ids = new Set([id, ...back.map((s) => s.id)]);
  // and the second half of one it had cut in two
  for (const s of d.slots ?? []) if (back.some((x) => s.id.startsWith(`${x.id}-`)) && !snap.slots.some((x) => x.id === s.id)) ids.add(s.id);
  for (const x of ids) removeSlot(d, x);
  if (back.length) d.slots = [...(d.slots ?? []), ...back];
  const has = (l: Lock) => d.locks.some((x) => x.workId === l.workId && x.date === l.date && x.start === l.start && x.slot === l.slot);
  for (const l of snap.locks) if ((l.slot ? ids.has(l.slot) : dropped.includes(l.workId)) && !has(l)) d.locks.push(l);
}

/** The same plan, whatever order its pins and ranges are listed in (restoring one puts it at the end). */
export function samePlan(a: PlanInput, b: PlanInput): boolean {
  const text = (p: PlanInput) => {
    const list = (xs: object[]) => xs.map((x) => JSON.stringify(Object.entries(x).sort(([k], [l]) => k.localeCompare(l)))).sort();
    const { locks, slots, replanFrom, ...rest } = p;
    return JSON.stringify([replanFrom ?? null, list(locks), list(slots ?? []), Object.entries(rest).filter(([, v]) => v !== undefined).sort(([k], [l]) => k.localeCompare(l))]);
  };
  return a === b || text(a) === text(b);
}

export interface SlotChange {
  workId: string;
  /** minutes of it inside the range now, and after the change */
  before: number;
  after: number;
}

/** What a change does to the range: each task in it before or after, stayers first, then leaving, then entering. */
export function slotDiff(before: { workId: string; minutes: number }[], after: { workId: string; minutes: number }[]): SlotChange[] {
  const by = new Map<string, SlotChange>();
  const at = (workId: string) => by.get(workId) ?? by.set(workId, { workId, before: 0, after: 0 }).get(workId)!;
  for (const x of before) at(x.workId).before += x.minutes;
  for (const x of after) at(x.workId).after += x.minutes;
  const rank = (c: SlotChange) => (c.before && c.after ? 0 : c.before ? 1 : 2);
  return [...by.values()].sort((a, b) => rank(a) - rank(b));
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
  const atSetTime = new Set(input.work.filter((w) => w.setTime).map((w) => w.id));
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
    .filter(({ b }) => (b.mode === "fixed" || hereIds.has(b.id)) && !b.summed && !atSetTime.has(b.id) && !v.done.has(b.id) && (status.get(b.id) ?? "next") === "next" && b.from <= date)
    .map(({ b, bi }) => {
      const left = b.mode === "fixed" ? Math.max(0, b.demand - (logged.get(b.id) ?? 0)) : Infinity;
      // what's there now can be picked too (the user's ask, 14 Dec 2026): a range says what you do in it, and
      // picking what was there is fine; it isn't "the same project" as itself
      const isHere = hereIds.has(b.id);
      const same = !isHere && projects.has(projectOf(input.work, b.id)?.id);
      const fits = left > 0 && left <= free + 1e-9;
      const behind = b.mode === "fixed" && b.shortfall >= 0.25;
      const why = isHere ? `here now` : same ? `same project as ${here.find((x) => projectOf(input.work, x.workId)?.id === projectOf(input.work, b.id)?.id)?.label ?? "what's there"}` : fits ? `finish it here (${fmt(left)} left)` : behind ? `${fmt(b.shortfall)} short` : `due ${b.deadline.slice(5)}`;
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
