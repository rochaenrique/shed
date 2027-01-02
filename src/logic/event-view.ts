import { daysBetweenInclusive, formatShort, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { occurrenceLabel, toClock, type Occurrence } from "@/core/events";
import { fmtMin } from "@/core/schedule";
import type { CalendarEvent, Marker } from "@/core/schema";
import { eventLength } from "./event-takes";
import { daysTo, off, type Act, type HeadFact, type State } from "./selected-view";

/** What the Selection view says of an event, on one of its days or as a whole, and of a marker (selected-frame.tsx). */

/** One of its days, picked in Today. `now`: the minute when that day is today. */
export interface EventDay {
  event: Occurrence;
  start: number;
  end: number;
  date: ISODate;
  past: boolean;
}
export const everyText = (e: CalendarEvent): string => (e.date !== undefined ? formatShort(e.date) : e.cycle ? `day ${e.cycle.day + 1} of ${e.everyDays}, ${e.cycle.name}` : e.everyDays ? `every ${e.everyDays} days` : (e.weekdays?.length ?? 0) === 7 ? "every day" : `every ${(e.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]).join(", ")}`);

export function eventState(e: CalendarEvent | undefined, day: EventDay | undefined, today: ISODate, now: number): State {
  if (!day) return { tone: "open", word: "Event", text: e ? `${everyText(e)}, ${e.start}–${e.end}` : "" };
  const at = `${formatShort(day.date)}, ${occurrenceLabel(day.event)}`;
  if (day.date === today && day.start <= now && now < day.end) return { tone: "now", word: "Now", text: `${toClock(day.start)}–${toClock(day.end)} · ${fmtMin(day.end - now)} left` };
  if (day.past || day.date < today) return { tone: "done", word: "Over", text: at };
  return { tone: "plan", word: "Ahead", text: at };
}
export function eventFacts(e: CalendarEvent | undefined, day: EventDay | undefined, today: ISODate): HeadFact[] {
  const place = day?.event.place ?? e?.place;
  return [
    { text: fmtMin(day ? day.end - day.start : e ? eventLength(e) : 0), under: day?.event.span ? "this day" : "long", tone: "own" as const },
    ...(e?.date !== undefined && !day ? [daysTo(e.date, today, "it happens", "it was")] : []),
    ...(place ? [{ text: place, under: "where it is", tone: "plain" as const }] : []),
    ...(e && e.date === undefined ? [{ text: e.cycle || e.everyDays ? `${e.everyDays} days` : `${e.weekdays?.length ?? 0} a week`, under: "it comes back", tone: "warn" as const }] : []),
  ].slice(0, 3);
}
/** Its five: what is done to one day of it needs one picked. */
export function eventActs(p: { day: EventDay | undefined; list: boolean; /** to where "Work in it" is */ work: () => void; cancel?: () => void; move?: () => void; /** its usual time */ usual: (() => void) | null }): Act[] {
  const { day } = p;
  const none = "no day picked";
  return [
    off("start", "Start", "not timed"),
    off("done", "Done", "by itself"),
    !day ? off("partly", "Partly…", none) : day.event.commute ? off("partly", "Partly…", "set in Places") : p.list ? off("partly", "Partly…", "not on a List day") : day.past ? off("partly", "Partly…", "it’s over") : { id: "partly", label: "Partly…", word: "work in it", title: "How much of it you can work during", run: p.work },
    p.cancel ? { id: "skip", label: "Cancel", word: "this day", title: "Cancelled (e.g. the professor isn't coming): its time gets planned", run: p.cancel } : off("skip", "Cancel", none),
    p.move ? { id: "time", label: "Time…", word: "this day", title: "Set its time this day (moved, or agreed with someone); a flexible event then stays there", run: p.move } : p.usual ? { id: "time", label: "Time…", word: "every time", title: "When it happens, each time", run: p.usual } : off("time", "Time…", none),
  ];
}

export const markerActs = (date: () => void): Act[] => [off("start", "Start", "a date only"), off("done", "Done", "by itself"), off("partly", "Partly…", "a date only"), off("skip", "Skip", "takes no time"), { id: "time", label: "Time…", word: "its day", title: "Its day and time", run: date }];
export const daysLeft = (date: ISODate, today: ISODate) => (date >= today ? daysBetweenInclusive(today, date) - 1 : -(daysBetweenInclusive(date, today) - 1));
export function markerState(m: Marker, today: ISODate): State {
  const at = `${formatShort(m.date)}${m.time ? ` ${m.time}` : ""}`;
  return m.date < today ? { tone: "done", word: "Past", text: at } : { tone: m.date === today ? "now" : "plan", word: m.date === today ? "Today" : "Ahead", text: m.date === today ? (m.time ?? "") : at };
}
export const markerFacts = (m: Marker, today: ISODate, linked: number | null, remind: number[]): HeadFact[] => [
  daysTo(m.date, today, `the ${m.kind}`, "it was"),
  ...(linked !== null ? [{ text: linked ? `${linked} ${linked === 1 ? "task" : "tasks"}` : "none yet", under: "work for it", tone: linked ? ("own" as const) : ("warn" as const) }] : []),
  { text: remind.length ? `${remind.join(", ")} ${remind.length === 1 && remind[0] === 1 ? "day" : "days"}` : "no", under: remind.length ? "reminder before" : "reminder", tone: "plain" },
];
