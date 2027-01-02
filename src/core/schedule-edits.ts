import { compileCapacity } from "./compile";
import { setTypedHours } from "./day-kind";
import { addDays, dateRange, daysBetweenInclusive, formatShort, inRange, weekdayIndex, WEEKDAY_SHORT, type ISODate } from "./dates";
import { commutesOn, happensOn, occurrenceLabel, occurrencesOn, originOf, startLabel, startOfTail, usualTime } from "./events";
import { generatedWork, labeledOccurrences } from "./generate";
import { DEFAULT_ROUTINE, hasRoutines, routineName, routineOn, type DayRoutine } from "./routines";
import type { CalendarEvent, DayInput, Marker, PlanInput } from "./schema";

/**
 * Edits made on the Schedule calendar (and its command box): one shape for
 * every dated change, applied to the existing lists (holidays, capacity
 * exceptions, event changes, markers…) so stored plans stay as they are.
 * Each edit can be previewed first: which generated tasks appear or go, and
 * how the available time changes.
 */
export type Scope = "one" | "following";

export type ScheduleEdit =
  /** this occurrence (or this weekday from here on) doesn't happen */
  | { kind: "cancel"; eventId: string; date: ISODate; scope: Scope }
  /** undo a one-off change on that date */
  | { kind: "restore"; eventId: string; date: ISODate }
  | { kind: "time"; eventId: string; date: ISODate; start: string; end: string; scope: Scope }
  /**
   * this occurrence happens on another day (`to`), at its time unless `start`–`end` are given; `to` its usual
   * day puts it back there. `date` is the day it's on now (where it was moved, if it was).
   */
  | { kind: "day"; eventId: string; date: ISODate; to: ISODate; start?: string; end?: string }
  /** the slot becomes something else (a test): generates nothing, survives holidays */
  | { kind: "replace"; eventId: string; date: ISODate; title: string; category: string; start: string; end: string }
  /** work during it from `from` (its start when unset), counting only a share or a length of it */
  | { kind: "free"; eventId: string; date: ISODate; from?: string; share?: number; minutes?: number }
  /** that day's trips around it (day-trips.ts): when you set off for it or leave its place, home after it; null or false: as usual */
  | { kind: "trip"; eventId: string; date: ISODate; setOff?: string | null; leave?: string | null; home?: boolean }
  /** another room or place: from this date on (this weekday), or that day only */
  | { kind: "place"; eventId: string; date: ISODate; place: string; scope?: Scope }
  /** no events of these categories over the dates */
  | { kind: "holiday"; from: ISODate; to: ISODate; categories: string[]; label: string }
  /** the time available each of these days: 0 = away */
  | { kind: "hours"; from: ISODate; to: ISODate; hours: number; label: string }
  /** back to the typical week on this date (removes changes covering only it, trims ranges) */
  | { kind: "normal-hours"; date: ISODate }
  | { kind: "remove-holiday"; id: string }
  | { kind: "remove-exception"; id: string }
  | { kind: "marker"; date: ISODate; title: string; markerKind: Marker["kind"]; remind?: number[] }
  | { kind: "remove-marker"; id: string }
  | { kind: "remind"; markerId: string; offsets: number[] }
  /** `endDay`: it ends that many days later (a night flight) */
  | { kind: "event"; date: ISODate; start: string; end: string; endDay?: number; title: string; category: string }
  | { kind: "remove-event"; eventId: string }
  | { kind: "horizon"; start?: ISODate; end?: ISODate }
  /** bring back generated tasks removed one by one */
  | { kind: "restore-tasks"; ids: string[] }
  /**
   * These days follow a routine (routines.ts): a new range; `newName` makes the routine first (the Default week).
   * Default: the ranges over these days are trimmed off them.
   */
  | { kind: "follow-routine"; from: ISODate; to: ISODate; routine: string; newName?: string; label?: string }
  | { kind: "remove-range"; id: string }
  /** two ranges that partly overlap: which one the shared days follow */
  | { kind: "overlap"; a: string; b: string; pick: "first" | "second" | "neither" }
  /** a trip's packing task (the suggestion accepted), or "no packing" for it */
  | { kind: "packing"; rangeId: string; name?: string; due?: ISODate; hours?: number }
  /** the routine from now on: every such weekday of the routine gets these hours (its week changes, not one day) */
  | { kind: "routine-hours"; routine: string; weekday: number; hours: number };

