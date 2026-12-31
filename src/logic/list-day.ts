import { dateRange, formatShort, inRange, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { clearDayKind, hasListDays, isListDay, kindOn, setDayKind, setOver } from "@/core/day-kind";
import { eventTakes, offeredHours } from "@/core/compile";
import { bestFirst, dayRows, dayTasks, dueToday, extraTasks, LIST_SORTS, offers, untilNext, type Offer, moveRow, shortest, whyFirst, type DayList, type DayTask, type ListSort } from "@/core/list-day";
import { entry, removeEntries, viewLog, workedOn, type LogEntry } from "@/core/log";
import { fmtH, fmtLogged, type Schedule, type ScheduleDay } from "@/core/schedule";
import type { DayKind, PlanInput } from "@/core/schema";
import { parseHours } from "@/core/text-format";
import { projectOf } from "@/core/projects";
import { pathText, projectPath } from "@/core/task-path";
import { generatedWork } from "@/core/generate";
import { inherited } from "@/core/work";
import { createListeners, kept, onChangedOutside } from "./device";
import { uid } from "./ids";
import { toggleDone } from "./log-edits";
import type { AskFor } from "./questions";
import type { Update } from "./session";
import type { CheckingIn } from "./today-checkins";
import { occurrenceOn } from "./today-rows";

/**
 * A List day in the app (docs/list-days-plan.md): switching days, what the list in Today shows, and what its buttons
 * do. The order and the reasons are core/list-day.ts. Nothing here says a clock time but those of set tasks and deadlines.
 */

export { bestFirst, hasListDays, isListDay, LIST_SORTS, type DayList, type DayTask, type ListSort };

// ---- which days a command is on

let [shownDay, pickedDays]: [ISODate | null, ISODate[]] = [null, []];
/** Today says which day it shows; the Calendar, which days are selected in it (none: it lets go). */
export const setShownDay = (d: ISODate | null) => void (shownDay = d);
export const setPickedDays = (d: ISODate[]) => void (pickedDays = d);
export const daysFrom = dateRange;
/** The days a command is on: those selected in the Calendar, else the one Today shows, else today; only the plan's, from today on. */
export function daysOn(inputs: PlanInput, today: ISODate): ISODate[] {
  const ok = (d: ISODate) => inRange(d, inputs.horizon.start, inputs.horizon.end) && d >= today;
  const picked = pickedDays.filter(ok);
  return picked.length ? picked : [shownDay && ok(shownDay) ? shownDay : today].filter(ok);
}

// ---- the kind of a day

export interface Switching {
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
  update: Update;
  resolve: () => void;
  ask: AskFor;
  today: ISODate;
  /** minutes since midnight */
  now: number;
  /** hours on the timer today, not logged yet: done, like those logged */
  onTimer?: number;
}

const dayName = (d: ISODate, today: ISODate) => (d === today ? "today" : `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`);
export const kindName = (k: DayKind) => (k === "list" ? "List day" : "Timeline day");
/** The days, in words: "today", "Thu 24 Dec", "5 days". */
export const daysName = (dates: ISODate[], today: ISODate) => (dates.length === 1 ? dayName(dates[0], today) : `${dates.length} days`);

/** Really worked on a day so far. */
export const workedHours = (log: LogEntry[], date: ISODate) => workedOn(viewLog(log)).get(date) ?? 0;

/** What the day's week gives it, before what its events are said to take; null when that's what it has. A List day whose hours were typed can go back to it. */
export function hoursByWeek(inputs: PlanInput, date: ISODate): number | null {
  const k = kindOn(inputs, date);
  return k.kind === "list" && k.hours !== undefined ? Math.max(0, offeredHours(inputs, date) - eventTakes(inputs, date)) : null;
}
/** List days with their hours from their week again: they follow it, and its events. */
export function followWeek(p: Pick<Switching, "inputs" | "update" | "resolve" | "today">, all: ISODate[]) {
  const dates = all.filter((x) => hoursByWeek(p.inputs, x) !== null);
  if (dates.length) changeDays(p, dates, (d) => setDayKind(d, dates, "list", () => undefined, uid));
}

/** The hours a day is offered when it becomes a List day; for today, what's left of them from now. */
export function hoursToOffer(p: Pick<Switching, "inputs" | "sched" | "log" | "today" | "now" | "onTimer">, date: ISODate): number {
  const k = kindOn(p.inputs, date);
  const worked = date === p.today ? workedHours(p.log, date) + (p.onTimer ?? 0) : 0;
  const of = (k.kind === "list" ? k.hours : undefined) ?? offeredHours(p.inputs, date);
  const left = Math.max(0, of - worked);
  if (date !== p.today || k.kind === "list") return Math.floor(left * 4 + 1e-6) / 4;
  // the free time still ahead, on a day that had clock times
  const day = p.sched?.days.find((d) => d.date === date);
  const ahead = day ? day.windows.reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, p.now)), 0) / 60 : left;
  // (an event that takes time from a List day takes it from what is said here: its time isn't gone already)
  return Math.floor(Math.min(left, ahead + eventTakes(p.inputs, date)) * 4 + 1e-6) / 4;
}

