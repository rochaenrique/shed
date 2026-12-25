import type { ISODate } from "@/core/dates";
import { pickDayPrompts, pinOccurrence } from "@/core/repeat";
import type { PlanInput } from "@/core/schema";
import { pickTime, timePrompts } from "@/core/set-time";

/** Something whose time is picked later, asked for now. */
export interface PickAsk {
  workId: string;
  name: string;
  /** the days it can happen on */
  from: ISODate;
  to: ISODate;
  hours: number;
  /** the places still open, when there is more than one */
  places?: string[];
}

/** What asks for its time today: one-off tasks, and the occurrences of repeating ones. Null when nothing does. */
export function timesToPick(inputs: PlanInput, today: ISODate, done?: (id: string) => boolean): { once: PickAsk[]; repeating: PickAsk[] } | null {
  const repeating = pickDayPrompts(inputs, today);
  const once = timePrompts(inputs, today, done);
  if (!repeating.length && !once.length) return null;
  return { once: once.map(({ workId, name, from, to, hours, places }) => ({ workId, name, from, to, hours, places: places.length > 1 ? places : undefined })), repeating };
}

/** A one-off task's time picked, and its place when that was open too. On today, the rest of today is planned around it from now. */
export function pickOnce(d: PlanInput, workId: string, date: ISODate, start: string, place: string | undefined, today: ISODate) {
  pickTime(d, workId, date, start, place);
  if (date === today) d.replanFrom = today;
}
/** An occurrence's time picked. */
export const pickOccurrence = (d: PlanInput, p: PickAsk, date: ISODate, start: string) => pinOccurrence(d, p.workId, date, start, p.hours);