const by = (input: Pick<PlanInput, "events">, id: string) => input.events.find((e) => e.id === id);
const day = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const range = (a: ISODate, b: ISODate) => (a === b ? day(a) : `${day(a)} – ${day(b)}`);
const hoursText = (h: number) => (h === 0 ? "no time" : `${+h.toFixed(2)}h`);

/** One line for the confirmation and the command box. */
export function describeEdit(input: Pick<PlanInput, "events" | "markers" | "holidays" | "capacity"> & Partial<Pick<PlanInput, "routines" | "ranges" | "eventChanges">>, said: ScheduleEdit): string {
  // on a later day of an event across days, the change is to the whole event: named by the day it starts.
  // Working during it is the one that is about that day.
  const starts = "eventId" in said && "date" in said && said.kind !== "free" ? startOfTail({ eventChanges: input.eventChanges ?? [] }, by(input, said.eventId), said.date) : undefined;
  const e: ScheduleEdit = starts ? ({ ...said, date: starts } as ScheduleEdit) : said;
  const ev = "eventId" in e ? by(input, e.eventId) : undefined;
  const name = ev ? ev.title : "the event";
  const every = (d: ISODate) => `every ${WEEKDAY_SHORT[weekdayIndex(d)]} from ${formatShort(d)}`;
  switch (e.kind) {
    case "cancel":
      return e.scope === "one" ? `Cancel ${name} on ${day(e.date)}` : `Cancel ${name} ${every(e.date)}`;
    case "restore":
      return `Put ${name} on ${day(e.date)} back to normal`;
    case "time":
      return `${name} ${e.scope === "one" ? `on ${day(e.date)}` : every(e.date)} at ${e.start}–${e.end}`;
    case "day":
      return `Move ${name} from ${day(e.date)} to ${day(e.to)}${e.start && e.end ? ` at ${e.start}–${e.end}` : ""}`;
    case "free":
      return `Work during ${name} on ${day(e.date)}${e.from ? ` from ${e.from}` : ""}${e.minutes ? `, ${e.minutes}m of it` : e.share && e.share < 1 ? `, ${Math.round(e.share * 100)}% of it` : ""}`;
    case "replace":
      return `${name} on ${day(e.date)} becomes “${e.title}” (${e.category || "event"}) ${e.start}–${e.end}`;
    case "trip":
      if (e.home !== undefined) return e.home ? `Home after ${name} on ${day(e.date)}, and back out later` : `No going home after ${name} on ${day(e.date)}`;
      if (e.setOff !== undefined) return e.setOff ? `Set off for ${name} at ${e.setOff} on ${day(e.date)}` : `Set off for ${name} just in time on ${day(e.date)}`;
      return e.leave ? `Leave at ${e.leave} after ${name} on ${day(e.date)}` : `Leave right after ${name} on ${day(e.date)}`;
    case "place":
      return `${name} in ${e.place} ${e.scope === "one" ? `on ${day(e.date)}` : every(e.date)}`;
    case "holiday":
      return `No ${e.categories.join(", ")} ${range(e.from, e.to)}${e.label ? ` (${e.label})` : ""}`;
    case "hours":
      return `${range(e.from, e.to)}: ${hoursText(e.hours)}${e.from !== e.to && e.hours > 0 ? " a day" : ""}${e.label ? ` (${e.label})` : ""}`;
    case "normal-hours":
      return `${day(e.date)}: the typical week's hours`;
    case "remove-holiday": {
      const h = input.holidays.find((x) => x.id === e.id);
      return `Remove the holiday ${h ? `${h.label || h.categories.join(", ")} (${range(h.from, h.to)})` : ""}`;
    }
    case "remove-exception": {
      const x = input.capacity.exceptions.find((y) => y.id === e.id);
      return `Remove the change ${x ? `${x.label || ""} (${range(x.from, x.to)})` : ""}`;
    }
    case "marker":
      return `Marker “${e.title}” on ${day(e.date)}${e.remind?.length ? `, reminder ${e.remind.map((n) => (n === 0 ? "that day" : `${n}d before`)).join(", ")}` : ""}`;
    case "remove-marker":
      return `Remove the marker “${input.markers.find((m) => m.id === e.id)?.title ?? ""}”`;
    case "remind":
      return e.offsets.length ? `Remind ${e.offsets.map((n) => (n === 0 ? "that day" : `${n}d before`)).join(", ")}` : "No reminder";
    case "event":
      return `${e.title} on ${day(e.date)} ${usualTime(e)}`;
    case "remove-event":
      return `Delete ${name}`;
    case "horizon":
      return [e.start && `Plan starts ${day(e.start)}`, e.end && `plan ends ${day(e.end)}`].filter(Boolean).join(", ");
    case "restore-tasks":
      return `Bring back ${e.ids.length} removed task${e.ids.length === 1 ? "" : "s"}`;
    case "follow-routine":
      return e.routine === DEFAULT_ROUTINE
        ? `${range(e.from, e.to)}: back to the ${routineName(input, e.routine)} routine`
        : `${range(e.from, e.to)} follow${e.from === e.to ? "s" : ""} ${e.newName ? `a new routine, ${e.newName}` : routineName(input, e.routine)}${e.label ? ` (${e.label})` : ""}`;
    case "routine-hours":
      return `Every ${WEEKDAY_SHORT[e.weekday]} of ${routineName(input, e.routine)}: ${hoursText(e.hours)}`;
    case "remove-range": {
      const r = (input.ranges ?? []).find((x) => x.id === e.id);
      return r ? `${range(r.from, r.to)} no longer follow${r.from === r.to ? "s" : ""} ${routineName(input, r.routine)}` : "Remove the range";
    }
    case "overlap": {
      const [a, b] = [(input.ranges ?? []).find((x) => x.id === e.a), (input.ranges ?? []).find((x) => x.id === e.b)];
      const win = e.pick === "neither" ? null : e.pick === "first" ? a : b;
      return `Where ${a ? routineName(input, a.routine) : "one routine"} and ${b ? routineName(input, b.routine) : "another"} overlap: ${win ? `follow ${routineName(input, win.routine)}` : "follow neither (no work time)"}`;
    }
    case "packing":
      return e.name ? `Add “${e.name}”, due ${day(e.due!)}` : "No packing task for this trip";
  }
}

