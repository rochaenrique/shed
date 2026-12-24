import { addDays, formatShort } from "@/core/dates";
import { spanDays } from "@/core/events";
import { generatorWindowText } from "@/core/gen-text";
import { genTag, withGenIds, type Generator } from "@/core/generate";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { uid } from "./ids";

/** The tasks an event makes (core/generate.ts), as its editor and the palette change them. */

/** A new row: "Pack", an hour, the day before the event starts. */
export const newGenerator = (): Generator => ({ id: `g${uid()}`, name: "Pack", hours: 1, from: -1, to: -1, edge: "start" });

/**
 * Add a task to an event (a generator), keeping the ids of the ones it has. A plan from before generators had ids
 * names them by position; naming them now keeps each one's logged time and pins when another row goes.
 * Shared by the editor's rows and the palette's actions.
 */
export const addGenerator = (e: CalendarEvent, g: Generator = newGenerator()) => void (e.generates = [...withGenIds(e.generates), { ...g, id: g.id ?? `g${uid()}` }]);

/** A row of "Generates tasks": a task the event makes, and when. */
export interface GeneratorRow {
  /** what its tasks are called by: its id, else its place */
  tag: string;
  name: string;
  hours: number;
  /** on one day, so many before or after the start or the end; without it, `window` says when */
  day?: { days: number; edge: "start" | "end"; side: "before" | "after"; /** a number of days typed counts on (else back): from 0, "after end" counts on and "before start" back */ on: boolean };
  /** a longer window, or one that ends at the next occurrence, in words: it is edited in the events' text */
  window?: string;
  /** the day it lands on, for a one-off event (its end may be on a later day) */
  lands?: string;
}

export function generatorRows(e: CalendarEvent): GeneratorRow[] {
  return (e.generates ?? []).map((g, k) => {
    const row = { tag: genTag(g, k), name: g.name, hours: g.hours };
    if (g.until || g.from !== g.to) return { ...row, window: generatorWindowText(g) };
    const edge = g.edge ?? "start";
    return {
      ...row,
      day: { days: Math.abs(g.from), edge, side: g.from > 0 ? "after" : "before", on: g.from > 0 || (g.from === 0 && edge === "end") },
      ...(e.date && { lands: formatShort(addDays(e.date, g.from + (edge === "end" ? spanDays(e) : 0))) }),
    };
  });
}

function editGenerators(d: PlanInput, eventId: string, fn: (gens: Generator[]) => void) {
  const x = d.events.find((y) => y.id === eventId);
  if (!x) return;
  x.generates = withGenIds(x.generates);
  fn(x.generates);
  if (!x.generates.length) delete x.generates;
}
/** What the row in place `k` can be changed to. */
export type GeneratorChange = { name: string } | { hours: number } | { days: number; /** counted on, not back */ on: boolean } | { side: "before" | "after" } | { edge: "start" | "end" };

export const appendGenerator = (d: PlanInput, eventId: string) => editGenerators(d, eventId, (g) => void g.push(newGenerator()));
export const removeGenerator = (d: PlanInput, eventId: string, k: number) => editGenerators(d, eventId, (g) => void g.splice(k, 1));
/** The event makes no tasks any more. */
export const clearGenerators = (d: PlanInput, eventId: string) => void delete d.events.find((y) => y.id === eventId)?.generates;
export const changeGenerator = (d: PlanInput, eventId: string, k: number, to: GeneratorChange) =>
  editGenerators(d, eventId, (all) => {
    const x = all[k];
    if (!x) return;
    if ("name" in to) x.name = to.name;
    else if ("hours" in to) {
      x.hours = to.hours;
      delete x.min;
      delete x.max;
    } else if ("days" in to) x.from = x.to = (to.on ? to.days : -to.days) || 0;
    else if ("side" in to) x.from = x.to = (to.side === "after" ? 1 : -1) * Math.abs(x.from);
    else x.edge = to.edge;
  });
