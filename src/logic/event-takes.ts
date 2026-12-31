import { toMinutes } from "@/core/events";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { hoursTyped } from "./list-day";
import { uid } from "./ids";

/**
 * What an event takes from a List day's hours (docs/list-days-plan.md §7): as usual, what of it is in the day's work
 * hours; or what it says: its own length, a number of minutes or nothing, every time or on one day.
 */
export type Takes = "usual" | "all" | "none" | number;
type Change = PlanInput["eventChanges"][number];

/** Every time it happens. */
export function setEventTakes(x: CalendarEvent, takes: Takes) {
  delete x.takes;
  delete x.takesNothing;
  if (takes === "none") x.takesNothing = true;
  else if (takes !== "usual") x.takes = takes;
}
export const eventTakesOf = (x: Pick<CalendarEvent, "takes" | "takesNothing">): Takes => (x.takesNothing ? "none" : (x.takes ?? "usual"));

/** On one day only (`key`: the day its changes are kept under); as every time, nothing is written down. */
export function setTakesOn(d: PlanInput, eventId: string, key: string, takes: Takes) {
  const e = d.events.find((x) => x.id === eventId);
  const was = d.eventChanges.find((c) => c.eventId === eventId && c.date === key);
  if (takes === "usual" || (e && takes === eventTakesOf(e))) {
    if (was) delete was.takes;
    dropEmpty(d, was);
  } else if (was) was.takes = takes;
  else d.eventChanges.push({ id: uid(), eventId, date: key, takes });
}
/** A change that says nothing any more goes. */
export function dropEmpty(d: PlanInput, c: Change | undefined) {
  if (c && Object.keys(c).every((k) => k === "id" || k === "eventId" || k === "date")) d.eventChanges = d.eventChanges.filter((x) => x !== c);
}

/** How long an event is, in minutes. */
export const eventLength = (e: Pick<CalendarEvent, "start" | "end" | "endDay">) => (e.endDay ?? 0) * 24 * 60 + toMinutes(e.end) - toMinutes(e.start);

/** What was typed, for an event this long: nothing typed, as usual; "0" nothing, its own length all of it, "30m" that much. Null: not a length. */
export function takesTyped(raw: string, length: number): Takes | null {
  if (!raw.trim()) return "usual";
  const h = hoursTyped(raw);
  if (h === null) return null;
  const m = Math.round(h * 60);
  return m === 0 ? "none" : m === length ? "all" : m;
}
/** What it takes from that List day, in minutes. */
export { takesFromList } from "@/core/compile";
/** "takes 30m of the day" */
export const takesLabel = (minutes: number | undefined) => (minutes ? `takes ${fmtMin(minutes)} of the day` : null);