/**
 * Splits a repeating event at `date` for one weekday: returns the piece that
 * holds that weekday from `date` on (a new event, unless the event starts
 * there and has only that weekday). Earlier dates and other weekdays keep
 * the old event (or a copy of it), with their one-off changes.
 */
function splitFrom(d: PlanInput, ev: CalendarEvent, date: ISODate, newId: () => string): CalendarEvent {
  if (ev.date !== undefined) return ev;
  const wd = weekdayIndex(date);
  const start = ev.from ?? d.horizon.start;
  const others = (ev.weekdays ?? []).filter((x) => x !== wd);
  if (start >= date && others.length === 0) return ev;
  const later: CalendarEvent = { ...structuredClone(ev), id: newId(), weekdays: [wd], from: date };
  // the weekday before `date` stays on its own copy when the event has other weekdays
  if (others.length) {
    ev.weekdays = others;
    if (start < date) d.events.push({ ...structuredClone(ev), id: newId(), weekdays: [wd], to: addDays(date, -1) });
  } else ev.to = addDays(date, -1);
  d.events.push(later);
  // one-off changes from `date` on, on that weekday, move with it
  for (const c of d.eventChanges) if (c.eventId === ev.id && c.date >= date && weekdayIndex(c.date) === wd) c.eventId = later.id;
  return later;
}

function setChange(d: PlanInput, eventId: string, date: ISODate, patch: Partial<PlanInput["eventChanges"][number]>, newId: () => string) {
  let c = d.eventChanges.find((x) => x.eventId === eventId && x.date === date);
  if (!c) {
    c = { id: newId(), eventId, date };
    d.eventChanges.push(c);
  }
  Object.assign(c, patch);
}

