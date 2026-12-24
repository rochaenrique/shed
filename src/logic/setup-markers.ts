import { MARKER_KINDS, markersToText, parseMarkersText, parseRemindersText, reminderTarget, remindersToText } from "@/core/markers";
import { markerProject, reminderProject, setProjectLink } from "@/core/project-link";
import { projectFinder } from "@/core/project-tag";
import type { Marker, PlanInput, Reminder, Work } from "@/core/schema";
import { uid } from "./ids";

/** Markers and the reminders that count back from them (or from a task's deadline), as Setup edits them: as text and as fields. */

// ---- as text ----

export const markersText = (markers: Marker[], work: Work[]) => markersToText(markers, work);
export const readMarkers = (text: string, markers: Marker[], work: Work[]) => parseMarkersText(text, markers, uid, projectFinder(work));
export function replaceMarkers(d: PlanInput, list: Marker[]) {
  d.markers = list;
  const ids = new Set(list.map((m) => m.id));
  // a task that followed a removed marker keeps its last date
  for (const w of d.work) if (w.deadlineMarker && !ids.has(w.deadlineMarker)) delete w.deadlineMarker;
  d.reminders = d.reminders.filter((r) => ids.has(r.on) || d.work.some((w) => w.id === r.on));
  for (const w of d.work) if (w.deadlineMarker) w.deadline = list.find((m) => m.id === w.deadlineMarker)!.date;
}

export const remindersText = (reminders: Reminder[], inputs: PlanInput) => remindersToText(reminders, inputs);
export const readReminders = (text: string, reminders: Reminder[], inputs: PlanInput) => parseRemindersText(text, reminders, inputs, uid, projectFinder(inputs.work));
export const replaceReminders = (d: PlanInput, list: Reminder[]) => void (d.reminders = list);

/** The days before of a reminder, as they are typed: "7, 1". */
export const daysBeforeText = (offsets: number[]) => offsets.join(", ");
/** "7, 1", "2w 0" → days before, largest first. */
export function readDays(t: string): number[] {
  const out = t
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((x) => (/^\d+w$/i.test(x) ? Number(x.slice(0, -1)) * 7 : Number(x.replace(/d$/i, ""))))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
  return [...new Set(out)].sort((a, b) => b - a);
}

// ---- one by one ----

/** What a marker can be. */
export const KINDS_OF_MARKER = MARKER_KINDS;

/** Changes one marker, if it's still there: the tasks that follow it move with it. */
export function editMarker(d: PlanInput, id: string, fn: (x: Marker) => void) {
  const x = d.markers.find((y) => y.id === id);
  if (!x) return;
  fn(x);
  // tasks that follow the marker move with it
  for (const w of d.work) if (w.deadlineMarker === id) w.deadline = x.date;
}
export function setMarkerTime(x: Marker, time: string) {
  if (time) x.time = time;
  else delete x.time;
}
/** Delete a marker: tasks that followed it keep their date, its reminders go. */
export function removeMarker(d: PlanInput, id: string) {
  for (const w of d.work) if (w.deadlineMarker === id) delete w.deadlineMarker;
  d.markers = d.markers.filter((x) => x.id !== id);
  d.reminders = d.reminders.filter((x) => x.on !== id);
}
/** Set (or with no days, remove) the days before on which a marker or a task's deadline reminds. */
export function remindBefore(d: PlanInput, on: string, offsets: number[]) {
  const r = d.reminders.find((x) => x.on === on);
  if (!offsets.length) d.reminders = d.reminders.filter((x) => x.on !== on);
  else if (r) r.offsets = offsets;
  else d.reminders.push({ id: uid(), on, offsets });
}

/** The project a marker is of, and the one a reminder is of (its own, else its marker's or its task's). */
export const projectOfMarker = (inputs: Pick<PlanInput, "work">, m: Marker) => markerProject(inputs, m);
export const projectOfReminder = (inputs: Pick<PlanInput, "work" | "markers">, r: Reminder) => reminderProject(inputs, r);
export const linkMarker = (d: PlanInput, id: string, projectId: string | null) => void setProjectLink(d, { kind: "marker", id }, projectId);
export const linkReminder = (d: PlanInput, id: string, projectId: string | null) => void setProjectLink(d, { kind: "reminder", id }, projectId);

/** What a reminder is for. */
export const reminderTitle = (inputs: PlanInput, r: Reminder) => reminderTarget(inputs, r.on)?.title ?? "(a removed task)";
