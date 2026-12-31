import { addDays, dateRange, formatShort, inRange, toUTC, type ISODate } from "./dates";
import type { CalendarEvent, DayKind, PlanInput, Routine, RoutineOverlap, RoutineRange, Week } from "./schema";

/**
 * Routines per date range (TODO "Before more days", phase B). A routine is a typical week with its own
 * events, place and time zone; ranges say which dates follow which routine. The plan's own typical week
 * (`capacity`) is the "Default" routine: days no range covers follow it, so plans without routines are
 * unchanged.
 *
 * Which routine a date follows:
 * - a range inside another wins on its days by itself (a trip inside the semester);
 * - two ranges that only partly overlap (or have the same dates) need the user's choice for the shared
 *   days: the first, the second, or neither (an empty routine: no work window, none of their events).
 *   Without one those days follow Default and the plan shows an error (`routineErrors`): never picked silently.
 * - a routine without its own place, zone or week takes them from the range around it (place, zone) or
 *   from Default (week); its pauses add to those of the ranges around it (still on the trip).
 *
 * Dated changes (`capacity.exceptions`, event changes, holidays) still apply on top (compile.ts).
 */

export const DEFAULT_ROUTINE = "default";
export const DEFAULT_ROUTINE_NAME = "Default";
/** the routine of days where two overlapping ranges were both turned down ("neither") */
export const EMPTY_ROUTINE = "";

export type RoutineInput = Pick<PlanInput, "capacity" | "horizon"> & Partial<Pick<PlanInput, "routines" | "ranges" | "overlaps" | "defaultRoutineName">>;

/** The Default routine's name: "Default", or what the user renamed it to. */
export const defaultName = (input: Partial<Pick<PlanInput, "defaultRoutineName">>) => input.defaultRoutineName ?? DEFAULT_ROUTINE_NAME;

export interface DayRoutine {
  /** the routine's id; DEFAULT_ROUTINE with no range; EMPTY_ROUTINE when "neither" was chosen */
  id: string;
  name: string;
  week: Week;
  /** the range that gave it (none for Default) */
  range?: RoutineRange;
  place?: string;
  tz?: string;
  /** List days or Timeline days, when it or a range around it says (day-kind.ts) */
  kind?: DayKind;
  /** plan-wide events cancelled on this day: categories (lower case) or event ids */
  pauses: string[];
  /** two ranges overlap here with no choice yet: the day follows Default until the user picks */
  unresolved?: [RoutineRange, RoutineRange];
}

export const EMPTY_WEEK: Week = { weekday: [0, 0, 0, 0, 0, 0, 0] };

/** The Default routine's week: the plan's typical week. */
export const defaultWeek = (input: Pick<PlanInput, "capacity">): Week => ({
  weekday: input.capacity.weekday,
  ...(input.capacity.weekGrid && { weekGrid: input.capacity.weekGrid }),
  ...(input.capacity.workCap && { workCap: input.capacity.workCap }),
});

/** Every routine, Default first (its week is the plan's typical week). */
export function routineList(input: Pick<PlanInput, "capacity"> & Partial<Pick<PlanInput, "routines" | "defaultRoutineName">>): (Routine & { week: Week; isDefault?: boolean })[] {
  return [
    { id: DEFAULT_ROUTINE, name: defaultName(input), week: defaultWeek(input), isDefault: true },
    ...(input.routines ?? []).map((r) => ({ ...r, week: r.week ?? defaultWeek(input) })),
  ];
}

export const routineName = (input: Partial<Pick<PlanInput, "routines" | "defaultRoutineName">>, id: string) =>
  id === DEFAULT_ROUTINE ? defaultName(input) : id === EMPTY_ROUTINE ? "None" : ((input.routines ?? []).find((r) => r.id === id)?.name ?? id);

const contains = (a: RoutineRange, b: RoutineRange) => a.from <= b.from && b.to <= a.to;
const strictlyContains = (a: RoutineRange, b: RoutineRange) => contains(a, b) && (a.from !== b.from || a.to !== b.to);
const length = (r: RoutineRange) => toUTC(r.to) - toUTC(r.from);

