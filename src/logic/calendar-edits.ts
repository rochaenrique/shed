import { weekdayIndex, type ISODate } from "@/core/dates";
import { toMinutes } from "@/core/events";
import { DEFAULT_ROUTINE } from "@/core/routines";
import { parseScheduleCommand } from "@/core/schedule-command";
import { applyEdit, describeEdit, moveDayProblem, previewEdits, type EditPreview, type ScheduleDay, type ScheduleEdit } from "@/core/schedule-edits";
import type { PlanInput } from "@/core/schema";
import { uid } from "./ids";

/** What is changed in the Calendar: typed, or picked on a day, an event or some days. Every change is shown (`previewOf`) before it is applied. */

export type { EditPreview, ScheduleEdit };

export function applyChanges(d: PlanInput, edits: ScheduleEdit[]) {
  for (const e of edits) applyEdit(d, e, uid);
}
/** What was done, for the line that says so. `inputs`: the plan before it. */
export const changesDone = (inputs: PlanInput, edits: ScheduleEdit[]): string => (edits.length === 1 ? describeEdit(inputs, edits[0]) : `${edits.length} changes`);
/** The changes one by one, the first `max` of them. */
export const changeLines = (inputs: PlanInput, edits: ScheduleEdit[], max: number): string[] => edits.slice(0, max).map((e) => describeEdit(inputs, e));
/** What they do to the free time and to the tasks events make. */
export const previewOf = (inputs: PlanInput, edits: ScheduleEdit[]): EditPreview => previewEdits(inputs, edits, uid).preview;

/** A change typed ("no class Dec 8"), with what it does; null while nothing is typed. */
export function readChange(text: string, inputs: PlanInput, today: ISODate): { ok: true; edits: ScheduleEdit[]; preview: EditPreview } | { ok: false; error: string } | null {
  if (!text.trim()) return null;
  const r = parseScheduleCommand(text, inputs, today);
  return r.ok ? { ...r, preview: previewOf(inputs, r.edits) } : r;
}
/** Changes to try, with one of the plan's own classes. */
export function changeExamples(inputs: PlanInput): string[] {
  const name = inputs.events.find((e) => e.project)?.project ?? inputs.events[0]?.title ?? "SO";
  return ["no class Dec 8", "away Dec 24 - 26", `${name} Fri is a 1h test`, "only 3h Dec 9-11", `${name} at home from Jan 12`, "exam Jan 20 Final"];
}

/** Why an occurrence can't go to a day, or null. `now`: the day it's on, which is no move. */
export const whyNotOn = (inputs: PlanInput, eventId: string, date: ISODate, now: ISODate, to: ISODate): string | null => (!to ? "Pick a day." : to === now ? null : moveDayProblem(inputs, eventId, date, to));

/** The hours an event usually takes, as a test in its place starts with. */
export const usualHours = (usual: { start: string; end: string }): number => (toMinutes(usual.end) > toMinutes(usual.start) ? (toMinutes(usual.end) - toMinutes(usual.start)) / 60 : 1);
/** This one becomes a test: from the usual start, `hours` long. */
export function testInstead(eventId: string, date: ISODate, start: string, t: { title: string; category: string; hours: number }): ScheduleEdit {
  const m = Math.min(24 * 60, toMinutes(start) + Math.round(t.hours * 60));
  const end = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { kind: "replace", eventId, date, title: t.title.trim(), category: t.category.trim(), start, end };
}
/** An event once; one that ends at or before its start ends the next day. */
export const eventOnce = (date: ISODate, title: string, start: string, end: string): ScheduleEdit => ({ kind: "event", date, start, end, ...(end <= start && { endDay: 1 }), title: title.trim(), category: "" });

/** The plan starts or ends on this day, whichever side of it it is. */
export const extendTo = (inputs: PlanInput, date: ISODate): ScheduleEdit => (date < inputs.horizon.start ? { kind: "horizon", start: date } : { kind: "horizon", end: date });

/** The routine a day follows, whose week "every Tue" changes. */
export const routineOfDay = (day: ScheduleDay): string => day.routine?.id ?? DEFAULT_ROUTINE;
/** Not that day but the routine from now on: every such weekday that follows it gets these hours. */
export const everyWeekday = (day: ScheduleDay, hours: number): ScheduleEdit => ({ kind: "routine-hours", routine: routineOfDay(day), weekday: weekdayIndex(day.date), hours });

/** When a marker's reminder shows: days before it. */
export const REMIND: { label: string; offsets: number[] }[] = [
  { label: "No reminder", offsets: [] },
  { label: "That day", offsets: [0] },
  { label: "The day before", offsets: [1] },
  { label: "3 days before", offsets: [3] },
  { label: "A week and a day before", offsets: [7, 1] },
];
/** Which of them a marker has (its place in the list), or its own days in words. */
export function reminderOf(inputs: PlanInput, markerId: string): { at: number; own?: string } {
  const offsets = inputs.reminders.find((x) => x.on === markerId)?.offsets ?? [];
  const at = REMIND.findIndex((r) => r.offsets.join() === offsets.join());
  return at < 0 ? { at, own: `${offsets.map((n) => `${n}d`).join(", ")} before` } : { at };
}

/** What is different on some days ("These days"): a routine they follow, no events of some kinds, another time for work. */
export interface DaysChange {
  label: string;
  /** a routine's id, "new" (with its name), or "" for as now */
  routine: string;
  newRoutine: string;
  /** the categories with no events */
  without: string[];
  time: "same" | "away" | "short";
  /** the hours of a short day */
  hours: number;
  /** a marker on the first day too */
  marker: boolean;
}
export function daysEdits(from: ISODate, to: ISODate, c: DaysChange): ScheduleEdit[] {
  const label = c.label.trim();
  const newName = c.newRoutine.trim();
  return [
    ...(c.routine === "new" && newName
      ? [{ kind: "follow-routine" as const, from, to, routine: "new", newName, ...(label && { label }) }]
      : c.routine && c.routine !== "new"
        ? [{ kind: "follow-routine" as const, from, to, routine: c.routine, ...(label && c.routine !== DEFAULT_ROUTINE && { label }) }]
        : []),
    ...(c.without.length ? [{ kind: "holiday" as const, from, to, categories: c.without, label }] : []),
    ...(c.time !== "same" ? [{ kind: "hours" as const, from, to, hours: c.time === "away" ? 0 : c.hours, label }] : []),
    ...(c.marker && label ? [{ kind: "marker" as const, date: from, title: label, markerKind: "holiday" as const }] : []),
  ];
}