/** A change with nothing left in it goes: the occurrence is as usual again. */
function prune(d: PlanInput, eventId: string, date: ISODate) {
  const empty = (c: PlanInput["eventChanges"][number]) => Object.entries(c).every(([k, v]) => k === "id" || k === "eventId" || k === "date" || v === undefined);
  d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === eventId && c.date === date && empty(c)));
}

/**
 * Why the occurrence of `eventId` shown on `date` can't move to the day `to`: it isn't on `date`, `to` is
 * outside the plan, or the event already has one that day (its own, or another moved there). Null when it can;
 * `to` its usual day always can (back there).
 */
export function moveDayProblem(input: PlanInput, eventId: string, date: ISODate, to: ISODate): string | null {
  const ev = by(input, eventId);
  if (!ev) return "That event is gone.";
  const from = originOf(input, eventId, date);
  if (!happensOn(ev, from, input.horizon, input)) return `${ev.title} doesn't happen on ${day(date)}.`;
  if (to === from) return null;
  if (!inRange(to, input.horizon.start, input.horizon.end)) return `${day(to)} is outside the plan.`;
  // one of the event a day at most (even when that day's own was moved away: a day shows one of each event)
  if (happensOn(ev, to, input.horizon, input)) return `${ev.title} already happens on ${day(to)}.`;
  const other = input.eventChanges.find((c) => c.eventId === eventId && c.day === to && c.date !== from && !c.cancel);
  if (other) return `${ev.title} of ${day(other.date)} is already moved to ${day(to)}.`;
  return null;
}