/** The two ranges in order: the one that starts first (then ends first, then comes first in the list) is "first". */
export function orderPair(input: Partial<Pick<PlanInput, "ranges">>, x: RoutineRange, y: RoutineRange): [RoutineRange, RoutineRange] {
  const list = input.ranges ?? [];
  const k = (r: RoutineRange) => [r.from, r.to, String(list.indexOf(r)).padStart(6, "0")].join("|");
  return k(x) <= k(y) ? [x, y] : [y, x];
}

/** The stored choice for two ranges: the winner, null for neither, undefined when there is none. */
export function overlapChoice(input: Partial<Pick<PlanInput, "ranges" | "overlaps">>, x: RoutineRange, y: RoutineRange): RoutineRange | null | undefined {
  const [a, b] = orderPair(input, x, y);
  const o = (input.overlaps ?? []).find((c) => (c.a === a.id && c.b === b.id) || (c.a === b.id && c.b === a.id));
  if (!o) return undefined;
  if (o.pick === "neither") return null;
  // stored the other way round (the ranges' dates changed since): the choice follows the range it named
  const first = o.pick === "first" ? o.a : o.b;
  return first === a.id ? a : b;
}

interface Resolver {
  key: unknown[];
  days: Map<ISODate, DayRoutine>;
}
let memo: Resolver | null = null;

/** The routine `date` follows (Default when there are no ranges). Cached per plan. */
export function routineOn(input: RoutineInput, date: ISODate): DayRoutine {
  const key = [input.routines, input.ranges, input.overlaps, input.defaultRoutineName, input.capacity.weekday, input.capacity.weekGrid, input.capacity.workCap];
  if (!memo || memo.key.some((k, i) => k !== key[i])) memo = { key, days: new Map() };
  let d = memo.days.get(date);
  if (!d) {
    d = resolve(input, date);
    memo.days.set(date, d);
  }
  return d;
}

/** Plans without ranges: every day follows Default. */
export const hasRoutines = (input: Partial<Pick<PlanInput, "ranges">>) => !!input.ranges?.length;

function resolve(input: RoutineInput, date: ISODate): DayRoutine {
  const routines = new Map((input.routines ?? []).map((r) => [r.id, r]));
  const dflt: DayRoutine = { id: DEFAULT_ROUTINE, name: defaultName(input), week: defaultWeek(input), pauses: [] };
  const covering = (input.ranges ?? []).filter((r) => routines.has(r.routine) && inRange(date, r.from, r.to));
  if (!covering.length) return dflt;
  // the innermost: ranges with no other range strictly inside them on this day
  const inner = covering.filter((a) => !covering.some((b) => b !== a && strictlyContains(a, b)));
  let winner: RoutineRange | null = inner[0];
  if (inner.length > 1) {
    let neither = false;
    for (let i = 0; i < inner.length; i++)
      for (let j = i + 1; j < inner.length; j++) {
        const c = overlapChoice(input, inner[i], inner[j]);
        if (c === undefined) return { ...dflt, unresolved: orderPair(input, inner[i], inner[j]) };
        if (c === null) neither = true;
      }
    if (neither) winner = null;
    else {
      winner = inner.find((a) => inner.every((b) => b === a || overlapChoice(input, a, b) === a)) ?? null;
      // choices that go round in a circle (a over b, b over c, c over a): ask again
      if (!winner) return { ...dflt, unresolved: orderPair(input, inner[0], inner[1]) };
    }
  }
  // the ranges around it, innermost first: their place and zone if it has none, and their pauses
  const around = covering.filter((r) => (winner ? strictlyContains(r, winner) : !inner.includes(r))).sort((a, b) => length(a) - length(b));
  const chain = [...(winner ? [winner] : []), ...around];
  const pick = <K extends "place" | "tz" | "dayKind">(k: K) => chain.map((r) => routines.get(r.routine)![k]).find((v) => v !== undefined);
  const pauses = [...new Set(chain.flatMap((r) => pauseKeys(routines.get(r.routine)!.pauses)))];
  const place = pick("place");
  const tz = pick("tz");
  const kind = pick("dayKind");
  if (!winner) return { id: EMPTY_ROUTINE, name: "None", week: EMPTY_WEEK, pauses, ...(place && { place }), ...(tz && { tz }), ...(kind && { kind }) };
  const r = routines.get(winner.routine)!;
  return { id: r.id, name: r.name, week: r.week ?? dflt.week, range: winner, pauses, ...(place && { place }), ...(tz && { tz }), ...(kind && { kind }) };
}

