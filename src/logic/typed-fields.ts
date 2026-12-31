import { readFieldRef, refOf, refText, setDay, type RefInput } from "@/core/date-ref";
import { formatShort, todayISO, type ISODate } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { hitRef, type EventPlan, type Hit } from "@/core/event-query";
import { deadlineTimeOf } from "@/core/markers";
import { quickDates, quickTimes, readDateText, readTime, type Quick } from "@/core/quick-time";
import { refChoices, type RefChoice } from "@/core/ref-choices";
import type { DateRef, PlanInput, Work } from "@/core/schema";

/** What a time or date field reads of what is typed in it, and what it offers to pick. */

export type { Quick };

/** A time typed ("2pm", "in 45m", "9:00 + 45m"), or null while it isn't one. `now`: minutes since midnight. */
export const typedTime = (text: string, now: number): string | null => readTime(text, now);
/** Times to pick at once: now, in 1 hour… */
export const timePicks = (now: number, step: number): Quick<string>[] => quickTimes(now, step);
/** Days to pick at once: today, next week… `due`: for a deadline ("next week" is its Sunday). */
export const dayPicks = (today: ISODate, due: boolean): Quick<ISODate>[] => quickDates(today, due);

/** The task and field a date belongs to. */
export interface DateOf {
  id: string;
  field: "deadline" | "start";
}

/**
 * A day that may also follow another dated thing (core/date-ref.ts): type "the day before Exam", "Essay + 1 week",
 * "end of Thesis". `onPick` gets the day and, for one that follows, the reference to keep (undefined for a plain
 * day, which stops following).
 */
export interface DateRefs {
  /** the markers, events and tasks it may point at */
  input: RefInput;
  /** what the field holds now, if it follows something */
  value?: DateRef;
  /** the task and field it belongs to: a reference that would come back to it (a circle) is refused */
  work?: DateOf;
  /** the event "this event" means, where one is open */
  self?: { id: string; on?: ISODate };
  /** the field keeps a plain day: what is named only fills in its date, and it won't follow it */
  fillsOnly?: true;
  /** a deadline's time of day now, shown after its day */
  time?: string;
  /** `time`: a deadline's, typed ("fri 18:00") or that of what it follows; none: the whole day */
  onPick: (date: ISODate, ref: DateRef | undefined, time?: string) => void;
}

/**
 * What a task's deadline or start field needs to take a date that follows another (date-ref.ts): the things it
 * may point at, what it follows now, and the one edit that sets the day and the reference together.
 */
export function taskDayRefs(inputs: PlanInput, w: Work, field: "deadline" | "start", set: (fn: (x: Work) => void) => void): DateRefs {
  return { input: inputs, value: refOf(w, field), work: { id: w.id, field }, onPick: (date, ref, time) => set((x) => setDay(x, field, date, ref, x.repeat ? undefined : time)), ...(field === "deadline" && w.deadline && { time: deadlineTimeOf({ ...inputs, now: { date: todayISO() } }, w) }) };
}

/** For a day that can't follow another (an event's, a marker's, a change's): naming something fills in its date. */
export const fillsDay = (inputs: PlanInput, set: (date: ISODate) => void): DateRefs => ({ input: inputs, fillsOnly: true, onPick: (date) => set(date) });

/** What a typed day comes to. */
export interface TypedDay {
  /** null: not a day (yet) */
  date: ISODate | null;
  /** the thing it follows */
  ref?: DateRef;
  time?: string;
  /** what the field says under the box: what Enter sets, or why it can't */
  says: string;
  /** it can't be read, and more typing won't help */
  bad: boolean;
}

/** A plain day typed: "tomorrow", "fri", "dec 20". */
export function readDay(text: string, today: ISODate, due: boolean): TypedDay {
  const date = readDateText(text, today, due);
  return { date, says: date ? `Enter: ${formatShort(date)}` : "Not a day yet", bad: false };
}

/** A day typed that may also follow another date; the plain readings are the same. */
export function readFollowingDay(text: string, ctx: { input: RefInput; today: ISODate; self?: DateRefs["self"]; due: boolean }, work: DateOf | undefined): TypedDay {
  const read = readFieldRef(text, ctx, work);
  if (!read.ok) return { date: null, says: read.error, bad: read.error !== "Not a day yet." };
  const { date, ref, time } = read;
  if (!date) return { date: null, ref, time, says: "Not a day yet", bad: false };
  const day = withTime(formatShort(date), time);
  return { date, ref, time, says: `Enter: ${ref ? `= ${day} · ${refText(ref, ctx.input)}` : day}`, bad: false };
}

/** What a day could follow, by the words typed; before any, what comes next (ref-choices.ts, as in the palette). */
export const dayNames = (text: string, ctx: { input: RefInput; today: ISODate; field: "deadline" | "start"; ids?: string[] }): RefChoice[] => refChoices(text, ctx, 5).list;

/** The plan, when what a date field was given holds its events: it can then list them to follow one. */
export const eventsToFollow = (input: RefInput): EventPlan | null => ("horizon" in input && "eventChanges" in input ? (input as EventPlan) : null);
/** What to keep to follow an event or marker picked from that list. */
export const followHit = (h: Hit, plan: EventPlan): DateRef => hitRef(h, plan);