export function applyEdit(d: PlanInput, e: ScheduleEdit, newId: () => string): void {
  const ev = "eventId" in e ? d.events.find((x) => x.id === e.eventId) : undefined;
  // an occurrence moved to another day keeps its change under its usual day: what's done to it goes there
  const at = "eventId" in e && "date" in e ? originOf(d, e.eventId, e.date) : undefined;
  switch (e.kind) {
    case "cancel":
      if (!ev) return;
      if (e.scope === "one" || ev.date !== undefined || at !== e.date) return setChange(d, ev.id, at!, { cancel: true, day: undefined, start: undefined, end: undefined, title: undefined, category: undefined, endDay: undefined }, newId);
      {
        const later = splitFrom(d, ev, e.date, newId);
        // nothing from here on: drop the later piece and its changes
        d.events = d.events.filter((x) => x.id !== later.id);
        d.eventChanges = d.eventChanges.filter((c) => c.eventId !== later.id);
      }
      return;
    case "restore":
      d.eventChanges = d.eventChanges.filter((c) => !(c.eventId === e.eventId && c.date === at));
      return;
    case "time":
      if (!ev) return;
      if (e.scope === "one" || ev.date !== undefined || at !== e.date) {
        const same = e.start === ev.start && e.end === ev.end;
        const moved = d.eventChanges.find((c) => c.eventId === ev.id && c.date === at && c.day !== undefined);
        // its usual hours on the day it was moved to: it stays moved
        if (same && moved) {
          Object.assign(moved, { start: undefined, end: undefined });
          prune(d, ev.id, at!);
        } else if (same) {
          // (what else is that day's own stays: its place, the work done during it)
          const own = d.eventChanges.find((c) => c.eventId === ev.id && c.date === at && !c.title && !c.category);
          if (own) Object.assign(own, { cancel: undefined, start: undefined, end: undefined, endDay: undefined });
          prune(d, ev.id, at!);
        }
        else setChange(d, ev.id, at!, { cancel: undefined, start: e.start, end: e.end, endDay: undefined }, newId);
        return;
      }
      Object.assign(splitFrom(d, ev, e.date, newId), { start: e.start, end: e.end });
      return;
    case "day": {
      if (!ev || moveDayProblem(d, ev.id, e.date, e.to)) return;
      // its time stays (a time change it had too) unless a new one is given
      const time = e.start && e.end ? { start: e.start === ev.start ? undefined : e.start, end: e.end === ev.end ? undefined : e.end, endDay: undefined } : {};
      setChange(d, ev.id, at!, { cancel: undefined, day: e.to === at ? undefined : e.to, ...time }, newId);
      prune(d, ev.id, at!);
      return;
    }
    case "free": {
      if (!ev) return;
      // on a later day of an event across days: from then on, that day (all of it when no time is said)
      const starts = d.eventChanges.find((c) => c.eventId === ev.id && c.date === at)?.day ?? at!;
      const later = ev.endDay && ev.date !== undefined ? Math.max(0, daysBetweenInclusive(starts, e.date) - 1) || (e.from && e.from < ev.start ? 1 : 0) : 0;
      setChange(d, ev.id, at!, { freeDay: later || undefined, free: e.from ?? (later ? "00:00" : ev.start), freeShare: e.share !== undefined && e.share < 1 ? e.share : undefined, freeMinutes: e.minutes }, newId);
      return;
    }
    case "trip":
      if (!ev) return;
      setChange(
        d,
        ev.id,
        at!,
        {
          ...(e.setOff !== undefined && { setOff: e.setOff ?? undefined }),
          ...(e.leave !== undefined && { leave: e.leave ?? undefined }),
          ...(e.home !== undefined && { homeAfter: e.home || undefined }),
        },
        newId,
      );
      prune(d, ev.id, at!);
      return;
    case "replace":
      if (!ev) return;
      setChange(d, ev.id, at!, { cancel: undefined, title: e.title, category: e.category, start: e.start === ev.start ? undefined : e.start, end: e.end === ev.end ? undefined : e.end, endDay: ev.endDay && e.end > e.start ? 0 : undefined }, newId);
      return;
    case "place":
      if (!ev) return;
      if (e.scope === "one" || at !== e.date) {
        setChange(d, ev.id, at!, { cancel: undefined, place: e.place === ev.place ? undefined : e.place }, newId);
        return prune(d, ev.id, at!);
      }
      splitFrom(d, ev, e.date, newId).place = e.place;
      return;
    case "holiday":
      d.holidays.push({ id: newId(), from: e.from, to: e.to, categories: e.categories, label: e.label });
      return;
    case "hours":
      d.capacity.exceptions.push({ id: newId(), from: e.from, to: e.to, op: "set", value: e.hours, label: e.label });
      setTypedHours(d, dateRange(e.from, e.to), e.hours, newId);
      return;
    case "normal-hours": {
      const out: typeof d.capacity.exceptions = [];
      for (const x of d.capacity.exceptions) {
        if (!inRange(e.date, x.from, x.to)) out.push(x);
        else {
          // keep the parts of a range on either side of the date
          if (x.from < e.date) out.push({ ...x, to: addDays(e.date, -1) });
          if (x.to > e.date) out.push({ ...x, id: newId(), from: addDays(e.date, 1) });
        }
      }
      d.capacity.exceptions = out;
      setTypedHours(d, [e.date], undefined, newId);
      return;
    }
    case "remove-holiday":
      d.holidays = d.holidays.filter((h) => h.id !== e.id);
      return;
    case "remove-exception":
      d.capacity.exceptions = d.capacity.exceptions.filter((x) => x.id !== e.id);
      return;
    case "marker": {
      const id = newId();
      d.markers.push({ id, date: e.date, title: e.title, kind: e.markerKind });
      if (e.remind?.length) d.reminders.push({ id: newId(), on: id, offsets: e.remind });
      return;
    }
    case "remove-marker": {
      // a task that followed the marker keeps its last date
      const m = d.markers.find((x) => x.id === e.id);
      for (const w of d.work) if (m && w.deadlineMarker === e.id) w.deadline = m.date;
      d.markers = d.markers.filter((x) => x.id !== e.id);
      d.reminders = d.reminders.filter((r) => r.on !== e.id);
      for (const w of d.work) if (w.deadlineMarker === e.id) delete w.deadlineMarker;
      return;
    }
    case "remind": {
      const r = d.reminders.find((x) => x.on === e.markerId);
      if (!e.offsets.length) d.reminders = d.reminders.filter((x) => x.on !== e.markerId);
      else if (r) r.offsets = e.offsets;
      else d.reminders.push({ id: newId(), on: e.markerId, offsets: e.offsets });
      return;
    }
    case "event":
      d.events.push({ id: newId(), title: e.title, category: e.category, date: e.date, start: e.start, end: e.end, ...(e.endDay && { endDay: e.endDay }) });
      return;
    case "remove-event":
      d.events = d.events.filter((x) => x.id !== e.eventId);
      d.eventChanges = d.eventChanges.filter((c) => c.eventId !== e.eventId);
      return;
    case "horizon":
      if (e.start) d.horizon.start = e.start;
      if (e.end) {
        d.horizon.end = e.end;
        // a date ends it there, also when it was rolling on the same day
        delete d.horizon.rolling;
      }
      if (d.horizon.end < d.horizon.start) [d.horizon.start, d.horizon.end] = [d.horizon.end, d.horizon.start];
      return;
    case "restore-tasks": {
      const back = new Set(e.ids);
      d.dismissed = (d.dismissed ?? []).filter((id) => !back.has(id));
      if (!d.dismissed.length) delete d.dismissed;
      return;
    }
    case "routine-hours": {
      // Default's week is the plan's typical week; another routine gets a week of its own (from Default's) first
      const r = e.routine === DEFAULT_ROUTINE ? null : d.routines?.find((x) => x.id === e.routine);
      if (e.routine !== DEFAULT_ROUTINE && !r) return;
      const week = r ? (r.week ??= { weekday: [...d.capacity.weekday], ...(d.capacity.weekGrid && { weekGrid: [...d.capacity.weekGrid] }), ...(d.capacity.workCap && { workCap: [...d.capacity.workCap] }) }) : d.capacity;
      if (week.weekGrid) {
        // clock windows: the hours become the day's "at most"
        const cap = week.workCap ?? [null, null, null, null, null, null, null];
        cap[e.weekday] = e.hours;
        week.workCap = cap;
      } else week.weekday[e.weekday] = e.hours;
      return;
    }
    case "follow-routine": {
      let ranges = d.ranges ?? [];
      if (e.routine === DEFAULT_ROUTINE) {
        // back to the typical week: the days leave the ranges they were in (those keep their other days)
        ranges = ranges.flatMap((r) => {
          if (r.to < e.from || r.from > e.to) return [r];
          const keep: typeof ranges = [];
          if (r.from < e.from) keep.push(withoutUndefined({ ...r, to: addDays(e.from, -1), leave: undefined }));
          if (r.to > e.to) keep.push(withoutUndefined({ ...r, id: r.from < e.from ? newId() : r.id, from: addDays(e.to, 1), arrive: undefined }));
          return keep;
        });
      } else {
        // a range with the same dates is replaced; one inside or around it nests; one that partly
        // overlaps it stays, and the plan asks which one the shared days follow
        ranges = ranges.filter((r) => r.from !== e.from || r.to !== e.to);
        let id = e.routine;
        if (e.newName) {
          id = newId();
          (d.routines ??= []).push({ id, name: e.newName });
        }
        ranges = [...ranges, { id: newId(), routine: id, from: e.from, to: e.to, ...(e.label && { label: e.label }) }];
      }
      const ids = new Set(ranges.map((r) => r.id));
      d.overlaps = (d.overlaps ?? []).filter((o) => ids.has(o.a) && ids.has(o.b));
      if (ranges.length) d.ranges = ranges;
      else delete d.ranges;
      if (!d.overlaps.length) delete d.overlaps;
      return;
    }
    case "remove-range":
      d.ranges = (d.ranges ?? []).filter((r) => r.id !== e.id);
      d.overlaps = (d.overlaps ?? []).filter((o) => o.a !== e.id && o.b !== e.id);
      if (!d.ranges.length) delete d.ranges;
      if (!d.overlaps.length) delete d.overlaps;
      return;
    case "overlap":
      d.overlaps = [...(d.overlaps ?? []).filter((o) => !((o.a === e.a && o.b === e.b) || (o.a === e.b && o.b === e.a))), { a: e.a, b: e.b, pick: e.pick }];
      return;
    case "packing": {
      const r = (d.ranges ?? []).find((x) => x.id === e.rangeId);
      if (!r) return;
      if (!e.name) r.noPacking = true;
      else d.work.push({ id: newId(), name: e.name, color: "#94a3b8", demand: { kind: "fixed", hours: e.hours ?? 1 }, deadline: e.due, start: addDays(e.due!, -2) });
      return;
    }
  }
}

