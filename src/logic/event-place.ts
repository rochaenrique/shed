import { setDay } from "@/core/date-ref";
import { hitRef, type Hit } from "@/core/event-query";
import type { PlanInput } from "@/core/schema";

export type { Hit };

/**
 * Where an event is shown: a repeating one (a class, a meal, a routine) where it's defined, the Weekly routine; a
 * one-off one, or one changed on that date (moved, cancelled, replaced), on its date in the Calendar, where
 * "Edit every week →" leads there.
 */
export function eventPlace(inputs: PlanInput, eventId: string, date: string | null): "routine" | "calendar" {
  const ev = inputs.events.find((e) => e.id === eventId);
  const changed = !!date && inputs.eventChanges.some((c) => c.eventId === eventId && (c.date === date || (c.day === date && !c.cancel)));
  return ev && (ev.weekdays?.length || ev.everyDays || ev.follows) && !ev.date && !changed ? "routine" : "calendar";
}

/** A task's deadline or start on the day of an event or marker, which it follows from then on. */
export function followHit(d: PlanInput, workId: string, field: "deadline" | "start", h: Hit) {
  const w = d.work.find((x) => x.id === workId);
  if (w) setDay(w, field, h.date, hitRef(h, d));
}