function changeDays(p: Pick<Switching, "update" | "resolve" | "today">, dates: ISODate[], change: (d: PlanInput) => void) {
  p.update((d) => {
    change(d);
    if (dates.includes(p.today)) d.replanFrom = p.today;
  });
  if (dates.includes(p.today)) p.resolve();
}

/** Days get these hours, as List days. Today's are from now on: what's worked already comes on top. */
export function giveDayHours(p: Pick<Switching, "log" | "update" | "resolve" | "today" | "onTimer">, dates: ISODate[], hours: number) {
  changeDays(p, dates, (d) => setDayKind(d, dates, "list", (x) => hours + (x === p.today ? workedHours(p.log, x) + (p.onTimer ?? 0) : 0), uid));
}

/** Asks for the hours, then the days are List days. Several days each keep their own when none is typed. False: cancelled. */
export async function makeListDays(p: Switching, dates: ISODate[]): Promise<boolean> {
  if (!dates.length) return false;
  const one = dates.length === 1;
  const isToday = one && dates[0] === p.today;
  const worked = isToday ? workedHours(p.log, p.today) + (p.onTimer ?? 0) : 0;
  const offer = one ? hoursToOffer(p, dates[0]) : null;
  // the number offered is what the day has by itself: kept, the day goes on following its week
  const asWeek = one && offer !== null && (!isListDay(p.inputs, dates[0]) || kindOn(p.inputs, dates[0]).hours === undefined) && Math.abs(offer - Math.max(0, offeredHours(p.inputs, dates[0]) - worked)) < 0.25;
  const takes = one ? eventTakes(p.inputs, dates[0]) : 0;
  const a = await p.ask({
    title: isToday ? "How long will you work today, from now?" : one ? `Hours for ${dayName(dates[0], p.today)}` : `Hours a day, for ${dates.length} days`,
    hint: [
      isToday && worked > 0 && `${fmtLogged(worked)} is done already; this is what's left.`,
      one
        ? `${asWeek ? "Your work hours that day less its events; left as it is, it follows them when they change." : "About how many hours."}${takes > 0.01 ? ` ${fmtLogged(takes)} of it goes to events that say what they take.` : ""} The day gets an ordered list of tasks, with no clock times.`
        : "One number for all of them, or empty: each has your work hours that day less its events. They get an ordered list of tasks, with no clock times.",
    ]
      .filter(Boolean)
      .join(" "),
    fields: [{ label: "Hours", value: offer === null ? "" : fmtH(offer), placeholder: one ? "as your week has it" : "each its own" }],
    check: ([v]) => (!v.trim() ? null : hoursTyped(v) === null ? "A length: 3h, 2h30, 90m." : null),
    ok: "Make it a list",
  });
  if (!a) return false;
  const h = hoursTyped(a[0]);
  // several with no number: those that are List days already keep theirs
  if (h === null || (asWeek && Math.abs(h - offer!) < 0.01)) changeDays(p, dates, (d) => setDayKind(d, dates, "list", (x) => (!one && isListDay(p.inputs, x) ? kindOn(p.inputs, x).hours : undefined), uid));
  else giveDayHours(p, dates, h);
  return true;
}
/** "3", "3h", "2h30", "90m" as hours, 0 to 24; null when it's none of them. */
export function hoursTyped(raw: string): number | null {
  const h = parseHours(raw.trim());
  return h === null || !Number.isFinite(h) || h < 0 || h > 24 ? null : h;
}

