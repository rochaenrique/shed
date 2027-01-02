import { eventChangesToText } from "@/core/events-text";
import { addDays, formatShort, todayISO, WEEKDAY_SHORT, type ISODate } from "@/core/dates";
import { findEvents } from "@/core/event-query";
import { usualTime } from "@/core/events";
import { markerProject } from "@/core/project-link";
import { addWeekdayReminder, weekdayReminders } from "@/core/reminders";
import { repeatText } from "@/core/repeat";
import { routineName } from "@/core/routines";
import type { CalendarEvent, CapacityException, EventChange, Holiday, Marker, PlanInput, Reminder, Work } from "@/core/schema";
import { typedChanges } from "./capacity-changes";
import { categoryColor, ruleColor } from "./colors";
import { cyclesIn, type Cycle } from "./cycles";
import { exceptionValue } from "./labels";
import { newCycleStart as newDate } from "./plan-edits";
import { DEFAULT_ROUTINE, routineColor, routineRows, type Range } from "./routines";
import { reminderTitle } from "./setup-markers";

/**
 * The Setup lists (Events, Markers & changes, Routines): the rows of each with a search `q`, and what its "New…" adds.
 * A row is one thing (`item`) in a line; its editor is the view's.
 */

export interface SetupRow<T> {
  key: string;
  title: string;
  meta: string;
  /** a colour dot before the title */
  dot?: string;
  item: T;
}

/** Every word is in one of the parts. */
const hasWords = (q: string, ...parts: (string | undefined)[]) => {
  const hay = parts.filter(Boolean).join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};
const span = (from: ISODate, to: ISODate) => (from === to ? formatShort(from) : `${formatShort(from)} – ${formatShort(to)}`);
const days = (w: number[] | undefined) => (w ?? []).map((d) => WEEKDAY_SHORT[d]).join(" ");

// ---- Events ----

/** When an event happens, in a few words. */
export const eventWhenText = (e: CalendarEvent) =>
  `${e.date ? formatShort(e.date) : e.cycle ? `day ${e.cycle.day + 1} of ${e.everyDays} (${e.cycle.name})` : e.everyDays ? `every ${e.everyDays} days` : days(e.weekdays)} ${usualTime(e)}`;

/** Repeating ones first, by day of the week and time; then single dates in order. */
const eventOrder = (a: CalendarEvent, b: CalendarEvent) =>
  Number(!!a.date) - Number(!!b.date) || (a.date ?? "").localeCompare(b.date ?? "") || (a.weekdays?.[0] ?? 9) - (b.weekdays?.[0] ?? 9) || a.start.localeCompare(b.start);

/** An event's colour: by the plan's rules, else its category's. */
export const eventDot = (rules: PlanInput["colorRules"], e: CalendarEvent) => ruleColor(rules, e) ?? categoryColor(e.category);

export function eventRows(q: string, inputs: PlanInput): SetupRow<CalendarEvent>[] {
  // a search by date, order, category or project ("exams in january", "#SO") goes by when they happen
  const found = q ? findEvents(q, inputs, todayISO(), { limit: 1000 }) : null;
  const byDate = found && found.query.applies && !found.query.error && found.query.chips.some((c) => !c.text) ? new Set(found.hits.filter((h) => h.kind === "event").map((h) => h.id)) : null;
  return inputs.events
    .filter((e) => (byDate ? byDate.has(e.id) : hasWords(q, e.title, e.category, e.project, e.kind)))
    .sort(eventOrder)
    .map((e) => ({ key: e.id, title: e.title, meta: [e.category, e.project, eventWhenText(e)].filter(Boolean).join(" · "), dot: eventDot(inputs.colorRules, e), item: e }));
}
export const addEvent = (d: PlanInput, id: string) => void d.events.push({ id, title: "New event", category: "", weekdays: [0], start: "18:00", end: "19:00" });

// ---- Markers & changes ----

export const markerRows = (q: string, inputs: PlanInput): SetupRow<Marker>[] =>
  [...inputs.markers]
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((m) => hasWords(q, m.title, m.kind, m.date, markerProject(inputs, m)?.name))
    .map((m) => ({ key: m.id, title: m.title, meta: [m.kind, markerProject(inputs, m)?.name, `${formatShort(m.date)}${m.time ? ` ${m.time}` : ""}`].filter(Boolean).join(" · "), item: m }));
/** The date a new thing gets: today, once the plan has started. */
export const addMarker = (d: PlanInput, inputs: PlanInput, id: string) => void d.markers.push({ id, date: newDate(inputs), title: "New marker", kind: "other" });

/** Those that count back from a task's deadline (a marker's are with the marker), then those on weekdays. */
export const reminderRows = (q: string, inputs: PlanInput): SetupRow<{ before: Reminder } | { weekly: Work }>[] =>
  [
    ...inputs.reminders
      .filter((r) => !inputs.markers.some((m) => m.id === r.on))
      .map((r) => ({ key: r.id, title: reminderTitle(inputs, r), meta: `${r.offsets.join(", ")} days before its deadline`, item: { before: r } })),
    ...weekdayReminders(inputs.work).map((w) => ({ key: w.id, title: w.name, meta: `${w.reminder?.minutes ? `${w.reminder.minutes}m · ` : ""}${repeatText(w.repeat!)}`, item: { weekly: w } })),
  ].filter((r) => hasWords(q, r.title, r.meta, "reminder"));
