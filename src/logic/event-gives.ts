import { canGive, giveHow, givingOrder, giveToCategory, lengthOf, moveGive, sameCategory, setGive, type GiveHow, type GiveRow } from "@/core/event-give";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { daysText } from "./insights";

export type { GiveHow };

/** "If events gave way" in Review (core/event-give.ts, DESIGN §8.8): which repeating events may give time, by how much and in what order. */

/** The days behind an event's number. */
export const givesOn = (r: GiveRow) => `${r.how === "shorter" ? "Shorter" : r.how === "skip" ? "Skipped" : "Without it"}: ${daysText(r.dates)}`;

/** Every repeating event: those that give in their order (`giving`), then the undecided, then those that never do. */
export function giveList(events: CalendarEvent[]): { rows: CalendarEvent[]; giving: CalendarEvent[] } {
  const some = events.filter((e) => canGive(e) && lengthOf(e) > 0);
  const giving = givingOrder(some);
  return { rows: [...giving, ...some.filter((e) => giveHow(e) === "unset"), ...some.filter((e) => giveHow(e) === "never")], giving };
}

/** What a row of the list shows of its event. */
export const giveState = (events: CalendarEvent[], e: CalendarEvent) => ({
  /** what it does now, a class's "never" too, which nobody set */
  how: giveHow(e),
  /** how long it is, in minutes */
  length: lengthOf(e),
  /** how many other repeating events its category has */
  same: sameCategory(events, e).length,
});

/** Whether an event can give, and down to what: minutes when shorter, times a week when skipped. "unset": undecided. */
export const letGive = (d: PlanInput, id: string, how: GiveHow, min?: number) => setGive(d, id, how, min === undefined ? undefined : Math.round(min));
/** Gives sooner (-1) or later (1) than now. */
export const giveInOrder = (d: PlanInput, id: string, by: -1 | 1) => moveGive(d, id, by);
/** The other repeating events of its category give the same way. */
export const giveAlike = (d: PlanInput, id: string) => giveToCategory(d, id);
