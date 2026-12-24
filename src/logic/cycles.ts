import { addCycleEvent, cycleDate, cycleOf, cyclesOf, makeCycle, moveCycleEvent, newCycle, removeEvents, renameCycle, setCycleLength, setCycleStart, type Cycle } from "@/core/cycle";
import { addDays, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { newCycleStart } from "./plan-edits";

export type { Cycle };

/**
 * Cycles of N days (core/cycle.ts) as the Weekly routine and the lists show and edit them: a cycle is named by its
 * events' ids. A new thing's id is made before the edit, which may run more than once.
 */

/** Every cycle of the plan, or of a routine's view of it. */
export const cyclesIn = (events: CalendarEvent[]): Cycle[] => cyclesOf(events);

/** A cycle's card: each day of a turn with what is on it and when it comes next, and the shortest it can be. */
export function cycleCard(c: Cycle, today: ISODate) {
  return {
    /** the last day with something on it (1-based; 0: none) */
    lastUsed: c.days.reduce((n, d, i) => (d.length ? i + 1 : n), 0),
    days: c.days.map((events, day) => {
      const next = cycleDate(c, day, today);
      return { day, events, next: formatShort(next), nextDay: `${WEEKDAY_SHORT[weekdayIndex(next)]} ${Number(next.slice(8))}` };
    }),
    nextTurn: formatShort(cycleDate(c, 0, addDays(today, 1))),
  };
}

/** Where an event is in its cycle: its day (1-based) and when that comes next. Null when it's in none. */
export function placeInCycle(events: CalendarEvent[], id: string, today: ISODate) {
  const c = cycleOf(events, id);
  const day = events.find((x) => x.id === id)?.cycle?.day ?? 0;
  return c ? { day: day + 1, of: c.length, name: c.name, next: formatShort(cycleDate(c, day, today)) } : null;
}

/** A new cycle, from today (or the plan's start), with one thing on its first day: the event `id`. */
export const addCycle = (d: PlanInput, inputs: Pick<PlanInput, "horizon">, id: string) => void newCycle(d, newCycleStart(inputs), () => id);
/** An event becomes day 1 of a new cycle. */
export const putInCycle = (d: PlanInput, inputs: Pick<PlanInput, "horizon">, id: string) => void makeCycle(d, id, newCycleStart(inputs));
/** The cycle and all that is on its days deleted. */
export const removeCycle = (d: PlanInput, ids: string[]) => removeEvents(d, ids);
export const nameCycle = (d: PlanInput, ids: string[], name: string) => renameCycle(d, ids, name);
/** Days in one turn (nothing changes when a day with something on it would go). */
export const lengthenCycle = (d: PlanInput, ids: string[], days: number) => void setCycleLength(d, ids, days);
/** The date of a day 1. */
export const startCycleOn = (d: PlanInput, ids: string[], start: ISODate) => setCycleStart(d, ids, start);
/** Something more on a day (0-based), like the cycle's last thing: the event `id`. */
export const addToCycleDay = (d: PlanInput, ids: string[], day: number, id: string) => void addCycleEvent(d, ids, day, () => id);
/** One thing put `delta` days later in the turn. */
export const moveInCycle = (d: PlanInput, id: string, delta: number) => void moveCycleEvent(d, id, delta);
/** One thing taken out (the cycle's last takes the cycle with it). */
export const removeFromCycle = (d: PlanInput, id: string) => removeEvents(d, [id]);