/** Back to clock times. What was logged stays, and the hours are kept for the next time. */
export const makeTimelineDays = (p: Pick<Switching, "inputs" | "update" | "resolve" | "today">, all: ISODate[]) => {
  const dates = all.filter((x) => isListDay(p.inputs, x));
  if (dates.length) changeDays(p, dates, (d) => setDayKind(d, dates, "timeline", undefined, uid));
};
/** As their routine, or the plan, has them. */
export const daysAsUsual = (p: Pick<Switching, "inputs" | "update" | "resolve" | "today">, all: ISODate[]) => {
  const dates = all.filter((x) => kindOn(p.inputs, x).by === "day");
  if (dates.length) changeDays(p, dates, (d) => clearDayKind(d, dates, uid));
};
/** Whether some of the days were switched by hand. */
export const switchedByHand = (inputs: PlanInput, dates: ISODate[]) => dates.some((d) => kindOn(inputs, d).by === "day");
/** Every day the plan has is that kind, unless its routine or you say otherwise. */
export function setUsualKind(d: PlanInput, kind: DayKind) {
  if (kind === "list") d.dayKind = "list";
  else delete d.dayKind;
}

// ---- the sort, kept on this device

const SORT_KEY = "shed.listSort";
const sorts = createListeners();
export const onListSort = (l: () => void) => {
  const [a, b] = [sorts.subscribe(l), onChangedOutside((k) => k === SORT_KEY && l())];
  return () => {
    a();
    b();
  };
};
export function listSort(): ListSort {
  try {
    const v = kept.get(SORT_KEY);
    return LIST_SORTS.some((s) => s.id === v) ? (v as ListSort) : "best";
  } catch {
    return "best";
  }
}
export function setListSort(s: ListSort) {
  try {
    if (s === "best") kept.remove(SORT_KEY);
    else kept.set(SORT_KEY, s);
  } catch {
    // no storage: it stays as it was
  }
  sorts.changed();
}

// ---- what the list shows

export interface Worked {
  /** the entries it is made of */
  ids: string[];
  workId: string;
  name: string;
  hours: number;
  /** the whole task is finished */
  finished: boolean;
}

export interface ListView extends DayList {
  /** really worked, each minute once */
  worked: number;
  /** left of the day's hours, before the odd minutes are rounded */
  left: number;
  /** the day's hours: those you typed, else what its week gives */
  of: number;
  /** what's planned of those left, when the buffer keeps the rest free */
  buffered?: number;
  /** what keeps it: the buffer, else the minutes of reminders */
  keeps?: "buffer" | "reminders";
  /** planned (and worked) beyond the hours */
  over: number;
  /** what was done that day, per task */
  did: Worked[];
  /** nothing left to do of the day's part */
  allDone: boolean;
  /** what could come next then */
  extra: DayTask[];
  /** what each waits for, by name, for the waiting ones */
  waitsFor: Map<string, string[]>;
}

