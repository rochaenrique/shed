import { addDays, todayISO, weekdayIndex, type ISODate } from "@/core/dates";
import { layDay } from "@/core/events";
import { eventProject } from "@/core/project-link";
import { ensureProject, findProject, isProject } from "@/core/projects";
import { addWeekdayReminder, weekdayReminders } from "@/core/reminders";
import type { CalendarEvent, PlanInput, Work } from "@/core/schema";
import { dayRanges } from "@/core/week-grid";
import { categoryColor, ruleColor } from "./colors";
import { putInCycle } from "./cycles";
import { PALETTE, uid } from "./ids";
import { sharedHere, type Belongs } from "./routines";
import { editEvent } from "./setup-events";
import { CELLS, paintWeek } from "./typical-week";

/** The Weekly routine: what repeats every week on one grid, and what its drags and its editors change. */

// the grid: 06:00 to 24:00 in half hours (free time before 06:00 still counts; it just isn't drawn)
export const FIRST = 6 * 60;
export const LAST = 24 * 60;
export const STEP = 30;
export const ROWS = (LAST - FIRST) / STEP;

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** "09:30" for a minute of the day. */
export const clockText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** A range of the grid, days `d0`–`d1` and rows `r0`–`r1`, both ends in it, in any order. */
export interface GridRange {
  d0: number;
  d1: number;
  r0: number;
  r1: number;
}

// ───────────── what the grid shows ─────────────

/** An event's block on a day. */
export interface RoutineBlock {
  event: CalendarEvent;
  /** minutes of the day */
  start: number;
  end: number;
  color: string;
  /** a routine over a fixed event of that day */
  over: boolean;
  /** every routine shares it, on another routine's grid */
  shared: boolean;
  /** its side-by-side place among the day's `lanes` */
  lane: number;
  /** what the hover says */
  hover: string;
}
/** One that follows others, where the day puts it (`after` one of them, or at its own time). */
export type FollowerBlock = Omit<RoutineBlock, "lane"> & { after: boolean };

const SHARED_NOTE = " · shared by every routine (its editor can leave it out here)";
// a marker takes no lane and no width: just its flag
const solid = (e: CalendarEvent) => !e.flex && !e.marker;
/** By the plan's rules, else its project's, else its category's. */
const colorIn = (inputs: PlanInput, e: CalendarEvent) => ruleColor(inputs.colorRules, e) ?? (e.project ? findProject(inputs.work, e.project)?.color : undefined) ?? categoryColor(e.category);

/**
 * The events drawn at a time of the week. One that follows others has no time of its own: it's drawn after what it
 * follows. "Every N days" ones move through the week: drawn on every day, dashed, with how often. A cycle's times
 * aren't any weekday's: they're listed under the week (cycle-editor.tsx).
 */
export const repeatingEvents = (inputs: PlanInput) => inputs.events.filter((e) => (e.weekdays?.length || e.everyDays) && e.date === undefined && !e.follows && !(e.cycle && e.everyDays));

/** One day of the grid. `repeating`: `repeatingEvents`, the same for each day. */
export function routineDay(inputs: PlanInput, repeating: CalendarEvent[], day: number, belongs?: Belongs) {
  // side-by-side lanes for overlapping times in a day
  const list = repeating.filter((e) => e.everyDays || e.weekdays!.includes(day)).sort((a, b) => a.start.localeCompare(b.start));
  const ends: number[] = [];
  const lane = new Map<string, number>();
  // routines don't take a lane: they are drawn over the fixed events
  for (const e of list.filter(solid)) {
    let i = ends.findIndex((x) => x <= toMin(e.start));
    if (i < 0) i = ends.length;
    ends[i] = toMin(e.end);
    lane.set(e.id, i);
  }
  // the week is a pattern: its commutes come from the weekly events alone (no date ranges, holidays or one-off changes)
  const date = repDate(inputs, day);
  const laid = layDay(patternOf(inputs, date), date);
  // routines that follow others land where the day puts them (after a ride, or at their own time)
  const followers = laid.all.flatMap((o): FollowerBlock[] => {
    const event = o.cancelled ? undefined : inputs.events.find((e) => e.id === o.eventId);
    if (!event?.follows) return [];
    const shared = sharedHere(belongs, event.id);
    return [
      {
        event,
        start: o.start,
        end: o.end,
        color: colorIn(inputs, event),
        // aside only over a fixed event, like the other routines
        over: list.some((x) => solid(x) && toMin(x.start) < o.end && toMin(x.end) > o.start),
        shared,
        after: !!o.followsTitle,
        hover: `${event.title} ${clockText(o.start)}–${clockText(o.end)} · ${o.followsTitle ? `after ${o.followsTitle}` : `its own time (no ${event.follows.match} this day)`}${shared ? SHARED_NOTE : ""}`,
      },
    ];
  });
  const blocks = list.flatMap((event): RoutineBlock[] => {
    const [start, end] = [toMin(event.start), toMin(event.end)];
    if (start >= LAST || end < FIRST || (end === FIRST && start < FIRST)) return [];
    const shared = sharedHere(belongs, event.id);
    return [
      {
        event,
        start,
        end,
        color: colorIn(inputs, event),
        over: !!event.flex && list.some((x) => solid(x) && x.id !== event.id && toMin(x.start) < end && toMin(x.end) > start),
        shared,
        lane: lane.get(event.id) ?? 0,
        hover: blockHover(event, shared),
      },
    ];
  });
  return { date, commutes: laid.commutes, followers, blocks, lanes: Math.max(1, ends.length) };
}

