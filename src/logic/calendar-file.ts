import type { ISODate } from "@/core/dates";
import { DEFAULT_ICS, icsUntil, planToIcs, type IcsOptions } from "@/core/ics";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";

/** The plan for another calendar, as an .ics file (core/ics.ts). */

export type CalendarOptions = IcsOptions;
/** What is sent when nothing was chosen. */
export const CALENDAR_DEFAULTS: CalendarOptions = DEFAULT_ICS;

/** The first day sent: today, when asked and the plan is under way; else the plan's first. */
export const calendarFrom = (horizon: PlanInput["horizon"], fromToday: boolean, today: ISODate): ISODate => (fromToday && today > horizon.start && today <= horizon.end ? today : horizon.start);
/** The last day sent. */
export const calendarUntil = (inputs: PlanInput, today: ISODate) => icsUntil(inputs, today);

export const calendarFile = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], opts: CalendarOptions, from: ISODate) => ({
  name: `${inputs.name || "plan"}.ics`,
  text: planToIcs(inputs, sched, log, { ...opts, from }),
});