/** Time the timer has that isn't logged yet (logic/timer.ts): hours in all and of each task, and those whose part was ticked meanwhile. */
export interface OnTimer {
  hours: number;
  of: ReadonlyMap<string, number>;
  parts: readonly string[];
}
/** A List day's own hours: those typed for it, less what its events take; else what its week gives (in quarter hours, after the buffer). */
export const hoursOf = (inputs: PlanInput, day: Pick<ScheduleDay, "date" | "listHours">): number => {
  const k = kindOn(inputs, day.date);
  return k.hours !== undefined ? Math.max(0, k.hours - eventTakes(inputs, day.date)) : Math.floor(Math.max(0, (day.listHours?.of ?? 0) - (k.over ?? 0)) * 4 + 1e-6) / 4;
};
/** The list of a List day. `now`: minutes since midnight when the date is today, else null. Null when the day isn't one (or isn't planned yet). */
export function listView(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, now: number | null, sort: ListSort, timer: OnTimer | null = null): ListView | null {
  const day = sched?.days.find((d) => d.date === date);
  if (!sched || !day?.list || !day.listHours) return null;
  const list = dayRows(inputs, sched, log, date, now, sort);
  if (timer?.parts.length) list.rows = list.rows.filter((t) => !timer.parts.includes(t.workId));
  const worked = workedHours(log, date) + (timer?.hours ?? 0);
  const kind = kindOn(inputs, date);
  const of = hoursOf(inputs, day);
  const todo = [...list.rows, ...list.waiting].reduce((s, t) => s + Math.max(0, t.left - (timer?.of.get(t.workId) ?? 0)), 0);
  const names = namesOf(inputs, sched);
  const partOf = (id: string, on: string) => {
    const p = inputs.work.find((w) => w.id === id)?.afterPart?.[on];
    return p ? `${fmtH(p.hours)} of ` : "";
  };
  return {
    ...list,
    worked,
    of,
    left: Math.max(0, of - worked),
    ...(kind.hours !== undefined && of - (day.listHours.of - (kind.over ?? 0)) > 0.05 && todo > 0 && of - worked - todo > 0.05 && { buffered: todo, keeps: inputs.modifiers.buffer > 0 ? ("buffer" as const) : ("reminders" as const) }),
    // (under a quarter hour is only the rounding of what's left)
    over: worked + todo - of > 0.25 + 1e-6 ? worked + todo - of : 0,
    did: didOn(log, date, names),
    allDone: !list.rows.length && !list.waiting.length && worked > 0,
    extra: list.rows.length ? [] : extraTasks(inputs, sched, log, date, now ?? 0),
    waitsFor: new Map(list.waiting.map((t) => [t.workId, t.waits.map((id) => `${partOf(t.workId, id)}${names(id)}`)])),
  };
}

const namesOf = (inputs: PlanInput, sched: Schedule | null) => {
  const m = new Map([...inputs.work.map((w) => [w.id, w.name] as const), ...(sched?.buckets.map((b) => [b.id, b.name] as const) ?? [])]);
  return (id: string) => m.get(id) ?? "a task";
};

/** What was logged or finished that day, a line for each task, in the order it was first worked on. */
function didOn(log: LogEntry[], date: ISODate, name: (id: string) => string): Worked[] {
  const v = viewLog(log);
  const out = new Map<string, Worked>();
  const at = (workId: string) => out.get(workId) ?? out.set(workId, { ids: [], workId, name: name(workId), hours: 0, finished: v.done.get(workId) === date }).get(workId)!;
  for (const e of v.checkins.values()) {
    if (e.date !== date || e.hours <= 0) continue;
    const w = at(e.workId);
    w.ids.push(e.id);
    w.hours += e.hours;
  }
  for (const [id, on] of v.done) if (on === date) at(id);
  return [...out.values()];
}

/** The line under a List day's title: "1h done · 2h left of about 3h". */
export function headText(v: Pick<ListView, "worked" | "left" | "of" | "over">): string {
  const about = `about ${fmtH(v.of)}`;
  if (v.worked > v.of + 0.01) return `${fmtLogged(v.worked)} done of ${about} · ${fmtLogged(v.worked - v.of)} over`;
  return [v.worked >= 1 / 60 && `${fmtLogged(v.worked)} done`, `${fmtLogged(v.left)} left of ${about}`, v.over > 0 && `${fmtH(Math.round(v.over * 4) / 4)} over`].filter(Boolean).join(" · ");
}
/** The buffer, when it takes some of the hours: it is said, not hidden. */
export const bufferText = (v: Pick<ListView, "buffered" | "keeps">) => (v.buffered === undefined ? null : `${fmtH(Math.round(v.buffered * 4) / 4)} of it planned: the rest is ${v.keeps === "reminders" ? "for your reminders" : "your buffer"}`);

