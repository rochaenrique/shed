import { categoryColor } from "@/core/categories";
import { dayRule, ruleColor, type Colourable } from "@/core/color-rules";
import { addDays, formatShort, weekdayIndex, WEEKDAY_SHORT, weekStart, type ISODate } from "@/core/dates";
import { usualTime } from "@/core/events";
import { farMonthHours } from "@/core/far-view";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { findProject } from "@/core/projects";
import { DEFAULT_ROUTINE, rangeOverlaps, routineList } from "@/core/routines";
import type { Schedule } from "@/core/schedule";
import { scheduleBase, scheduleDays, type DayOccurrence, type ScheduleBase, type ScheduleDay } from "@/core/schedule-edits";
import type { ColorRule, PlanInput } from "@/core/schema";
import { routineColor } from "./routines";

/** The Calendar (schedule-view.tsx draws it): the days as they really fall. What is changed there is in calendar-edits.ts. */

export type { DayOccurrence, ScheduleDay };

/** "Tue Dec 8" */
export const longDay = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
export const hoursText = (h: number) => `${+h.toFixed(2)}h`;

/** What the calendar shows: whole weeks, one more on each side of the plan. */
export const calendarSpan = (inputs: PlanInput): [ISODate, ISODate] => [weekStart(addDays(inputs.horizon.start, -7)), addDays(weekStart(inputs.horizon.end), 13)];

/** What was ticked: a reminder counted from when it's done takes its minutes off the days that follow from it. */
export const calendarTicks = (log: LogEntry[] | undefined) => log && viewLog(log).ticks;
/** The hours of every day and the classes' topics, worked out once for however many days are asked for after. */
export const calendarBase = (inputs: PlanInput, ticks: Set<string> | undefined, today: ISODate, from: ISODate, to: ISODate): ScheduleBase => scheduleBase({ ...inputs, ticks, now: { date: today, minute: 0 } }, from, to);
/** The weeks that start on these Mondays. */
export const calendarWeeks = (inputs: PlanInput, mondays: ISODate[], base: ScheduleBase): ScheduleDay[][] => mondays.map((m) => scheduleDays(inputs, m, addDays(m, 6), base));
export const calendarDay = (inputs: PlanInput, date: ISODate, base: ScheduleBase): ScheduleDay => scheduleDays(inputs, date, date, base)[0];
/** Every day there is, for a search. */
export const wholeCalendar = (inputs: PlanInput): ScheduleDay[] => scheduleDays(inputs, ...calendarSpan(inputs));

/** The hours planned in a month planned by week; null for one with days of its own. */
export const farHoursIn = (sched: Schedule | null, date: ISODate): number | null => farMonthHours(sched, date);

/** An event's colour: a colour rule wins over the project's and the category's. */
export const occurrenceColor = (inputs: PlanInput, o: Colourable & { category: string; project: string | null }): string => ruleColor(inputs.colorRules, o) ?? (o.project ? findProject(inputs.work, o.project)?.color : undefined) ?? categoryColor(o.category);

/** The colour rule of a day: the first that matches an event that happens on it, or a marker. */
export const ruleOfDay = (rules: ColorRule[] | undefined, day: ScheduleDay): ColorRule | undefined =>
  dayRule(rules, [...day.occurrences.filter((o) => o.status !== "cancelled" && o.status !== "holiday" && !o.movedTo), ...day.markers]);

/** The routine a day follows, as a band (`start`: its name goes here, where the band or a week begins); null for Default. */
export function routineBand(inputs: PlanInput, { date, routine: r }: ScheduleDay): { name: string; color: string; start: boolean } | null {
  if (r && r.id !== DEFAULT_ROUTINE) return { name: r.name, color: r.id ? routineColor(inputs, r.id) : "#64748b", start: !r.range || r.range.from === date || weekdayIndex(date) === 0 };
  return r?.unresolved ? { name: "Overlap: pick one", color: "#f87171", start: true } : null;
}

/** An event of a day in one line: its time, what it is, where, and where it went. */
export const occurrenceText = (o: DayOccurrence): string =>
  `${o.title} ${o.time}${o.kind ? ` · ${o.kind}` : ""}${o.topic ? ` · ${o.topic}` : ""}${o.place ? ` · ${o.place}` : ""}${o.movedTo ? ` · moved to ${longDay(o.movedTo)}` : o.movedFrom ? ` · moved here from ${longDay(o.movedFrom)}` : ""}`;

/** A known change of a day's time: "3h", "10:00-12:00", "+1h", "×0.5". */
export const exceptionText = (x: ScheduleDay["exceptions"][number]): string => (x.op === "set" ? hoursText(x.value) : x.op === "windows" ? (x.windows ?? []).join(", ") : x.op === "add" ? `+${hoursText(x.value)}` : `×${x.value}`);

/** The routines' date ranges that overlap on this day, decided or not. */
export const overlapsOn = (inputs: PlanInput, date: ISODate) => rangeOverlaps(inputs).filter((o) => date >= o.from && date <= o.to);
/** The routines some days can follow, Default first. */
export const routineChoices = (inputs: PlanInput): { id: string; name: string }[] => routineList(inputs).map(({ id, name }) => ({ id, name }));

/** One event on one day, as Selection says it; null when it isn't on that day any more. */
export function occurrenceOn(inputs: PlanInput, day: ScheduleDay | undefined, eventId: string) {
  const o = day?.occurrences.find((x) => x.eventId === eventId);
  const ev = inputs.events.find((e) => e.id === eventId);
  if (!o || !ev || !day) return null;
  // its usual day: where its change and its tasks are kept when it was moved here
  const usualDay = o.across?.on ?? o.movedFrom ?? day.date;
  const isIts = (id: string) => id.startsWith(`${eventId}@${usualDay}#`);
  const holiday = day.holidays.find((h) => h.categories.some((c) => c.toLowerCase() === o.category.toLowerCase()));
  return {
    o,
    ev,
    holiday,
    about: [o.project && `Project ${o.project}`, o.kind, o.topic, o.place, o.repeating ? `every ${WEEKDAY_SHORT[weekdayIndex(usualDay)]}` : "once"].filter(Boolean).join(" · "),
    status:
      o.status === "normal"
        ? null
        : o.status === "holiday"
          ? `Cancelled by the holiday “${holiday?.label || holiday?.categories.join(", ")}”.`
          : o.movedTo
            ? `Moved to ${longDay(o.movedTo)}.`
            : o.status === "cancelled"
              ? "Cancelled this day."
              : o.status === "replaced"
                ? `Replaced: usually ${o.usual.title} ${usualTime(ev)}.`
                : o.movedFrom
                  ? `Moved here from ${longDay(o.movedFrom)}${o.start === o.usual.start && o.end === o.usual.end ? "" : `: usually ${usualTime(ev)}`}.`
                  : `Moved: usually ${usualTime(ev)}.`,
    /** the tasks it makes, and those removed one by one, by their ids */
    tasks: generatedWork(inputs).filter((w) => isIts(w.id)),
    removed: (inputs.dismissed ?? []).filter(isIts),
  };
}
