import { commutesOn, layDay, originOf, placesOn, toClock, toMinutes, type Occurrence } from "./events";
import type { ISODate } from "./dates";
import { homePlace, placeOf } from "./places";
import type { DayInput, EventChange } from "./schema";

/**
 * The trips of one day, when they aren't the usual ones (TODO "Going home, or not, on one day"): shed leaves as soon
 * as something ends and arrives just in time. For that day you can say when you leave (and stay at its place until
 * then), when you set off (and be there from then on), or that you go home in between. Each is kept on the day's
 * change of the event the trip is about (EventChange.setOff, leave, homeAfter); `commutesFor` reads them.
 */
export type TripField = "setOff" | "leave";

/** One commute of a day, and the choice about it. */
export interface DayTrip {
  field: TripField;
  /** the event it's kept on: the one you leave, or the one you set off for */
  eventId: string;
  title: string;
  from: string;
  to: string;
  /** when it starts now, and when it would with nothing chosen (minutes since midnight) */
  at: number;
  usual: number;
  minutes: number;
  /** what it goes to, when it isn't home */
  next?: string;
}

/** The input with one event's change on a day patched (for a look at what it would do). */
function patched(input: DayInput, eventId: string, date: ISODate, patch: Partial<EventChange>): DayInput {
  const key = originOf(input, eventId, date);
  const was = input.eventChanges.find((c) => c.eventId === eventId && c.date === key);
  const now: EventChange = { ...(was ?? { id: "trip", eventId, date: key }), ...patch };
  return { ...input, eventChanges: [...input.eventChanges.filter((c) => c !== was), now] };
}

const sameWay = (a: Occurrence, b: { from: string; to: string }) => a.commute?.from === b.from && a.commute.to === b.to;

/** What can be chosen about a commute of `date`; null when it's from or to a task at a set time, which has no change of its own. */
export function tripOf(input: DayInput, date: ISODate, c: Pick<Occurrence, "start" | "end" | "commute">): DayTrip | null {
  if (!c.commute) return null;
  const { from, to, fromEvent, toEvent } = c.commute;
  const field: TripField = from === homePlace(placesOn(input, date)) ? "setOff" : "leave";
  const eventId = field === "leave" ? fromEvent : toEvent;
  const title = (id: string | undefined) => input.events.find((e) => e.id === id)?.title;
  if (!eventId || title(eventId) === undefined) return null;
  const usual = commutesOn(patched(input, eventId, date, { [field]: undefined }), date).filter((x) => sameWay(x, { from, to }) && (field === "leave" ? x.start <= c.start : x.start >= c.start));
  const next = field === "leave" && toEvent ? title(toEvent) : undefined;
  return { field, eventId, title: title(eventId)!, from, to, at: c.start, usual: (field === "leave" ? usual.at(-1) : usual[0])?.start ?? c.start, minutes: c.end - c.start, ...(next !== undefined && { next }) };
}

/** Why that trip can't start at `minute`, or null. */
export function tripProblem(input: DayInput, date: ISODate, t: DayTrip, minute: number): string | null {
  if (minute === t.usual) return null;
  if (t.field === "leave" && minute < t.usual) return `You're there until ${toClock(t.usual)} that day.`;
  if (t.field === "setOff" && minute > t.usual) return `Setting off after ${toClock(t.usual)} gets you there late.`;
  if (t.field === "leave" && minute + t.minutes > 24 * 60) return "That gets you there the next day.";
  const as = layDay(patched(input, t.eventId, date, { [t.field]: toClock(minute) }), date);
  if (!as.commutes.some((x) => sameWay(x, t) && x.start === minute)) return t.field === "setOff" ? "There is something at home until later." : `You're there until later that day.`;
  if (as.tight.length > layDay(input, date).tight.length) return t.next ? `That gets you to ${t.next} late.` : "That leaves no time to get to what comes next.";
  return null;
}

/** Home between an event and the next thing away from home: on for that day, or offered. */
export interface HomeBetween {
  eventId: string;
  on: boolean;
  home: string;
  /** when you'd get home, and leave again */
  from: number;
  to: number;
}

/** Less than this at home isn't worth offering. */
const WORTH = 30;

/** The day's events after which you could go home and be back in time for what comes next (or said you do). */
export function homeBetween(input: DayInput, date: ISODate): HomeBetween[] {
  const home = homePlace(placesOn(input, date));
  if (!home || !input.travel?.length) return [];
  const now = layDay(input, date);
  const out: HomeBetween[] = [];
  for (const id of new Set(now.all.filter((o) => !o.cancelled).map((o) => o.eventId))) {
    const on = !!now.all.find((o) => o.eventId === id && !o.cancelled)?.trip?.home;
    const way = (x: Occurrence) => x.commute?.fromEvent === id && x.commute.to === home;
    // home after it anyway
    if (!on && now.commutes.some(way)) continue;
    const as = on ? now : layDay(patched(input, id, date, { homeAfter: true }), date);
    const i = as.commutes.findIndex(way);
    const back = as.commutes[i + 1];
    if (i < 0 || back?.commute?.from !== home) continue;
    const [from, to] = [as.commutes[i].end, back.start];
    if (on || (to - from >= WORTH && as.tight.length <= now.tight.length)) out.push({ eventId: id, on, home, from, to });
  }
  return out;
}

/**
 * The commute a line about a day's trip means: "leave uni" the last one away from there, "leave home" the first
 * one out, and with no place the last one that isn't from home.
 */
export function tripNamed(input: DayInput, date: ISODate, place: string | undefined): DayTrip | string {
  const home = homePlace(placesOn(input, date));
  const name = place === undefined ? undefined : placeOf(input, place);
  if (place !== undefined && !name) return `There's no place called “${place}”.`;
  const all = commutesOn(input, date);
  const c = name !== undefined && name === home ? all.find((x) => x.commute!.from === home) : all.findLast((x) => (name ? x.commute!.from === name : x.commute!.from !== home));
  if (!c) return name ? `You don't leave ${name} that day.` : "No trip that day.";
  return tripOf(input, date, c) ?? "That trip is for a task at a set time: change the task's time instead.";
}

/** "18:00", "18", "9:30" as minutes; null when it isn't a time. */
export function tripTime(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2})(?::?(\d{2}))?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null;
  return toMinutes(`${m[1].padStart(2, "0")}:${m[2] ?? "00"}`);
}