/** Under a row: "due Fri 25 Dec", "2h of it today, 5h left in all". */
export function rowNote(t: DayTask, date: ISODate): string {
  const due = dueToday(t, date);
  return [
    t.at !== undefined && `at ${clockOf(t.at)}`,
    due !== null ? `due today, ${clockOf(due)}` : t.deadline && `due ${t.deadline === date ? "today" : `${WEEKDAY_SHORT[weekdayIndex(t.deadline)]} ${formatShort(t.deadline)}`}`,
    t.noLength && "no length: ticking it finishes it",
    !t.noLength && t.taskLeft !== null && t.taskLeft > t.left + 0.01 && `${fmtLogged(t.taskLeft)} left in all`,
    t.skipped && "put off for now",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * How far a row's task is, and where its time that day takes it: "50% → 75%", or with percentages off "2h of 4h done".
 * `title` says it in full, on hover. It counts hours logged of the length, not how much of the work is really done.
 * Past the length it is "100%+", whatever the number. Without a length, just the time done. Null: nothing to say.
 */
export function rowProgress(t: Pick<DayTask, "logged" | "way" | "last">, percents: boolean): { text: string; title: string } | null {
  const done = t.logged >= 1 / 60 ? `${fmtLogged(t.logged)} done` : null;
  if (!t.way) return done === null ? null : { text: done, title: "Time logged on it so far. It has no set length, so there's no percentage." };
  const { from, to, of } = t.way;
  // (days are planned in quarter hours: up to one over is only the rounding)
  const over = to > of + 0.25 + 1e-6;
  const end = Math.min(to, of);
  // whole numbers, and 100% only when it's all there
  const pct = (h: number) => (h >= of - 1e-6 ? 100 : Math.min(99, Math.round((h / of) * 100)));
  const [a, b] = [pct(from), over ? 100 : t.last ? 100 : pct(end)];
  const long = [
    `${fmtLogged(t.logged)} of ${fmtLogged(of)} done.`,
    `Its time here, ${fmtLogged(to - from)}, takes it ${from > t.logged + 0.01 ? `from ${fmtLogged(from)} ` : ""}to ${fmtLogged(over ? to : end)}${over ? ", more than its length" : ` (+${b - a}%)`}.`,
    "Counted in hours logged of its length.",
  ].join(" ");
  if (!percents) return done === null ? null : { text: `${fmtLogged(t.logged)} of ${fmtLogged(of)} done`, title: long };
  const [x, y] = [from > of + 1e-6 ? "100%+" : `${a}%`, over ? "100%+" : `${b}%`];
  return { text: x === y ? x : `${x} → ${y}`, title: long };
}
const clockOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// ---- what its buttons do

/** Hours logged on a task of a List day: they count, and hold no clock time. Today is planned again from what's left. */
function logOn(p: CheckingIn, workId: string, hours: number, outcome: "done" | "partial", finish: boolean) {
  const block = `s:${uid()}`;
  const made: LogEntry[] = hours > 0 ? [entry({ kind: "checkin", workId, date: p.date, hours, block, outcome, free: true })] : [];
  if (finish && !viewLog(p.log).done.has(workId)) made.push(...toggleDone(p.log, workId, p.date));
  if (made.length) p.record(made);
  again(p);
}
function again(p: CheckingIn) {
  if (p.date !== p.today) return;
  if (p.inputs.replanFrom !== p.today) p.update((d) => void (d.replanFrom = p.today));
  p.resolve();
}

/** A tick: its part of the day is done. The task's last part finishes it; `whole`: finished, whatever is left. */
export const tickRow = (p: CheckingIn, t: DayTask, whole = false) => logOn(p, occurrenceOn(p.sched, t.workId, p.date), t.left, "done", whole || t.last);

/** "Did…": these minutes, to the minute. As much as was planned counts as its part done; less leaves the rest. */
export function didMinutes(p: CheckingIn, t: Pick<DayTask, "workId" | "left"> & Partial<Pick<DayTask, "last">>, minutes: number) {
  const hours = Math.max(0, Math.round(minutes)) / 60;
  if (hours > 0) logOn(p, occurrenceOn(p.sched, t.workId, p.date), hours, hours >= t.left - 1e-6 ? "done" : "partial", !!t.last && t.left > 0 && hours >= t.left - 1e-6);
}
/** Its part of the day taken back: the time logged that day, and that it was finished then. */
export function undoDid(p: CheckingIn, w: Worked) {
  p.record(removeEntries(p.log, (e) => w.ids.includes(e.id) || (e.kind === "done" && e.workId === w.workId && e.date === p.date)));
  again(p);
}
/** Finished, or open again, with no time logged. */
export function finishRow(p: CheckingIn, workId: string) {
  p.record(toggleDone(p.log, occurrenceOn(p.sched, workId, p.date), p.date));
  again(p);
}

/** The day's own order, made when it has none. */
function orderOf(d: PlanInput, date: ISODate) {
  d.dayOrders ??= [];
  const o = d.dayOrders.find((x) => x.date === date);
  if (o) return o;
  const made: NonNullable<PlanInput["dayOrders"]>[number] = { date, first: [] };
  d.dayOrders.push(made);
  return made;
}
/** Orders of days long gone, and empty ones, aren't kept. */
function tidyOrders(d: PlanInput, today: ISODate) {
  d.dayOrders = d.dayOrders?.filter((o) => o.date >= today && (o.first.length || o.last?.length));
  if (!d.dayOrders?.length) delete d.dayOrders;
}

/** Not now: to the end of the day's list, and back from there. */
export function skipRow(p: Pick<CheckingIn, "update" | "date" | "today">, workId: string) {
  p.update((d) => {
    const o = orderOf(d, p.date);
    const was = o.last ?? [];
    const last = was.includes(workId) ? was.filter((x) => x !== workId) : [...was, workId];
    o.first = o.first.filter((x) => x !== workId);
    if (last.length) o.last = last;
    else delete o.last;
    tidyOrders(d, p.today);
  });
}

/** A row put at another place, that day only. False: it would come before what it waits for, or it can't go further. */
export function putRow(p: Pick<CheckingIn, "update" | "date" | "today" | "inputs">, rows: DayTask[], workId: string, to: number): boolean {
  const first = moveRow(rows, workId, to, p.inputs.dayOrders?.find((o) => o.date === p.date)?.first ?? []);
  if (!first) return false;
  p.update((d) => {
    const o = orderOf(d, p.date);
    o.first = first;
    if (o.last) o.last = o.last.filter((x) => !first.includes(x));
    if (!o.last?.length) delete o.last;
    tidyOrders(d, p.today);
  });
  return true;
}
/** Whether the day's order was changed by hand. */
export const hasOwnOrder = (inputs: PlanInput, date: ISODate) => !!inputs.dayOrders?.some((o) => o.date === date);
export const dropOrder = (d: PlanInput, date: ISODate) => {
  d.dayOrders = d.dayOrders?.filter((o) => o.date !== date);
  if (!d.dayOrders?.length) delete d.dayOrders;
};

// ---- more or less of a task that day

/** A task gets this many hours of the day still to do (0: none of it that day). Other work goes to later days, or comes back. */
export function giveRow(p: CheckingIn, workId: string, left: number, others: Pick<DayTask, "workId" | "left">[] = []) {
  const done = new Map(viewLog(p.log).actuals.filter((a) => a.date === p.date).map((a) => [a.workId, a.hours]));
  p.update((d) => {
    for (const x of [...others, { workId, left }]) {
      d.locks = d.locks.filter((l) => !(l.workId === x.workId && l.date === p.date && !l.start));
      d.locks.push({ workId: x.workId, date: p.date, hours: Math.min(24, Math.ceil((x.left + (done.get(x.workId) ?? 0)) * 4 - 1e-6) / 4) });
    }
    if (p.date === p.today) d.replanFrom = p.today;
  });
  if (p.date === p.today) p.resolve();
}

/** A task put on the day: what it moved is read from the plan made after (`movedBy`). */
export interface Added {
  date: ISODate;
  workId: string;
  /** still to do of each task that day, before */
  was: Map<string, number>;
  /** the plan it was read from */
  from: Schedule;
}
/** How much of a task "Add to today" puts on the day: all that's left of it when it's short, else an hour (or its shortest). */
export function hoursToAdd(inputs: PlanInput, t: DayTask): number {
  const left = t.taskLeft ?? 1;
  return left <= 1.5 ? Math.ceil(left * 4 - 1e-6) / 4 : Math.max(1, Math.ceil(shortest(inputs, t) * 4 - 1e-6) / 4);
}
export function addToDay(p: CheckingIn, t: DayTask): Added | null {
  if (!p.sched) return null;
  const on = dayTasks(p.inputs, p.sched, p.log, p.date, null).filter((x) => x.left > 0.01);
  const was = new Map(on.map((x) => [x.workId, x.left]));
  // what you put on top yourself isn't what makes room
  giveRow(p, t.workId, t.left + hoursToAdd(p.inputs, t), on.filter((x) => x.put !== null && x.workId !== t.workId));
  return { date: p.date, workId: t.workId, was, from: p.sched };
}
export interface Moved {
  workId: string;
  name: string;
  /** taken off the day */
  hours: number;
  /** the day after that got more of it; null: none did */
  to: ISODate | null;
}
/** What a task added took off the day, once it's planned again. */
export function movedBy(a: Added, inputs: PlanInput, sched: Schedule | null, log: LogEntry[]): Moved[] {
  if (!sched || sched === a.from) return [];
  const now = new Map(dayTasks(inputs, sched, log, a.date, null).map((x) => [x.workId, x]));
  const logged = viewLog(log).done;
  return [...a.was].flatMap(([workId, was]): Moved[] => {
    const t = now.get(workId);
    const less = was - (t?.left ?? 0);
    // done since, or logged on: that isn't moved by this one
    if (workId === a.workId || !t || less < 0.2 || logged.has(workId) || t.done > 0) return [];
    const [b, before] = [sched.buckets.findIndex((x) => x.id === workId), a.from.buckets.findIndex((x) => x.id === workId)];
    const day = sched.days.findIndex((d) => d.date > a.date && (sched.alloc[b]?.[sched.days.indexOf(d)] ?? 0) > (a.from.alloc[before]?.[a.from.days.findIndex((x) => x.date === d.date)] ?? 0) + 1e-6);
    return [{ workId, name: t.name, hours: less, to: day < 0 ? null : sched.days[day].date }];
  });
}
/** "Report 1h (to Fri 25 Dec) and Emails 30m moved to later". */
export const movedText = (m: Moved[]) => `${m.map((x) => `${x.name} ${fmtH(x.hours)}${x.to ? ` to ${WEEKDAY_SHORT[weekdayIndex(x.to)]} ${formatShort(x.to)}` : " to later"}`).join(", ")}`;
/** "Keep them today too": what was moved is back on the day, which keeps its hours and says how much is over. */
export function keepMoved(p: CheckingIn, moved: Moved[], v: Pick<ListView, "rows" | "waiting">) {
  const left = new Map([...v.rows, ...v.waiting].map((t) => [t.workId, t.left + t.done]));
  p.update((d) => {
    setOver(d, p.date, (kindOn(d, p.date).over ?? 0) + moved.reduce((s, m) => s + m.hours, 0), uid);
    for (const m of moved) {
      d.locks = d.locks.filter((l) => !(l.workId === m.workId && l.date === p.date && !l.start));
      d.locks.push({ workId: m.workId, date: p.date, hours: Math.ceil(((left.get(m.workId) ?? 0) + m.hours) * 4 - 1e-6) / 4 });
    }
    if (p.date === p.today) d.replanFrom = p.today;
  });
  if (p.date === p.today) p.resolve();
}

// ---- "I have 30m"

/** The lengths it offers by a press, in minutes. */
export const HAVE = [15, 30, 60];
export interface Have {
  /** the length asked with, in minutes */
  minutes: number;
  offers: (Offer & { /** "30m of it" or "all of it" */ how: string })[];
}
/** What to start with in: on a Timeline day the time until something with a time begins (up to two hours), else half an hour. */
export function haveNow(inputs: PlanInput, starts: number[], date: ISODate, minute: number): number {
  const until = isListDay(inputs, date) ? null : untilNext(starts, minute);
  return until === null ? 30 : Math.max(5, Math.min(120, Math.floor((until * 60) / 5) * 5));
}
export function haveTime(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, minute: number, minutes: number): Have {
  return {
    minutes,
    offers: offers(inputs, sched, log, date, minute, minutes / 60).map((o) => ({ ...o, how: o.task.taskLeft !== null && !o.task.noLength && o.hours >= o.task.taskLeft - 1e-6 ? `${fmtLogged(o.hours)}: all of it` : `${fmtLogged(o.hours)} of ${o.task.taskLeft === null || o.task.noLength ? "it" : fmtLogged(o.task.taskLeft)}` })),
  };
}

/** What can be put on the day: every ready task with work left, those not on it first, best first; with why. Waiting ones aren't offered. */
export function toAdd(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], date: ISODate, now: number | null, query = ""): (DayTask & { project: string })[] {
  const all = [...inputs.work, ...generatedWork(inputs)];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return dayTasks(inputs, sched, log, date, now)
    .filter((t) => (t.taskLeft ?? 1) > t.left + 0.01 && !t.waits.length && sched!.buckets[t.bucketIndex].from <= date && !sched!.buckets[t.bucketIndex].summed && (inherited(inputs.work, t.workId).status ?? "next") === "next")
    .map((t) => ({ ...t, project: pathText(projectPath(all, t.workId)) }))
    .filter((t) => words.every((w) => `${t.name} ${t.project}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(a.left > 0) - Number(b.left > 0) || bestFirst()(a, b));
}

/** Why the first of a list is first (for the ones "Add to today" offers). */
export const whyThis = (t: DayTask) => whyFirst(t, undefined);

// ---- how long you usually take

/** What you usually log on a task at a time, else on its project's: the middle of the last ten, in minutes to 5; null with fewer than three. Only ever offered. */
export function usualMinutes(inputs: PlanInput, log: LogEntry[], workId: string): number | null {
  const all = [...viewLog(log).checkins.values()].filter((e) => e.hours > 0 && e.outcome !== "skipped");
  const series = (id: string) => id.split("@")[0];
  const root = projectOf(inputs.work, series(workId))?.id;
  const of = (match: (id: string) => boolean) => {
    const xs = all.filter((e) => match(e.workId)).slice(-10).map((e) => e.hours * 60).sort((a, b) => a - b);
    return xs.length < 3 ? null : Math.max(5, Math.round(xs[Math.floor(xs.length / 2)] / 5) * 5);
  };
  return of((id) => series(id) === series(workId)) ?? (root ? of((id) => projectOf(inputs.work, series(id))?.id === root) : null);
}
/** The lengths "Did…" offers: the usual one first, then 15m, 30m, and what was planned. */
export function didChoices(planned: number, usual: number | null): { minutes: number; usual?: true; planned?: true }[] {
  const p = Math.round(planned * 60);
  const out = new Map<number, { minutes: number; usual?: true; planned?: true }>();
  if (usual) out.set(usual, { minutes: usual, usual: true });
  for (const m of [15, 30, p]) if (m > 0) out.set(m, { ...(out.get(m) ?? { minutes: m }), ...(m === p && { planned: true as const }) });
  return [...out.values()];
}