/** Does the event happen on a day that follows `day` (its routine; not paused by it)? Before changes and holidays. */
export function routineAllows(e: Pick<CalendarEvent, "id" | "category" | "routine">, day: DayRoutine): boolean {
  if (e.routine !== undefined) return e.routine === day.id;
  return !paused(e, day);
}

/** What a routine pauses (`pauses`), as it is compared: in any case, stray spaces ignored. */
export const pauseKeys = (pauses: readonly string[] | undefined): string[] => (pauses ?? []).map((p) => p.trim().toLowerCase());

/** A plan-wide event this day's routine pauses (as a holiday cancels it). `pauses`: as `pauseKeys` gives them. */
export function paused(e: Pick<CalendarEvent, "id" | "category" | "routine">, day: Pick<DayRoutine, "pauses">): boolean {
  if (e.routine !== undefined || !day.pauses.length) return false;
  return day.pauses.includes(e.id.trim().toLowerCase()) || (!!e.category && day.pauses.includes(e.category.trim().toLowerCase()));
}

/** For "every N days": the day it counts from. */
export function everyAnchor(e: Pick<CalendarEvent, "anchor" | "from" | "routine">, day: DayRoutine | undefined, horizon: PlanInput["horizon"]): ISODate {
  return e.anchor ?? (e.routine !== undefined && day?.range ? day.range.from : undefined) ?? e.from ?? horizon.start;
}

/** Two ranges that partly overlap (or share their dates) inside the plan, where a choice decides the shared days. */
export interface RangeOverlap {
  first: RoutineRange;
  second: RoutineRange;
  /** the shared days inside the plan where the choice matters (no range inside both decides them) */
  from: ISODate;
  to: ISODate;
  pick: RoutineOverlap["pick"] | null;
}

export function rangeOverlaps(input: RoutineInput): RangeOverlap[] {
  const routines = new Set((input.routines ?? []).map((r) => r.id));
  const list = (input.ranges ?? []).filter((r) => routines.has(r.routine));
  const out: RangeOverlap[] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = orderPair(input, list[i], list[j]);
      if (b.from > a.to) continue;
      if (strictlyContains(a, b) || strictlyContains(b, a)) continue;
      const lo = b.from > input.horizon.start ? b.from : input.horizon.start;
      const hi = (a.to < b.to ? a.to : b.to) < input.horizon.end ? (a.to < b.to ? a.to : b.to) : input.horizon.end;
      if (hi < lo) continue;
      // days a range inside both decides by itself don't need the choice
      const open = dateRange(lo, hi).filter((d) => !list.some((r) => r !== a && r !== b && inRange(d, r.from, r.to) && strictlyContains(a, r) && strictlyContains(b, r)));
      if (!open.length) continue;
      const c = overlapChoice(input, a, b);
      out.push({ first: a, second: b, from: open[0], to: open[open.length - 1], pick: c === undefined ? null : c === null ? "neither" : c === a ? "first" : "second" });
    }
  return out;
}

const rangeText = (input: RoutineInput, r: RoutineRange) => `${routineName(input, r.routine)}${r.label ? ` (${r.label})` : ""}, ${formatShort(r.from)} – ${formatShort(r.to)}`;

/** Overlaps with no choice yet: errors for the plan's issues. Those days follow Default until resolved. */
export function routineErrors(input: RoutineInput): string[] {
  return rangeOverlaps(input)
    .filter((o) => o.pick === null)
    .map(
      (o) =>
        `${rangeText(input, o.first)} and ${rangeText(input, o.second)} overlap on ${o.from === o.to ? formatShort(o.from) : `${formatShort(o.from)} – ${formatShort(o.to)}`}: pick which one those days follow, or neither (on the Calendar, select the days). Until then they follow ${defaultName(input)}.`,
    );
}