const withoutUndefined = <T extends object>(x: T): T => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T;

export interface EditPreview {
  added: { id: string; name: string }[];
  removed: { id: string; name: string }[];
  /** change in available hours over the plan (before buffer and approximate rules) */
  hours: number;
}

/** What applying the edits would change: generated tasks and available time. */
export function previewEdits(input: PlanInput, edits: ScheduleEdit[], newId: () => string): { after: PlanInput; preview: EditPreview } {
  const after = structuredClone(input);
  for (const e of edits) applyEdit(after, e, newId);
  const leaves = (p: PlanInput) => new Map(generatedWork(p).filter((w) => w.id.includes("@")).map((w) => [w.id, w.name]));
  const a = leaves(input);
  const b = leaves(after);
  // a split event renames its future tasks' ids; match those by name so they don't show as removed and added
  const removedNames = [...a].filter(([id]) => !b.has(id));
  const addedNames = [...b].filter(([id]) => !a.has(id));
  const left = new Map<string, number>();
  for (const [, n] of addedNames) left.set(n, (left.get(n) ?? 0) + 1);
  const removed = removedNames.filter(([, n]) => {
    const k = left.get(n) ?? 0;
    if (k > 0) {
      left.set(n, k - 1);
      return false;
    }
    return true;
  });
  const gone = new Map<string, number>();
  for (const [, n] of removedNames) gone.set(n, (gone.get(n) ?? 0) + 1);
  const added = addedNames.filter(([, n]) => {
    const k = gone.get(n) ?? 0;
    if (k > 0) {
      gone.set(n, k - 1);
      return false;
    }
    return true;
  });
  const total = (p: PlanInput) => compileCapacity(p).reduce((s, x) => s + x.concrete, 0);
  return {
    after,
    preview: {
      added: added.map(([id, name]) => ({ id, name })),
      removed: removed.map(([id, name]) => ({ id, name })),
      hours: Math.round((total(after) - total(input)) * 100) / 100,
    },
  };
}