function blockHover(e: CalendarEvent, shared: boolean): string {
  const more = `${e.kind ? ` · ${e.kind}` : ""}${e.place ? ` · ${e.place}` : ""}`;
  if (e.marker) return `${e.title} ${e.start}–${e.end} · marker${more}`;
  return `${e.title} ${e.start}–${e.end}${e.everyDays ? ` · every ${e.everyDays} days, so not on each of these` : ""}${e.flex ? ` · flexible (−${e.flex.earlier}m / +${e.flex.later}m)` : ""}${more}${shared ? SHARED_NOTE : ""}`;
}

/** Any date with this weekday (from today), to lay the weekly pattern on. */
function repDate(inputs: PlanInput, weekday: number): ISODate {
  const from = todayISO() > inputs.horizon.start ? todayISO() : inputs.horizon.start;
  return addDays(from, (weekday - weekdayIndex(from) + 7) % 7);
}

/** The plan reduced to its weekly pattern on one date: every repeating event, every week. */
function patternOf(inputs: PlanInput, date: string): PlanInput {
  return {
    ...inputs,
    horizon: { start: date, end: date },
    events: inputs.events.filter((e) => e.date === undefined).map(({ from: _f, to: _t, ...e }) => (void _f, void _t, e)),
    eventChanges: [],
    holidays: [],
  };
}

/** What the background shades of a day, in cells: the work window, or ("off") the time outside it. */
export const shadedCells = (day: string, shade: "off" | "window") => (shade === "window" ? dayRanges(day) : outside(dayRanges(day)));

/** The cells of a day (48 half hours) outside the given ranges: the time that isn't for work. */
function outside(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < CELLS) out.push([at, CELLS]);
  return out;
}

/** The words Find looks for in an event. */
export const eventWords = (inputs: PlanInput, e: CalendarEvent) => [e.title, e.category, e.kind, e.place, eventProject(inputs, e)?.name];

/** The reminders on a weekday (the old daily checklist). */
export const remindersOnWeekday = (work: Work[], day: number) =>
  weekdayReminders(work)
    .filter((c) => c.repeat!.weekdays!.includes(day))
    .map((c) => ({ id: c.id, name: c.name, minutes: c.reminder?.minutes }));

/** The names a new time's project can be picked from. */
export const projectNames = (work: Work[]) => work.filter((w) => isProject(work, w)).map((w) => w.name);
/** The category of a project's new time: as its other times. */
export const categoryLike = (events: CalendarEvent[], project: string) => events.find((e) => e.project === project)?.category ?? "class";

/** How an event repeats, as its editor asks. */
export type Repeats = "weekdays" | "every" | "cycle";
export const repeatsHow = (e: CalendarEvent): Repeats => (e.everyDays ? (e.cycle ? "cycle" : "every") : "weekdays");

// ───────────── edits ─────────────

const rowsOf = (r: GridRange) => (r.r0 <= r.r1 ? [r.r0, r.r1] : [r.r1, r.r0]);

/** Free time painted (or erased) over a range of the grid. */
export function paintFree(d: PlanInput, r: GridRange, free: boolean) {
  const [a, b] = rowsOf(r);
  paintWeek(d, { d0: r.d0, d1: r.d1, c0: (FIRST + a * STEP) / 30, c1: (FIRST + b * STEP) / 30 }, free);
}

/** The time marked by a range: on its first day; a click without moving makes a 1-hour slot. */
export function markedTime(r: GridRange) {
  const [a, b] = rowsOf(r);
  const start = FIRST + a * STEP;
  const end = b > a ? FIRST + (b + 1) * STEP : Math.min(LAST, start + 60);
  return { day: r.d0, start: clockText(start), end: clockText(end) };
}

/** A new time of the week, as typed. */
export interface NewWeeklyTime {
  /** the event's title, or its project */
  name: string;
  /** a recurring time in the project called `name` (made when it's new); else an event that only takes its time */
  inProject: boolean;
  day: number;
  start: string;
  end: string;
  category: string;
  kind: string;
  place: string;
}
export function addWeeklyTime(d: PlanInput, id: string, t: NewWeeklyTime) {
  if (t.inProject) ensureProject(d, t.name, uid, PALETTE);
  d.events.push({
    id,
    title: t.name,
    category: t.category.trim(),
    weekdays: [t.day],
    start: t.start,
    end: t.end,
    ...(t.inProject && { project: t.name }),
    ...(t.inProject && t.kind.trim() && { kind: t.kind.trim() }),
    ...(t.place.trim() && { place: t.place.trim() }),
  });
}

/** Fields of an event, on every week (undefined: none). */
export const changeEvent = (d: PlanInput, id: string, patch: Partial<CalendarEvent>) =>
  editEvent(d, id, (x) => {
    for (const k of Object.keys(patch) as (keyof CalendarEvent)[]) {
      if (patch[k] === undefined) delete x[k];
      else Object.assign(x, { [k]: patch[k] });
    }
  });

/** The event drawn as a small flag, or as a block again. */
export const toggleFlag = (d: PlanInput, id: string) => editEvent(d, id, (x) => void (x.marker = x.marker ? undefined : true));

/** On weekdays (Mon–Fri to start with), every N days (2 to start with), or as day 1 of a new cycle. */
export function setRepeats(d: PlanInput, inputs: PlanInput, id: string, how: Repeats) {
  if (how === "cycle") return putInCycle(d, inputs, id);
  editEvent(d, id, (x) => {
    delete x.cycle;
    if (how === "every") {
      x.everyDays ??= 2;
      delete x.weekdays;
    } else {
      delete x.everyDays;
      delete x.anchor;
      x.weekdays = [0, 1, 2, 3, 4];
    }
  });
}

/** A reminder of 5 minutes on that weekday, to name. */
export const addDayReminder = (d: PlanInput, id: string, day: number) => void addWeekdayReminder(d, id, "New reminder", [day], 5);
