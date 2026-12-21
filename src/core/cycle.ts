import { addDays, toUTC, type ISODate } from "./dates";
import type { CalendarEvent, PlanInput } from "./schema";

/**
 * Cycles of N days (DESIGN §3.10): bike 2 days, rest 2 days, again and again.
 * Not a new kind of rule: each thing in a cycle is an ordinary "every N days"
 * event (`everyDays` = the cycle's length, `anchor` = the cycle's start + its
 * day) that says which cycle and day it is (`cycle`). So changes, holidays,
 * ids, ICS and the planner work as for any event; only editing is by cycle.
 * A rest day is a day with no event. Edits take the members' ids, since a
 * routine's view of the plan (routines-section.tsx) holds every event.
 */
export interface Cycle {
  name: string;
  routine?: string;
  /** days in one turn */
  length: number;
  /** the date of day 1 of the first turn */
  start: ISODate;
  ids: string[];
  /** what happens on each day of a turn, by start time; empty: rest */
  days: CalendarEvent[][];
}

type Events = Pick<PlanInput, "events">;
type Edited = Pick<PlanInput, "events" | "eventChanges">;

const inCycle = (e: CalendarEvent) => !!e.cycle && !!e.everyDays && e.date === undefined;

export function cyclesOf(events: CalendarEvent[]): Cycle[] {
  const groups = new Map<string, CalendarEvent[]>();
  for (const e of events.filter(inCycle)) {
    const key = JSON.stringify([e.routine ?? null, e.cycle!.name]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].map((list) => {
    const first = list[0];
    const length = Math.max(...list.map((e) => Math.max(e.everyDays!, e.cycle!.day + 1)));
    const days: CalendarEvent[][] = Array.from({ length }, () => []);
    for (const e of list) days[e.cycle!.day].push(e);
    for (const d of days) d.sort((a, b) => a.start.localeCompare(b.start));
    return { name: first.cycle!.name, ...(first.routine !== undefined && { routine: first.routine }), length, start: addDays(first.anchor ?? "1970-01-01", -first.cycle!.day), ids: list.map((e) => e.id), days };
  });
}

/** The cycle an event is in. */
export const cycleOf = (events: CalendarEvent[], id: string) => cyclesOf(events).find((c) => c.ids.includes(id));

/** The first date from `from` that is day `day` (0-based) of the cycle. */
export function cycleDate(c: Pick<Cycle, "start" | "length">, day: number, from: ISODate): ISODate {
  const first = addDays(c.start, day);
  if (from <= first) return first;
  const gone = Math.round((toUTC(from) - toUTC(first)) / 86_400_000);
  return addDays(first, Math.ceil(gone / c.length) * c.length);
}

/** Commas and line ends would break the plan's text, where a cycle's name is one option of a line. */
export const cleanCycleName = (name: string) => name.replace(/[,\n\r]+/g, " ");

export function uniqueCycleName(events: CalendarEvent[], base = "Cycle"): string {
  const taken = new Set(events.flatMap((e) => (e.cycle ? [e.cycle.name.toLowerCase()] : [])));
  let name = base;
  for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} ${k}`;
  return name;
}

const slot = (id: string, name: string, day: number, length: number, start: ISODate, like?: Partial<CalendarEvent>): CalendarEvent => ({
  id,
  title: like?.title ?? "New event",
  category: like?.category ?? "",
  start: like?.start ?? "18:00",
  end: like?.end ?? "19:00",
  everyDays: length,
  anchor: addDays(start, day),
  cycle: { name, day },
  ...(like?.routine !== undefined && { routine: like.routine }),
});

/** A new cycle with one thing on its first day. Returns that event's id. */
export function newCycle(d: Events, start: ISODate, newId: () => string, length = 4): string {
  const id = newId();
  d.events.push(slot(id, uniqueCycleName(d.events), 0, length, start));
  return id;
}

const members = (d: Events, ids: string[]) => d.events.filter((e) => ids.includes(e.id));

/** Something else on `day`: like the cycle's last thing (same times), to change from there. Returns its id. */
export function addCycleEvent(d: Events, ids: string[], day: number, newId: () => string): string | null {
  const c = cycleOf(d.events, ids[0]);
  if (!c || day < 0 || day >= c.length) return null;
  const last = members(d, c.ids).at(-1)!;
  const id = newId();
  d.events.push(slot(id, c.name, day, c.length, c.start, { title: last.title, category: last.category, start: last.start, end: last.end, routine: last.routine }));
  return id;
}

/** Every thing of the cycle keeps its day; refused (false) when one sits on a day that would go. */
export function setCycleLength(d: Events, ids: string[], length: number): boolean {
  const list = members(d, ids);
  if (!Number.isInteger(length) || length < 1 || length > 365 || list.some((e) => e.cycle && e.cycle.day >= length)) return false;
  for (const e of list) e.everyDays = length;
  return true;
}

export function setCycleStart(d: Events, ids: string[], start: ISODate): void {
  for (const e of members(d, ids)) if (e.cycle) e.anchor = addDays(start, e.cycle.day);
}

export function renameCycle(d: Events, ids: string[], name: string): void {
  const clean = cleanCycleName(name);
  if (!clean.trim()) return;
  for (const e of members(d, ids)) if (e.cycle) e.cycle = { ...e.cycle, name: clean };
}

/** Put one thing on the day before or after (it keeps its id, so its changes and logged time). */
export function moveCycleEvent(d: Events, id: string, delta: number): boolean {
  const c = cycleOf(d.events, id);
  const e = d.events.find((x) => x.id === id);
  if (!c || !e?.cycle) return false;
  const day = e.cycle.day + delta;
  if (day < 0 || day >= c.length) return false;
  e.cycle = { ...e.cycle, day };
  e.anchor = addDays(c.start, day);
  return true;
}

export function removeEvents(d: Edited, ids: string[]): void {
  d.events = d.events.filter((e) => !ids.includes(e.id));
  d.eventChanges = d.eventChanges.filter((c) => !ids.includes(c.eventId));
}

/**
 * Make an event day 1 of a new cycle: an "every N days" one keeps its length
 * and count, a weekly one becomes every `length` days from `start`.
 */
export function makeCycle(d: Events, id: string, start: ISODate, length = 4): boolean {
  const e = d.events.find((x) => x.id === id);
  if (!e || e.date !== undefined || e.follows || e.cycle) return false;
  e.cycle = { name: uniqueCycleName(d.events, cleanCycleName(e.title).trim() || "Cycle"), day: 0 };
  e.everyDays ??= length;
  e.anchor ??= start;
  delete e.weekdays;
  return true;
}