// ───────────────────────── what the calendar shows ─────────────────────────

export interface DayOccurrence {
  eventId: string;
  title: string;
  category: string;
  project: string | null;
  kind: string | null;
  topic: string | null;
  start: string;
  end: string;
  /** when it is, for people: "22:00–05:00 next day"; on its later days "until 05:00, since…" */
  time: string;
  /** the same in one word: "22:00", "until 05:00" */
  at: string;
  /** an event across days (`start` and `end` are all of it): the date its change is kept under, and the day it starts */
  across?: { on: ISODate; date: ISODate };
  place?: string;
  /** `place` is this day's only */
  placeToday?: true;
  /** cancelled by a one-off change or a holiday; replaced = a test in the slot; moved = other hours */
  status: "normal" | "cancelled" | "holiday" | "replaced" | "moved";
  /** the usual title and hours, for replaced or moved ones */
  usual: { title: string; start: string; end: string };
  repeating: boolean;
  /** moved here from its usual day (status "moved"), or away to another day (status "cancelled") */
  movedFrom?: ISODate;
  movedTo?: ISODate;
}

export interface ScheduleDay {
  date: ISODate;
  inPlan: boolean;
  /** hours available that day (after events and dated changes), and in a typical week */
  hours: number | null;
  /** a List day: about that many, at no set times */
  list?: true;
  typical: number | null;
  occurrences: DayOccurrence[];
  holidays: PlanInput["holidays"];
  exceptions: PlanInput["capacity"]["exceptions"];
  markers: Marker[];
  /** commutes shed added between places that day */
  commutes: { start: string; end: string; from: string; to: string }[];
  /** the routine the day follows, when the plan has ranges (routines.ts) */
  routine?: DayRoutine;
}

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** What `scheduleDays` needs of the whole plan, once for however many days are asked for after. */
export interface ScheduleBase {
  cap: Map<ISODate, ReturnType<typeof compileCapacity>[number]>;
  typical: Map<ISODate, number>;
  labels: Map<string, { kind: string | null; topic: string | null }>;
}

