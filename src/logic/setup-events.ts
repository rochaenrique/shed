import { daysBetweenInclusive } from "@/core/dates";
import { setEndDay, setTimes } from "@/core/events";
import { eventChangesToText, eventsToText, holidaysToText, parseEventChangesText, parseEventsText, parseHolidaysText } from "@/core/events-text";
import { eventProject, setProjectLink } from "@/core/project-link";
import { projectFinder } from "@/core/project-tag";
import { eventOn } from "@/core/schedule-edits";
import type { CalendarEvent, EventChange, Holiday, PlanInput, Work } from "@/core/schema";
import { uid } from "./ids";

/**
 * The events, their one-off changes and the holidays, as Setup edits them: as text (every view's "Text") and one by
 * one, as fields. The edits of one thing (`x`) are made on the draft's own, found with `editEvent` and the like.
 */

// ---- as text ----

export const eventsText = (events: CalendarEvent[], horizon: PlanInput["horizon"], work: Work[]) => eventsToText(events, horizon, work);
export const readEvents = (text: string, events: CalendarEvent[], work: Work[]) => parseEventsText(text, events, uid, projectFinder(work));
export function replaceEvents(d: PlanInput, list: CalendarEvent[]) {
  d.events = list;
  // changes to events that no longer exist go too
  const ids = new Set(list.map((e) => e.id));
  d.eventChanges = d.eventChanges.filter((c) => ids.has(c.eventId));
}

export const changesText = (changes: EventChange[], events: CalendarEvent[]) => eventChangesToText(changes, events);
export const readChanges = (text: string, changes: EventChange[], events: CalendarEvent[]) => parseEventChangesText(text, changes, events, uid);
export const replaceChanges = (d: PlanInput, list: EventChange[]) => void (d.eventChanges = list);

export const holidaysText = (holidays: Holiday[]) => holidaysToText(holidays);
export const readHolidays = (text: string, holidays: Holiday[]) => parseHolidaysText(text, holidays, uid);
export const replaceHolidays = (d: PlanInput, list: Holiday[]) => void (d.holidays = list);

// ---- one event ----

/** Changes one event, if it's still there. */
export function editEvent(d: PlanInput, id: string, fn: (x: CalendarEvent) => void) {
  const x = d.events.find((y) => y.id === id);
  if (x) fn(x);
}
/** Deletes events, with their one-off changes. */
export function removeEvent(d: PlanInput, id: string) {
  d.events = d.events.filter((x) => x.id !== id);
  d.eventChanges = d.eventChanges.filter((c) => c.eventId !== id);
}
/** The project an event is of. */
export const projectOfEvent = (inputs: Pick<PlanInput, "work">, e: CalendarEvent) => eventProject(inputs, e);
export const linkEvent = (d: PlanInput, id: string, projectId: string | null) => void setProjectLink(d, { kind: "event", id }, projectId);

export function setEventPlace(x: CalendarEvent, place: string | undefined | null) {
  if (place) x.place = place;
  else delete x.place;
}
/** On one date (the plan's first, to begin with), or each week (on Mondays, to begin with). */
export function setEventOnce(x: CalendarEvent, once: boolean, planStart: string) {
  if (once) {
    x.date = planStart;
    delete x.everyDays;
    delete x.anchor;
    delete x.cycle;
    delete x.weekdays;
  } else {
    delete x.date;
    x.weekdays = [0];
    // only an event on one date ends on another day
    setEndDay(x, 0);
  }
}
export const setEventTimes = (x: CalendarEvent, t: { start?: string; end?: string }) => setTimes(x, t);
/** An event on one date ends on this one. */
export const setEventEndDate = (x: CalendarEvent, date: string) => setEndDay(x, daysBetweenInclusive(x.date!, date) - 1);
export function setEventFlex(x: CalendarEvent, flex: CalendarEvent["flex"] | null) {
  if (flex) x.flex = flex;
  else delete x.flex;
}
/** Drawn as a small flag. */
export const setEventFlag = (x: CalendarEvent, on: boolean) => void (on ? (x.marker = true) : delete x.marker);
/** It comes after every event that matches; nothing: at its own time. */
export function setEventFollows(x: CalendarEvent, match: string) {
  if (match.trim()) x.follows = { ...x.follows, match };
  else delete x.follows;
}
/** On a day with nothing to follow: nothing, instead of its own time. */
export const setFollowsOnly = (x: CalendarEvent, only: boolean) => void (x.follows = { ...x.follows!, only: only || undefined });
export function setPrefersAfter(x: CalendarEvent, match: string) {
  if (match.trim()) x.prefersAfter = match;
  else delete x.prefersAfter;
}

// ---- a one-off change ----

/** Changes one one-off change, if it's still there. */
export function editChange(d: PlanInput, id: string, fn: (x: EventChange) => void) {
  const x = d.eventChanges.find((y) => y.id === id);
  if (x) fn(x);
}
export const removeChange = (d: PlanInput, id: string) => void (d.eventChanges = d.eventChanges.filter((x) => x.id !== id));

export type ChangeKind = "cancel" | "replace" | "time";
/** What a change does: cancels, puts something else in its place, or gives other hours. */
export const changeKind = (c: EventChange): ChangeKind => (c.cancel ? "cancel" : c.title !== undefined || c.category !== undefined ? "replace" : "time");
/** Another kind of change of `ev`, from its start. */
export function setChangeKind(x: EventChange, kind: ChangeKind, ev: CalendarEvent | undefined) {
  delete x.cancel;
  delete x.title;
  delete x.category;
  delete x.start;
  delete x.end;
  if (kind === "cancel") x.cancel = true;
  else if (kind === "replace") {
    x.title = `${ev?.title ?? ""} test`;
    x.category = "exam";
  } else if (ev) x.start = ev.start;
}
/** Other hours that day; the usual one isn't written down. */
export const setChangeTime = (x: EventChange, side: "start" | "end", at: string, ev: CalendarEvent) => void (at === ev[side] ? delete x[side] : (x[side] = at));
/** Whether the changed event is on that date at all: a change of a day without it does nothing. */
export const changeApplies = (ev: CalendarEvent | undefined, date: string) => (ev ? eventOn(ev, date) : false);

// ---- a holiday ----

/** Changes one holiday, if it's still there. */
export function editHoliday(d: PlanInput, id: string, fn: (x: Holiday) => void) {
  const x = d.holidays.find((y) => y.id === id);
  if (x) fn(x);
}
export const removeHoliday = (d: PlanInput, id: string) => void (d.holidays = d.holidays.filter((x) => x.id !== id));
/** One end of its dates; the other goes with it when it would be past it. */
export const setHolidayFrom = (x: Holiday, v: string) => void ((x.from = v), v > x.to && (x.to = v));
export const setHolidayTo = (x: Holiday, v: string) => void ((x.to = v), v < x.from && (x.from = v));
/** Whether it cancels a category; it always cancels at least one. */
export function setHolidayCategory(x: Holiday, category: string, on: boolean) {
  const next = on ? [...x.categories, category] : x.categories.filter((y) => y !== category);
  if (next.length) x.categories = next;
}