/** On every day, five minutes. */
export const addReminder = (d: PlanInput, id: string) => void addWeekdayReminder(d, id, "New reminder", [0, 1, 2, 3, 4, 5, 6], 5);

export function changeRows(q: string, inputs: PlanInput): SetupRow<EventChange>[] {
  const eventById = new Map(inputs.events.map((e) => [e.id, e]));
  return [...inputs.eventChanges]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((c) => {
      const ev = eventById.get(c.eventId);
      const what = c.cancel ? "cancelled" : c.title !== undefined || c.category !== undefined ? `→ ${c.title ?? ""}` : c.start || c.end ? `${c.start ?? ev?.start ?? ""}–${c.end ?? ev?.end ?? ""}` : ev ? eventChangesToText([c], [ev]).replace(/^.*?: /, "") : "";
      return { key: c.id, title: `${ev?.title ?? "?"} ${what}`, meta: formatShort(c.date), item: c };
    })
    .filter((r) => hasWords(q, r.title, r.meta, "change"));
}
/** The first event cancelled, to change from there. */
export const addChange = (d: PlanInput, inputs: PlanInput, id: string) => void d.eventChanges.push({ id, eventId: d.events[0].id, date: newDate(inputs), cancel: true });

/** The categories events have, for a holiday to cancel. */
export const categoriesOfEvents = (inputs: PlanInput) => [...new Set(inputs.events.map((e) => e.category).filter(Boolean))];
export const holidayRows = (q: string, inputs: PlanInput): SetupRow<Holiday>[] =>
  [...inputs.holidays]
    .sort((a, b) => a.from.localeCompare(b.from))
    .filter((h) => hasWords(q, h.label, h.categories.join(" "), h.from, "holiday"))
    .map((h) => ({ key: h.id, title: `${h.label || "Holiday"} (no ${h.categories.join(", ")})`, meta: span(h.from, h.to), item: h }));
export const addHoliday = (d: PlanInput, inputs: PlanInput, id: string) => void d.holidays.push({ id, from: newDate(inputs), to: newDate(inputs), categories: [categoriesOfEvents(inputs)[0] ?? "class"], label: "" });

/** Days painted on the calendar are known changes too, but no rows: they are cleared together. */
const isPaint = (e: CapacityException) => e.id.startsWith("paint-");
export const paintedCount = (inputs: PlanInput) => inputs.capacity.exceptions.filter(isPaint).length;
export const clearPaint = (d: PlanInput) => void (d.capacity.exceptions = d.capacity.exceptions.filter((e) => !isPaint(e)));
export const knownRows = (q: string, inputs: PlanInput): SetupRow<CapacityException>[] =>
  typedChanges(inputs)
    .map((ex) => ({ key: ex.id, title: ex.label || "Change", meta: `${exceptionValue(ex)} · ${span(ex.from, ex.to)}`, item: ex }))
    .filter((r) => hasWords(q, r.title, r.meta));
/** Two days off. */
export const addKnown = (d: PlanInput, inputs: PlanInput, id: string) => void d.capacity.exceptions.push({ id, from: newDate(inputs), to: addDays(newDate(inputs), 1), op: "set", value: 0, label: "Trip" });

// ---- Routines ----

/** `rows`: routines.ts `routineRows`. */
export const routineLines = (q: string, rows: ReturnType<typeof routineRows>): SetupRow<(typeof rows)[number]>[] =>
  rows
    .filter((r) => hasWords(q, r.name, "routine"))
    .map((r) => ({ key: `routine-${r.id}`, title: r.name, meta: r.isDefault ? "days no range covers" : `${r.ranges} ${r.ranges === 1 ? "range" : "ranges"}`, dot: r.color, item: r }));

export const rangeRows = (q: string, inputs: PlanInput): SetupRow<Range>[] =>
  [...(inputs.ranges ?? [])]
    .sort((a, b) => a.from.localeCompare(b.from))
    .filter((g) => hasWords(q, routineName(inputs, g.routine), g.label, g.from, "range"))
    .map((g) => ({
      key: `range-${g.id}`,
      title: `${routineName(inputs, g.routine)}${g.label ? ` · ${g.label}` : ""}`,
      meta: span(g.from, g.to),
      dot: g.routine === DEFAULT_ROUTINE ? undefined : routineColor(inputs, g.routine),
      item: g,
    }));

export const cycleRows = (q: string, inputs: PlanInput): SetupRow<Cycle>[] =>
  cyclesIn(inputs.events)
    .filter((c) => hasWords(q, c.name, "cycle"))
    .map((c) => ({ key: `cycle-${c.ids[0]}`, title: c.name, meta: `every ${c.length} days from ${formatShort(c.start)}`, item: c }));
