import { addDays, formatShort, inRange, toUTC, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import { DEFAULT_ROUTINE, everyAnchor, hasRoutines, paused, routineOn, type DayRoutine, type RoutineInput } from "./routines";
import { placedTasksOn } from "./set-time";
import { commutesFor, commuteWorkMinutes, eventPlace, homePlace, overlapsWith, withHome, type Commute, type Located, type Trip } from "./places";
import type { CalendarEvent, PlanInput } from "./schema";
import { CELL_HOURS, dayRanges } from "./week-grid";

/**
 * Events (TODO 4, 4b, 5): timed blocks that take time off a day. Compile asks
 * for each date's occurrences and free clock windows; the solver only ever
 * sees the hours that are left.
 *
 * Times are minutes since midnight on the date (no time zones yet).
 */

export type Interval = [start: number, end: number];

export interface Occurrence {
  eventId: string;
  date: ISODate;
  title: string;
  category: string;
  start: number;
  end: number;
  /** minutes blocked before / after */
  before: number;
  after: number;
  /** "moved": a one-off time change (or another day); "replaced": another title/category in the same slot */
  change?: "moved" | "replaced";
  /** moved here from its usual day (EventChange.day): that date, under which its change is kept */
  movedFrom?: ISODate;
  /** moved away to this day (shown cancelled here, with `withCancelled`) */
  movedTo?: ISODate;
  /** a flexible event placed away from its preferred time, by this many minutes (+ later) */
  shift?: number;
  /** a flexible event with no free time within its range: it stays put, overlapping this (a title) */
  stuck?: string;
  /** a commute shed added between two places; `work`: minutes of it that are time to work (PlanInput.commuteWork) */
  commute?: { from: string; to: string; work?: number; /** the event it goes to, and the one it leaves (none from home) */ toEvent?: string; fromEvent?: string };
  /** when you set off for it, until when you stay there and home in between, that day only (EventChange.setOff, leave, homeAfter) */
  trip?: Trip;
  /** a routine meant for this place (home) that happens where you are instead: you can't get there and back */
  away?: string;
  /** in another place, this day only (EventChange.place) */
  place?: string;
  /** from this minute on it doesn't take your time (you work during it), this day only */
  freeFrom?: number;
  /** how much of that time counts as work: a share, or minutes (EventChange.freeShare / freeMinutes) */
  freeShare?: number;
  freeMinutes?: number;
  /** minutes it takes from a List day's hours; unset: what of it is in the day's work hours (CalendarEvent.takes) */
  takes?: number;
  /** a routine that follows others: the occurrence it comes after (its title) */
  followsTitle?: string;
  /**
   * One day's part of an event across days (CalendarEvent.endDay): the first runs to 24:00, the last from
   * 00:00. `date` and `start` are where the whole event starts (as shown), `endDate` and `end` where it ends;
   * `part` counts from 0. What counts or lists occurrences takes part 0 only (`isTail`).
   */
  span?: { date: ISODate; start: number; endDate: ISODate; end: number; part: number; /** the date its change is kept under */ on: ISODate };
}

/** A later part of an event across days: the same occurrence, already counted on the day it starts. */
export const isTail = (o: Pick<Occurrence, "span">) => !!o.span && o.span.part > 0;
/** Does it go on past this day's midnight? */
export const goesOn = (o: Pick<Occurrence, "span" | "date">) => !!o.span && o.span.endDate > o.date;

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toClock = (min: number) => {
  const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * A time range for people to read (never stored: toClock stays HH:MM within the day). Work laid out past
 * midnight ("outside free time" late at night) keeps its real length: "23:30–00:45 next day", where toClock
 * would clamp both ends to "24:00".
 */
export function rangeLabel(start: number, end: number): string {
  const DAY = 24 * 60;
  if (end <= DAY) return `${toClock(start)}–${toClock(end)}`;
  // an event across days
  if (end > 2 * DAY) return `${toClock(start)}–${toClock(end % DAY || DAY)} +${Math.ceil(end / DAY) - 1} days`;
  return `${toClock(start >= DAY ? start - DAY : start)}–${toClock(Math.min(end - DAY, DAY))} next day`;
}

/** The time of an occurrence, all of it: for a part of an event across days, where the whole starts and ends. */
export function occurrenceLabel(o: Pick<Occurrence, "start" | "end" | "span" | "date">): string {
  if (!o.span) return rangeLabel(o.start, o.end);
  const { date, start, endDate, end, part } = o.span;
  if (part === 0) return `${toClock(start)}–${toClock(end)} ${endDate === addDays(date, 1) ? "next day" : `on ${dayLabel(endDate)}`}`;
  return `${goesOn(o) ? "all day" : `until ${toClock(end)}`}, since ${dayLabel(date)} ${toClock(start)}`;
}

/**
 * How many days after its start an event ends. A time change keeps the days (unless it says them), except that
 * an event overnight only because it ends earlier than it starts (22:00–05:00) stops being so when its new end
 * is later than its new start (10:00–12:00).
 */
export function spanDays(e: Pick<CalendarEvent, "date" | "endDay" | "start" | "end" | "flex" | "follows">, ch?: Pick<PlanInput["eventChanges"][number], "start" | "end" | "endDay">): number {
  if (!e.endDay || e.date === undefined || e.flex || e.follows) return 0;
  const later = (ch?.end ?? e.end) > (ch?.start ?? e.start);
  // the same day needs an end after the start
  if (ch?.endDay !== undefined) return ch.endDay || (later ? 0 : 1);
  return e.endDay === 1 && e.end <= e.start && later ? 0 : e.endDay;
}

/** Its start or end set in an editor: "05:00" for an event at 22:00 ends the next day (one date only), and back. */
export function setTimes(e: CalendarEvent, t: { start?: string; end?: string }): void {
  const once = e.date !== undefined && !e.follows;
  const [start, end] = [t.start ?? e.start, t.end ?? e.end];
  // only a new end takes it past midnight; a start after the end is refused, as for any event
  const days = !once ? 0 : e.endDay ? spanDays(e, { start, end }) : t.end !== undefined && end <= start ? 1 : 0;
  if (!days && end <= start) return;
  Object.assign(e, { start, end });
  setEndDay(e, days);
}

/** How many days after its date it ends: 0 is the same day (its end then moves after its start). */
export function setEndDay(e: CalendarEvent, days: number): void {
  if (days > 0) {
    e.endDay = Math.min(14, days);
    // across days its time is set
    delete e.flex;
    return;
  }
  delete e.endDay;
  if (e.end <= e.start) e.end = toClock(toMinutes(e.start) + 60);
}

/** Its time on the first day it's on, for lists: "22:00", "until 05:00", "all day". */
export const startLabel = (o: Pick<Occurrence, "start" | "span" | "date">) => (!isTail(o) ? toClock(o.start) : goesOn(o) ? "all day" : `until ${toClock(o.span!.end)}`);

/** When all of it ends, in minutes from this day's midnight (past 24:00 for a part that goes on). */
export const wholeEnd = (o: Pick<Occurrence, "end" | "span" | "date">) => (o.span ? o.span.end + Math.round((toUTC(o.span.endDate) - toUTC(o.date)) / 86_400_000) * 24 * 60 : o.end);

/** The usual time of an event, for people: "22:00–05:00 +1 day". */
export const usualTime = (e: Pick<CalendarEvent, "start" | "end" | "endDay">) => `${e.start}–${e.end}${e.endDay ? ` +${e.endDay} day${e.endDay > 1 ? "s" : ""}` : ""}`;

/** The parts of a laid out event, one per day it takes time on. */
function partsOf(o: Occurrence, days: number, freeDay = 0): Occurrence[] {
  const DAY = 24 * 60;
  // ending at 00:00 is ending at 24:00 the day before
  const last = o.end === 0 ? days - 1 : days;
  if (last <= 0) return [{ ...o, ...(days > 0 && { end: DAY }) }];
  const span = { on: o.movedFrom ?? o.date, date: o.date, start: o.start, endDate: addDays(o.date, last), end: o.end === 0 ? DAY : o.end };
  // "work during it" from a time on one of its days, and all of the later ones
  const free = o.freeFrom === undefined ? -1 : freeDay;
  let minutes = o.freeMinutes;
  return Array.from({ length: last + 1 }, (_, part) => {
    const { freeFrom, freeShare, ...rest } = o;
    delete rest.freeMinutes;
    // you set off for it on its first day, and leave it on its last
    if (rest.trip) rest.trip = { ...(part === 0 && { setOff: rest.trip.setOff }), ...(part === last && { leave: rest.trip.leave, home: rest.trip.home }) };
    const p: Occurrence = { ...rest, date: addDays(o.date, part), start: part ? 0 : o.start, end: part === last ? span.end : DAY, before: part ? 0 : o.before, after: part === last ? o.after : 0, span: { ...span, part } };
    if (free >= 0 && part >= free && minutes !== 0) {
      p.freeFrom = part === free ? freeFrom! : 0;
      if (freeShare !== undefined) p.freeShare = freeShare;
      if (minutes !== undefined) {
        // a length of it: what doesn't fit in this day's part goes to the next
        const here = Math.min(minutes, Math.max(0, p.end - Math.max(p.start, p.freeFrom)));
        if (here > 0) p.freeMinutes = here;
        else delete p.freeFrom;
        minutes -= here;
      }
    }
    return p;
  });
}

/**
 * Does a repeating or one-off event happen on `date` (before changes and holidays)? With the plan's routines
 * (`plan`), an event of a routine happens only on days that follow it, and "every N days" counts from the
 * start of that day's range; a plan-wide event a routine pauses still happens here (it shows cancelled).
 */
export function happensOn(e: CalendarEvent, date: ISODate, horizon: PlanInput["horizon"], plan?: Partial<RoutineInput>): boolean {
  const day = plan && hasRoutines(plan) && plan.capacity ? routineOn(plan as RoutineInput, date) : undefined;
  // an event of a routine: only on its days (Default's events: on days no range covers)
  if (e.routine !== undefined && (day?.id ?? DEFAULT_ROUTINE) !== e.routine) return false;
  if (e.date !== undefined) return e.date === date;
  if (e.everyDays) {
    const anchor = everyAnchor(e, day, horizon);
    if (date < anchor || Math.round((toUTC(date) - toUTC(anchor)) / 86_400_000) % e.everyDays !== 0) return false;
  } else if (!e.weekdays?.includes(weekdayIndex(date))) return false;
  return inRange(date, e.from ?? horizon.start, e.to ?? horizon.end);
}

/** The routine a date follows, when the plan has ranges (routines.ts). */
const dayRoutine = (input: Partial<RoutineInput>, date: ISODate): DayRoutine | undefined => (hasRoutines(input) && input.capacity ? routineOn(input as RoutineInput, date) : undefined);

/** The plan's places as on `date`: the day's routine's place is home (places.ts `withHome`). */
export function placesOn<T extends Pick<PlanInput, "places" | "travel"> & Partial<RoutineInput>>(input: T, date: ISODate): T {
  return withHome(input, dayRoutine(input, date)?.place);
}

/**
 * The date an occurrence shown on `date` is kept under: its usual day when it was moved here from there
 * (EventChange.day), else `date`. Changes to it (cancel, time, replace, back to normal) go there.
 */
export function originOf(input: Pick<PlanInput, "eventChanges"> & Partial<Pick<PlanInput, "events">>, eventId: string, date: ISODate): ISODate {
  // a later day of an event across days: its one date
  const e = input.events?.find((x) => x.id === eventId);
  if (e && startOfTail(input, e, date)) return e.date!;
  return input.eventChanges.find((c) => c.eventId === eventId && c.day === date && c.date !== date && !c.cancel)?.date ?? date;
}

/** The day an event across days starts on (after changes), when `date` is one of its later days. */
export function startOfTail(input: Pick<PlanInput, "eventChanges">, e: CalendarEvent | undefined, date: ISODate): ISODate | undefined {
  if (!e?.endDay || e.date === undefined) return undefined;
  const ch = input.eventChanges.find((c) => c.eventId === e.id && c.date === e.date);
  const starts = (!ch?.cancel && ch?.day) || e.date;
  return date > starts && date <= addDays(starts, spanDays(e, ch)) ? starts : undefined;
}

type DayInput = Pick<PlanInput, "events" | "eventChanges" | "holidays" | "horizon" | "places" | "travel" | "series"> &
  Partial<Pick<PlanInput, "work" | "locks" | "commuteWork" | "capacity" | "routines" | "ranges" | "overlaps">>;

/**
 * Occurrences on a date after one-off changes and holidays. Cancelled ones are
 * left out unless `withCancelled`, in which case they come back flagged.
 * Flexible ones are placed for the day (see `layDay`); commutes aren't here.
 */
export function occurrencesOn(input: DayInput, date: ISODate): Occurrence[];
export function occurrencesOn(input: DayInput, date: ISODate, withCancelled: true): (Occurrence & { cancelled?: "change" | "holiday" })[];
export function occurrencesOn(input: DayInput, date: ISODate, withCancelled = false) {
  const day = layDay(input, date);
  return withCancelled ? day.all : day.all.filter((o) => !o.cancelled);
}

export interface DayLayout {
  /** every occurrence, cancelled ones flagged, flexible ones placed */
  all: (Occurrence & { cancelled?: "change" | "holiday" })[];
  /** commutes between places, as occurrences (eventId "", category "commute") */
  commutes: Occurrence[];
  /** travel that doesn't fit ("uni → gym: 30m travel, 15m gap") and travel times not set ("gym|uni") */
  tight: { from: string; to: string; gap: number; minutes: number }[];
  unknown: string[];
}

type LaidOut = Occurrence & { cancelled?: "change" | "holiday" };

/** Is an event off on `date` for a holiday of its category, or because the day's routine pauses it? */
export function offOn(input: Partial<Pick<PlanInput, "holidays">> & Partial<RoutineInput>, e: CalendarEvent, date: ISODate): boolean {
  const routine = dayRoutine(input, date);
  return !!input.holidays?.some((h) => inRange(date, h.from, h.to) && h.categories.some((c) => c.toLowerCase() === e.category.toLowerCase())) || (!!routine && paused(e, routine));
}

/** One event's occurrence on `date`, with its change (`moved`: the one that brought it here), holidays and pauses. */
function layEvent(input: DayInput, e: CalendarEvent, date: ISODate, moved?: PlanInput["eventChanges"][number]): LaidOut {
  const ch = moved ?? input.eventChanges.find((c) => c.eventId === e.id && c.date === date);
  const o: Occurrence & { cancelled?: "change" | "holiday" } = {
    eventId: e.id,
    date,
    title: ch?.title ?? e.title,
    category: ch?.category ?? e.category,
    start: toMinutes(ch?.start ?? e.start),
    end: toMinutes(ch?.end ?? e.end),
    before: e.before ?? 0,
    after: e.after ?? 0,
  };
  if (ch?.place) o.place = ch.place;
  const trip: Trip = { ...(ch?.setOff && { setOff: toMinutes(ch.setOff) }), ...(ch?.leave && { leave: toMinutes(ch.leave) }), ...(ch?.homeAfter && { home: true }) };
  if (Object.keys(trip).length) o.trip = trip;
  if (ch?.free) o.freeFrom = toMinutes(ch.free);
  if (ch?.free && ch.freeShare !== undefined) o.freeShare = ch.freeShare;
  if (ch?.free && ch.freeMinutes !== undefined) o.freeMinutes = ch.freeMinutes;
  const takes = ch?.takes ?? (e.takesNothing ? "none" : e.takes);
  if (takes !== undefined) o.takes = takes === "none" ? 0 : takes === "all" ? Math.max(0, o.end - o.start) : takes;
  if (ch && (ch.title !== undefined || ch.category !== undefined)) o.change = "replaced";
  else if (ch && (ch.start !== undefined || ch.end !== undefined || moved)) o.change = "moved";
  if (moved) o.movedFrom = moved.date;
  const away = !moved && !ch?.cancel && ch?.day !== undefined && ch.day !== date;
  if (away) {
    // moved to another day: gone from this one (shown cancelled, pointing there)
    o.movedTo = ch!.day;
    delete o.change;
  }
  // a replacement keeps its slot through a holiday (an exam during a no-class week still happens)
  if (ch?.cancel || away) o.cancelled = "change";
  else if (o.change !== "replaced" && offOn(input, e, date)) o.cancelled = "holiday";
  return o;
}

/** A one-off event's occurrence on the day it starts, moved there or not; undefined when it isn't on that day. */
function occOn(e: CalendarEvent, input: DayInput, starts: ISODate): LaidOut | undefined {
  if (!happensOn(e, e.date!, input.horizon, input)) return undefined;
  const moved = starts === e.date ? undefined : input.eventChanges.find((c) => c.eventId === e.id && c.date === e.date && c.day === starts && !c.cancel);
  return layEvent(input, e, starts, moved);
}

/**
 * A date's events: their changes and holidays applied, flexible ones (routines)
 * placed, and, with places set up, the commutes between them.
 */
export function layDay(input: DayInput, date: ISODate): DayLayout {
  let all: (Occurrence & { cancelled?: "change" | "holiday" })[] = [];
  const holidays = input.holidays.filter((h) => inRange(date, h.from, h.to));
  // occurrences moved here from another day (EventChange.day), when they happen there
  const movedIn = input.eventChanges.filter((c) => c.day === date && c.date !== date && !c.cancel);
  const occOf = (e: CalendarEvent, moved?: PlanInput["eventChanges"][number]) => layEvent(input, e, date, moved);
  for (const e of input.events) if (!e.follows && happensOn(e, date, input.horizon, input)) all.push(occOf(e));
  // moved here: as a time change, it stays where it was put (a routine doesn't move to fit), on this day's holidays
  for (const c of movedIn) {
    const e = input.events.find((x) => x.id === c.eventId);
    if (e && happensOn(e, c.date, input.horizon, input)) all.push(occOf(e, c));
  }
  // events across days: this day's part of those that start today, and of those that started before
  all = all.flatMap((o) => {
    const e = input.events.find((x) => x.id === o.eventId)!;
    const ch = e.endDay ? input.eventChanges.find((c) => c.eventId === e.id && c.date === e.date) : undefined;
    const days = e.endDay ? spanDays(e, ch) : 0;
    return days ? [partsOf(o, days, ch?.freeDay)[0]] : [o];
  });
  for (const e of input.events) {
    const starts = startOfTail(input, e, date);
    if (starts === undefined) continue;
    // laid out on the day it starts: that day's holidays and routine say whether it happens
    const whole = occOn(e, input, starts);
    const ch = input.eventChanges.find((c) => c.eventId === e.id && c.date === e.date);
    const part = whole && partsOf(whole, spanDays(e, ch), ch?.freeDay).find((p) => p.date === date);
    if (part) all.push(part);
  }
  // routines that follow others (a shower after each ride): each anchor keeps room after itself
  // while the day is arranged, then the followers go right after it, at its place
  const followers = followersOn(input, date, holidays, all.filter((o) => !o.cancelled));
  const attached = new Set([...followers.values()].flat().map((f) => f.e.id));
  // a day without what it follows, or with its time fixed: at its own time, like any routine (unless it only follows)
  const fixed = (e: CalendarEvent) => input.eventChanges.some((c) => c.eventId === e.id && c.date === date && !c.cancel && (c.start ?? c.end ?? c.title ?? c.category ?? c.day) !== undefined);
  for (const e of input.events) if (e.follows && (!e.follows.only || fixed(e)) && !attached.has(e.id) && happensOn(e, date, input.horizon, input)) all.push(occOf(e));
  // "prefers after class": its preferred time moves to the end of the day's last such event, if within its flex
  const ownStart = new Map<Occurrence, number>();
  for (const o of all) {
    const e = input.events.find((x) => x.id === o.eventId);
    if (!e?.prefersAfter || o.cancelled || o.change || o.span) continue;
    const m = e.prefersAfter.trim().toLowerCase();
    const [lo, hi] = [o.start - (e.flex?.earlier ?? 0), o.start + (e.flex?.later ?? 0)];
    const last = all
      .filter((x) => x !== o && !x.cancelled && !goesOn(x) && (x.title.toLowerCase().includes(m) || x.category.toLowerCase() === m) && x.end + x.after >= lo && x.end + x.after <= hi)
      .sort((a, b) => b.end - a.end)[0];
    if (last) {
      const dur = o.end - o.start;
      ownStart.set(o, o.start);
      o.start = last.end + last.after;
      o.end = o.start + dur;
    }
  }
  const keep = new Map<Occurrence, number>();
  for (const [anchor, list] of followers) {
    keep.set(anchor, anchor.after);
    const tail = list.reduce((at, f) => at + f.gap + f.minutes, 0);
    anchor.after = Math.max(anchor.after, tail);
  }
  // tasks at a place at a set time travel like events (set-time.ts)
  const where = placesOn(input, date);
  const { commutes, tight, unknown } = arrangeDay(where, all.filter((o) => !o.cancelled), placedTasksOn(where, date));
  // "usually" is its own time, not the one "prefer after" gave it
  for (const [o, own] of ownStart) {
    if (o.start === own) delete o.shift;
    else o.shift = o.start - own;
  }
  for (const [anchor, list] of followers) {
    anchor.after = keep.get(anchor)!;
    let at = anchor.end;
    for (const f of list) {
      const start = Math.min(24 * 60, at + f.gap);
      const end = Math.min(24 * 60, start + f.minutes);
      all.push({ eventId: f.e.id, date, title: f.e.title, category: f.e.category, start, end, before: 0, after: 0, followsTitle: anchor.title, ...(f.cancelled && { cancelled: f.cancelled }) });
      at = end;
    }
  }
  all.sort((a, b) => a.start - b.start);
  return {
    all,
    commutes: commutes.map((c) => {
      const work = Math.min(commuteWorkMinutes(input, c.from, c.to), c.end - c.start);
      return { eventId: "", date, title: `Commute ${c.from} → ${c.to}`, category: "commute", start: c.start, end: c.end, before: 0, after: 0, commute: { from: c.from, to: c.to, ...(work > 0 && { work }), ...(c.toEvent !== undefined && { toEvent: c.toEvent }), ...(c.fromEvent !== undefined && { fromEvent: c.fromEvent }) } };
    }),
    tight,
    unknown,
  };
}

/**
 * Flexible events (routines) go to the free time closest to their preferred
 * time, within how far they may move, around the day's fixed events and their
 * buffers (and each other, in order of preferred time). With places set up,
 * the day also gets its commutes, and a routine at a place only goes where
 * getting there and back fits (lunch at home waits until you're home). With
 * no room a routine stays at its preferred time, marked `stuck`.
 */
function arrangeDay(input: DayInput, live: Occurrence[], tasks: Located[] = []): { commutes: Commute[]; tight: DayLayout["tight"]; unknown: string[] } {
  const byId = new Map(input.events.map((e) => [e.id, e]));
  const isFlex = (o: Occurrence) => !!byId.get(o.eventId)?.flex && !o.change;
  const home = homePlace(input);
  const located = !!home;
  const isHome = (p: string | undefined) => !!p && !!home && p.trim().toLowerCase() === home.trim().toLowerCase();
  const placeOfOcc = (o: Occurrence) => {
    const e = byId.get(o.eventId);
    return located && e ? eventPlace(input, o.place ? { ...e, place: o.place } : e) : undefined;
  };
  const span = (o: Occurrence): [number, number] => [o.start - o.before, o.end + o.after];
  // a routine that can't get to its place in time stays where you are: it brings no commutes
  const unreachable = new Set<Occurrence>();
  const asLocated = (list: Occurrence[]): Located[] => [
    ...list.flatMap((o) => {
      const p = unreachable.has(o) ? undefined : placeOfOcc(o);
      return p ? [{ start: o.start - o.before, end: o.end + o.after, place: p, title: o.title, eventId: o.eventId, ...(o.trip && { trip: o.trip }), ...(isTail(o) && { fromBefore: true }), ...(goesOn(o) && { goesOn: true }) }] : [];
    }),
    ...tasks,
  ];

  const placed: Occurrence[] = live.filter((o) => !isFlex(o));
  let commutes = located ? commutesFor(input, asLocated(placed)).commutes : [];
  for (const o of live.filter(isFlex).sort((a, b) => a.start - b.start)) {
    const f = byId.get(o.eventId)!.flex!;
    const dur = o.end - o.start;
    const at = o.start;
    const here = placeOfOcc(o);
    const others = [...placed.map(span), ...tasks.map((t): [number, number] => [t.start, t.end])];
    const base = here ? overlapsWith(commutes, others) : 0;
    // what's in the way at t: another event, or (`withTrips`) a commute
    const clashAt = (t: number, withTrips: boolean): string | undefined => {
      const [a, b] = [t - o.before, t + dur + o.after];
      const hit = placed.find((x) => {
        const [s, e] = span(x);
        return b > s && a < e;
      });
      if (hit) return hit.title;
      const task = tasks.find((x) => b > x.start && a < x.end);
      if (task) return task.title;
      const c = withTrips ? commutes.find((x) => b > x.start && a < x.end) : undefined;
      return c ? `Commute ${c.from} → ${c.to}` : undefined;
    };
    const fits = (t: number): Commute[] | null => {
      if (clashAt(t, !here)) return null;
      if (!here) return commutes;
      // being there: the day's commutes with this routine at its place must not get worse,
      // and a routine at home never adds a trip home just for itself (lunch between classes)
      const moved: Occurrence = { ...o, start: t, end: t + dur };
      const next = commutesFor(input, asLocated([...placed, moved])).commutes;
      if (isHome(here) && next.length > commutes.length) return null;
      return overlapsWith(next, [...others, span(moved)]) <= base ? next : null;
    };
    const options: number[] = [];
    for (let t = Math.max(0, at - f.earlier); t <= Math.min(24 * 60 - dur, at + f.later); t += 15) options.push(t);
    options.sort((x, y) => Math.abs(x - at) - Math.abs(y - at) || x - y);
    const move = (t: number) => {
      if (t === at) return;
      o.start = t;
      o.end = t + dur;
      o.shift = t - at;
    };
    let chosen: number | undefined;
    let nextCommutes: Commute[] | null = null;
    for (const t of options) {
      nextCommutes = fits(t);
      if (nextCommutes) {
        chosen = t;
        break;
      }
    }
    if (chosen !== undefined) {
      move(chosen);
      commutes = nextCommutes!;
    } else if (here && isHome(here)) {
      // can't be home for it: it happens where you are, at the closest free time (lunch at uni)
      const away = options.find((t) => !clashAt(t, true));
      unreachable.add(o);
      if (away !== undefined) {
        move(away);
        o.away = here;
      } else o.stuck = clashAt(at, true) ?? `the trip to ${here}`;
    } else {
      o.stuck = clashAt(at, !here) ?? `the trip to ${here}`;
      if (here) unreachable.add(o);
    }
    placed.push(o);
  }
  if (!located) return { commutes: [], tight: [], unknown: [] };
  const final = commutesFor(input, asLocated(placed));
  return {
    commutes: final.commutes,
    tight: final.commutes.flatMap((c) => (c.conflict ? [{ from: c.from, to: c.to, ...c.conflict }] : [])),
    unknown: final.unknown,
  };
}

/**
 * The day's followers by anchor: for each routine that follows others, every
 * occurrence that day it matches (title contains, or category is, the match;
 * never another follower, nor one replaced that day), in the order the followers are listed.
 * A follower whose time was fixed (or that was replaced) that day follows nothing then.
 */
function followersOn(input: DayInput, date: ISODate, holidays: DayInput["holidays"], live: Occurrence[]): Map<Occurrence, { e: CalendarEvent; gap: number; minutes: number; cancelled?: "change" | "holiday" }[]> {
  const out = new Map<Occurrence, { e: CalendarEvent; gap: number; minutes: number; cancelled?: "change" | "holiday" }[]>();
  for (const e of input.events) {
    if (!e.follows || !happensOn(e, date, input.horizon, input)) continue;
    const m = e.follows.match.trim().toLowerCase();
    const ch = input.eventChanges.find((c) => c.eventId === e.id && c.date === date);
    // its time fixed, replaced or moved to another day that day: it stands on its own then
    if (ch && !ch.cancel && (ch.start ?? ch.end ?? ch.title ?? ch.category ?? ch.day) !== undefined) continue;
    const routine = dayRoutine(input, date);
    const cancelled = ch?.cancel ? ("change" as const) : holidays.some((h) => h.categories.some((c) => c.toLowerCase() === e.category.toLowerCase())) || (routine && paused(e, routine)) ? ("holiday" as const) : undefined;
    const minutes = Math.max(5, toMinutes(e.end) - toMinutes(e.start));
    for (const o of live) {
      // (after an event across days: on the day it ends)
      if (o.eventId === e.id || goesOn(o) || o.change === "replaced" || !(o.title.toLowerCase().includes(m) || o.category.toLowerCase() === m)) continue;
      const list = out.get(o) ?? [];
      list.push({ e, gap: e.follows.gap ?? 0, minutes, ...(cancelled && { cancelled }) });
      out.set(o, list);
    }
  }
  return out;
}

/** What a one-off change did to an occurrence, for a small tag and its tooltip; null when it's as usual. */
export function changeNote(
  events: Pick<CalendarEvent, "id" | "title" | "start" | "end" | "endDay">[],
  o: Pick<Occurrence, "eventId" | "change" | "title" | "start" | "end" | "movedFrom" | "movedTo" | "span">,
): { tag: string; detail: string } | null {
  const e = events.find((x) => x.id === o.eventId);
  if (!e) return null;
  if (o.movedTo) return { tag: "moved", detail: `Moved to ${dayLabel(o.movedTo)}` };
  if (!o.change) return null;
  const from = o.movedFrom ? `from ${dayLabel(o.movedFrom)}` : "";
  if (o.change === "replaced") return { tag: "replaced", detail: `Replaced${from ? ` and moved here ${from}` : " this day"}: usually ${e.title} ${usualTime(e)}` };
  const sameTime = toClock(o.span?.start ?? o.start) === e.start && toClock(o.span?.end ?? o.end) === e.end;
  return { tag: "moved", detail: from ? `Moved here ${from}${sameTime ? "" : `, usually ${usualTime(e)}`}` : `Moved this day: usually ${usualTime(e)}` };
}

/** "Sun Dec 13" */
const dayLabel = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;

/**
 * "working 30m" (a share or a length of it), or "working from 13:30" (all of it from then): how an
 * event you work during reads in Today and the calendar. Null when you don't.
 */
export function workingLabel(o: Pick<Occurrence, "start" | "end" | "freeFrom" | "freeShare" | "freeMinutes" | "commute">): string | null {
  const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`);
  // a commute you can work on: for the tasks allowed there
  if (o.commute?.work) return `working ${fmt(o.commute.work)}`;
  if (o.freeFrom === undefined) return null;
  const from = Math.max(o.start, o.freeFrom);
  const span = Math.max(0, o.end - from);
  const m = o.freeMinutes !== undefined ? Math.min(span, o.freeMinutes) : o.freeShare !== undefined && o.freeShare < 1 ? Math.round(span * o.freeShare) : null;
  if (m === null) return from > o.start ? `working from ${toClock(from)}` : "working during it";
  const len = m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`;
  return `working ${len}${from > o.start ? ` from ${toClock(from)}` : ""}`;
}

/** A date's events (not cancelled) and commutes, in time order. */
export function withCommutes(input: DayInput, date: ISODate): Occurrence[] {
  const d = layDay(input, date);
  return [...d.all.filter((o) => !o.cancelled), ...d.commutes].sort((a, b) => a.start - b.start);
}

/** The date's commutes, as occurrences (blocking time like events). */
export function commutesOn(input: DayInput, date: ISODate): Occurrence[] {
  return layDay(input, date).commutes;
}

/** Busy intervals of a day's occurrences, buffers included, merged. */
export function busyIntervals(occ: Occurrence[]): Interval[] {
  return merge(occ.map((o) => [Math.max(0, o.start - o.before), Math.min(24 * 60, o.end + o.after)] as Interval));
}

/**
 * The parts of events you said you can work during ("work during it"):
 * from that time to the event's end, minus everything else that's busy.
 * They are added to the day's windows whatever the typical day says.
 */
export function freedSpans(occ: Occurrence[]): Interval[] {
  return freedParts(occ).flatMap((p) => p.spans);
}

/**
 * The freed parts one event at a time, with how much of each counts as work: `factor` 1 is all of it,
 * 0.5 half (work during lunch at 50%), or a length over the span (30m of a 1h lunch: 0.5).
 */
export function freedParts(occ: Occurrence[]): { spans: Interval[]; factor: number }[] {
  const busy = busyIntervals(occ.filter((o) => o.freeFrom === undefined));
  return occ.flatMap((o) => {
    if (o.freeFrom === undefined || o.freeFrom >= o.end) return [];
    const spans = subtract([[Math.max(o.start, o.freeFrom), o.end]], busy);
    const len = spans.reduce((s, [a, b]) => s + b - a, 0);
    if (len <= 0) return [];
    const factor = o.freeMinutes !== undefined ? Math.min(1, o.freeMinutes / len) : (o.freeShare ?? 1);
    return [{ spans, factor }];
  });
}

export function merge(xs: Interval[]): Interval[] {
  const sorted = xs.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function subtract(from: Interval[], busy: Interval[]): Interval[] {
  let out = from.map((x) => [...x] as Interval);
  for (const [a, b] of busy) {
    out = out.flatMap(([s, e]): Interval[] => {
      if (b <= s || a >= e) return [[s, e]];
      const parts: Interval[] = [];
      if (a > s) parts.push([s, a]);
      if (b < e) parts.push([b, e]);
      return parts;
    });
  }
  return out;
}

export const total = (xs: Interval[]) => xs.reduce((s, [a, b]) => s + (b - a), 0);

/** Start of the day's time when there is no week grid (matches `gridFromWeekday`). */
export const DEFAULT_DAY_START = 9 * 60;

/**
 * A date's free clock windows and hours after events, before dated changes.
 *
 * - With a week grid: the grid's available ranges minus the events, so a
 *   class in time that was already unavailable doesn't count twice.
 * - Without one, the weekday hours are the day's total and include events: an
 *   event takes its length off, and the rest is laid out from 09:00 around it.
 */
export function freeWindows(gridDay: string | undefined, weekdayHours: number, busy: Interval[]): { windows: Interval[]; hours: number } {
  if (gridDay) {
    const base = dayRanges(gridDay).map(([a, b]) => [a * CELL_HOURS * 60, b * CELL_HOURS * 60] as Interval);
    const windows = subtract(base, busy);
    return { windows, hours: total(windows) / 60 };
  }
  const left = Math.max(0, weekdayHours * 60 - total(busy));
  return { windows: pour(left, busy, DEFAULT_DAY_START), hours: left / 60 };
}

/** `minutes` of free time laid out from `start`, skipping busy intervals (wrapping to earlier hours if the day runs out). */
export function pour(minutes: number, busy: Interval[], start: number): Interval[] {
  const out: Interval[] = [];
  let left = minutes;
  const free = subtract([[start, 24 * 60]], busy).concat(subtract([[0, start]], busy));
  for (const [a, b] of free) {
    if (left <= 0) break;
    const take = Math.min(left, b - a);
    out.push([a, a + take]);
    left -= take;
  }
  return merge(out);
}

/**
 * Fit windows to a day's final hours after dated changes: trimmed from the end
 * when there is less time, extended after the last window when there is more.
 */
export function fitWindows(windows: Interval[], hours: number, busy: Interval[]): Interval[] {
  const want = Math.round(hours * 60);
  const have = total(windows);
  if (want === have) return windows;
  if (want < have) {
    const out: Interval[] = [];
    let left = want;
    for (const [a, b] of windows) {
      if (left <= 0) break;
      const take = Math.min(left, b - a);
      out.push([a, a + take]);
      left -= take;
    }
    return out;
  }
  const after = windows.length ? windows[windows.length - 1][1] : DEFAULT_DAY_START;
  return merge([...windows, ...pour(want - have, [...busy, ...windows], after)]);
}

/** Named times of day for `when:`; minutes. */
export const TIMES_OF_DAY: Record<string, Interval> = { morning: [6 * 60, 12 * 60], afternoon: [12 * 60, 18 * 60], evening: [18 * 60, 24 * 60] };

export function whenRange(when: string | undefined): Interval | null {
  if (!when) return null;
  if (TIMES_OF_DAY[when]) return TIMES_OF_DAY[when];
  const m = when.match(/^(\d\d:\d\d)-(\d\d:\d\d)$/);
  return m ? [toMinutes(m[1]), toMinutes(m[2])] : null;
}