/**
 * Trips that may want a packing task: a range whose days are somewhere else (a place or a zone of their
 * own) and that starts inside the plan, with no "Pack for …" task due by the day before it and not turned down.
 * A suggestion the user accepts or turns down; nothing is created here.
 */
export function packingSuggestions(input: RoutineInput & Pick<PlanInput, "work">): { range: RoutineRange; name: string; due: ISODate }[] {
  const routines = new Map((input.routines ?? []).map((r) => [r.id, r]));
  const out: { range: RoutineRange; name: string; due: ISODate }[] = [];
  for (const r of input.ranges ?? []) {
    const rt = routines.get(r.routine);
    if (!rt || r.noPacking || (!rt.place && !rt.tz)) continue;
    if (r.from <= input.horizon.start || r.from > input.horizon.end) continue;
    // a trip inside another trip starts where you already are
    const before = routineOn(input, addDays(r.from, -1));
    if (before.range && before.range.to >= r.from) continue;
    const where = r.label || rt.place || rt.name;
    const name = `Pack for ${where}`;
    const due = addDays(r.from, -1);
    if (input.work.some((w) => /^pack\b/i.test(w.name) && w.deadline !== undefined && w.deadline >= addDays(r.from, -7) && w.deadline <= r.from)) continue;
    out.push({ range: r, name, due });
  }
  return out;
}

/** The ranges that touch [from, to], for bands on the timeline and the calendar, in order. */
export function rangesIn(input: RoutineInput, from: ISODate, to: ISODate): (RoutineRange & { name: string })[] {
  const ids = new Set((input.routines ?? []).map((r) => r.id));
  return (input.ranges ?? []).filter((r) => ids.has(r.routine) && r.from <= to && r.to >= from).map((r) => ({ ...r, name: routineName(input, r.routine) }));
}

/**
 * Does a day fit a task's `where` (routine names or places)? Its routine's name, or where you are: the
 * routine's place, else home (`home` names it too). No `where`, or "anywhere": every day.
 */
export function whereAllows(input: RoutineInput & Partial<Pick<PlanInput, "places">>, where: string[] | undefined, date: ISODate): boolean {
  if (!where?.length) return true;
  const want = where.map((w) => w.trim().toLowerCase());
  if (want.includes("anywhere")) return true;
  const r = routineOn(input, date);
  const home = (input.places ?? []).find((p) => p.home) ?? (input.places ?? []).find((p) => p.name.trim().toLowerCase() === "home");
  const at = (r.place ?? home?.name ?? "home").trim().toLowerCase();
  const atHome = !r.place || (!!home && at === home.name.trim().toLowerCase());
  return want.some((w) => w === r.name.toLowerCase() || w === at || (w === "home" && atHome));
}

/** "Brazil", or "Brazil, Family" when a week holds several (the week header). */
export function weekRoutines(input: RoutineInput, dates: ISODate[]): string[] {
  return [...new Set(dates.map((d) => routineOn(input, d)).map((r) => r.name))];
}

/** Deletes a routine: with it go its date ranges (and what was decided where they overlap) and the events only it has. */
export function removeRoutine(d: PlanInput, id: string): void {
  const gone = new Set((d.ranges ?? []).filter((g) => g.routine === id).map((g) => g.id));
  d.routines = (d.routines ?? []).filter((x) => x.id !== id);
  d.ranges = (d.ranges ?? []).filter((g) => g.routine !== id);
  d.overlaps = (d.overlaps ?? []).filter((o) => !gone.has(o.a) && !gone.has(o.b));
  const evs = new Set(d.events.filter((e) => e.routine === id).map((e) => e.id));
  d.events = d.events.filter((e) => !evs.has(e.id));
  d.eventChanges = d.eventChanges.filter((c) => !evs.has(c.eventId));
  for (const k of ["routines", "ranges", "overlaps"] as const) if (!d[k]?.length) delete d[k];
}