/** The hours of every day of the plan, and the classes' kinds and topics, numbered from `from` (a topic counts the classes before it). */
export function scheduleBase(input: DayInput, from: ISODate, to: ISODate): ScheduleBase {
  const cap = new Map(compileCapacity(input).map((c) => [c.date, c]));
  const typicalInput = { ...input, capacity: { ...input.capacity, exceptions: [] }, holidays: [], eventChanges: [] };
  const typical = new Map(compileCapacity(typicalInput).map((c) => [c.date, c.concrete]));
  const labels: ScheduleBase["labels"] = new Map();
  for (const list of labeledOccurrences(input, from, to).values()) for (const o of list) labels.set(`${o.event.id}|${o.date}`, { kind: o.kind, topic: o.topic });
  return { cap, typical, labels };
}

/** Everything the Schedule calendar needs for the dates `from`..`to`; with `base` (the whole calendar's), only those days are worked out. */
export function scheduleDays(input: PlanInput, from: ISODate, to: ISODate, base = scheduleBase(input, from, to)): ScheduleDay[] {
  const { cap, typical, labels } = base;
  return dateRange(from, to).map((date) => {
    const occ = occurrencesOn(input, date, true).map((o): DayOccurrence => {
      const ev = by(input, o.eventId)!;
      const l = labels.get(`${o.eventId}|${date}`);
      return {
        eventId: o.eventId,
        title: o.title,
        category: o.category,
        project: ev.project ?? null,
        kind: l?.kind ?? ev.kind ?? null,
        topic: l?.topic ?? null,
        start: clock(o.span?.start ?? o.start),
        end: clock(o.span?.end ?? o.end),
        time: occurrenceLabel(o),
        at: startLabel(o),
        ...(o.span && { across: { on: o.span.on, date: o.span.date } }),
        ...((o.place ?? ev.place) && { place: o.place ?? ev.place }),
        ...(o.place && { placeToday: true as const }),
        status: o.cancelled === "holiday" ? "holiday" : o.cancelled ? "cancelled" : o.change === "replaced" ? "replaced" : o.change === "moved" ? "moved" : "normal",
        usual: { title: ev.title, start: ev.start, end: ev.end },
        repeating: ev.date === undefined,
        ...(o.movedFrom && { movedFrom: o.movedFrom }),
        ...(o.movedTo && { movedTo: o.movedTo }),
      };
    });
    const c = cap.get(date);
    return {
      date,
      inPlan: inRange(date, input.horizon.start, input.horizon.end),
      hours: c ? c.concrete : null,
      ...(c?.list && { list: true as const }),
      typical: typical.get(date) ?? null,
      occurrences: occ,
      holidays: input.holidays.filter((h) => inRange(date, h.from, h.to)),
      exceptions: input.capacity.exceptions.filter((x) => inRange(date, x.from, x.to)),
      markers: input.markers.filter((m) => m.date === date),
      commutes: commutesOn(input, date).map((c) => ({ start: clock(c.start), end: clock(c.end), from: c.commute!.from, to: c.commute!.to })),
      ...(hasRoutines(input) && { routine: routineOn(input, date) }),
    };
  });
}

/** Does the event happen on the date, before changes and ignoring the plan's range? */
export function eventOn(e: CalendarEvent, date: ISODate): boolean {
  if (e.date !== undefined) return e.date === date;
  if (e.everyDays && e.anchor && (date < e.anchor || Math.round((Date.parse(date) - Date.parse(e.anchor)) / 86_400_000) % e.everyDays !== 0)) return false;
  return (!!e.everyDays || !!e.weekdays?.includes(weekdayIndex(date))) && (!e.from || date >= e.from) && (!e.to || date <= e.to);
}
