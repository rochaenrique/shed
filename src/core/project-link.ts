import { addDays, formatShort, todayISO, type ISODate } from "./dates";
import { refDate } from "./date-ref";
import { findProject, projectOf } from "./projects";
import type { CalendarEvent, DateRef, Marker, PlanInput, Reminder, Work } from "./schema";

/**
 * Events, markers and reminders that belong to a project (DESIGN §3.9). The link is an id on the item
 * (`projectId`), for grouping, colour and navigation: the project's view lists them next to its tasks, an
 * event shows the project's tag, a task's panel shows the exam. It is display only: the solver never sees it,
 * so setting it plans nothing again (relabel.ts `labelOnly` ignores it).
 *
 * An event's older `project` (a name; the series and the work it generates) counts as a link too, so a
 * project's classes show with its exam. `projectId` wins when both are set.
 */
export type Linkable = { kind: "event"; id: string } | { kind: "marker"; id: string } | { kind: "reminder"; id: string };

type Links = Pick<PlanInput, "work" | "events" | "markers" | "reminders">;

/** The top-level group an id points at (a project that moved into another is found by its group), or undefined. */
const groupOf = (work: Work[], id: string | undefined): Work | undefined => (id ? projectOf(work, id) : undefined);

export function eventProject(input: Pick<PlanInput, "work">, e: Pick<CalendarEvent, "projectId" | "project">): Work | undefined {
  return groupOf(input.work, e.projectId) ?? (e.project ? findProject(input.work, e.project) : undefined);
}

export function markerProject(input: Pick<PlanInput, "work">, m: Pick<Marker, "projectId">): Work | undefined {
  return groupOf(input.work, m.projectId);
}

/** A reminder's own link, else its target's (a marker's project, or the project of the task it counts back from). */
export function reminderProject(input: Pick<PlanInput, "work" | "markers">, r: Pick<Reminder, "projectId" | "on">): Work | undefined {
  const own = groupOf(input.work, r.projectId);
  if (own) return own;
  const m = input.markers.find((x) => x.id === r.on);
  return m ? markerProject(input, m) : groupOf(input.work, r.on);
}

/** The id stored on an item, whether it still points at a project or not. */
export function linkOf(input: Links, ref: Linkable): string | undefined {
  const list: { id: string; projectId?: string }[] = ref.kind === "event" ? input.events : ref.kind === "marker" ? input.markers : input.reminders;
  return list.find((x) => x.id === ref.id)?.projectId;
}

/** Link (or, with `null`, unlink) one item; false when there is no such item or project. */
export function setProjectLink(d: Links, ref: Linkable, projectId: string | null): boolean {
  if (projectId !== null && !groupOf(d.work, projectId)) return false;
  const list: { id: string; projectId?: string }[] = ref.kind === "event" ? d.events : ref.kind === "marker" ? d.markers : d.reminders;
  const x = list.find((y) => y.id === ref.id);
  if (!x) return false;
  if (projectId === null) delete x.projectId;
  else x.projectId = groupOf(d.work, projectId)!.id;
  return true;
}

/**
 * The plan without links to projects that are gone (a deleted project, a work id that no longer exists): run on
 * every edit and on load, so no item keeps an id that points nowhere. The same object when nothing dangles.
 */
export function pruneProjectLinks<T extends Links>(p: T): T {
  const dangling = (x: { projectId?: string }) => x.projectId !== undefined && !groupOf(p.work, x.projectId);
  if (!p.events.some(dangling) && !p.markers.some(dangling) && !p.reminders.some(dangling)) return p;
  const drop = <X extends { projectId?: string }>(list: X[]): X[] =>
    list.some(dangling)
      ? list.map((x) => {
          if (!dangling(x)) return x;
          const { projectId: _, ...rest } = x;
          void _;
          return rest as X;
        })
      : list;
  return { ...p, events: drop(p.events), markers: drop(p.markers), reminders: drop(p.reminders) };
}

// ───────────── what a project holds ─────────────

export interface LinkedEvent {
  event: CalendarEvent;
  /** the one-off's day, or the next occurrence from today; null when it has none left */
  date: ISODate | null;
}
export interface LinkedMarker {
  marker: Marker;
}
export interface LinkedReminder {
  reminder: Reminder;
  /** the marker or task it counts back from, with its date */
  target: { title: string; date: ISODate | null };
}

export interface ProjectLinks {
  events: LinkedEvent[];
  markers: Marker[];
  reminders: LinkedReminder[];
}

type Dated = Pick<PlanInput, "work" | "events" | "markers" | "reminders" | "eventChanges" | "horizon">;

/** Everything linked to each project (by its id), soonest first (past and open-ended last): one pass over the plan. */
export function allProjectLinks(input: Dated, today: ISODate = todayISO()): Map<string, ProjectLinks> {
  const out = new Map<string, ProjectLinks>();
  const of = (id: string) => out.get(id) ?? (out.set(id, { events: [], markers: [], reminders: [] }), out.get(id)!);
  for (const event of input.events) {
    const p = event.projectId || event.project ? eventProject(input, event) : undefined;
    if (!p) continue;
    const d = refDate(input, { kind: "event", id: event.id }, today);
    of(p.id).events.push({ event, date: "date" in d ? d.date : null });
  }
  for (const m of input.markers) {
    const p = m.projectId ? markerProject(input, m) : undefined;
    if (p) of(p.id).markers.push(m);
  }
  for (const reminder of input.reminders) {
    const p = reminderProject(input, reminder);
    if (!p) continue;
    const m = input.markers.find((x) => x.id === reminder.on);
    const w = input.work.find((x) => x.id === reminder.on);
    of(p.id).reminders.push({ reminder, target: { title: m?.title ?? w?.name ?? reminder.on, date: m?.date ?? w?.deadline ?? null } });
  }
  const key = (d: ISODate | null) => (d === null ? "9999" : d < today ? `5${d}` : `0${d}`);
  for (const l of out.values()) {
    l.events.sort((a, b) => (key(a.date) < key(b.date) ? -1 : 1));
    l.markers.sort((a, b) => (key(a.date) < key(b.date) ? -1 : 1));
    l.reminders.sort((a, b) => (key(a.target.date) < key(b.target.date) ? -1 : 1));
  }
  return out;
}

/** Everything linked to one project. */
export function projectLinks(input: Dated, projectId: string, today: ISODate = todayISO()): ProjectLinks {
  return allProjectLinks(input, today).get(projectId) ?? { events: [], markers: [], reminders: [] };
}

export const hasLinks = (l: ProjectLinks) => l.events.length + l.markers.length + l.reminders.length > 0;

/** Whole days from `today` to `date` (0 = today, negative = past). */
export function daysUntil(date: ISODate, today: ISODate): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
}

export function countdownText(date: ISODate, today: ISODate): string {
  const n = daysUntil(date, today);
  return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `${n} days` : `${-n} days ago`;
}

const EXAM = /^(exam|test|final|midterm|quiz)s?$/i;
export const isExamCategory = (category: string | undefined) => EXAM.test((category ?? "").trim());

export interface Exam {
  kind: "marker" | "event";
  id: string;
  title: string;
  date: ISODate;
  time?: string;
}

/** The project's next exam from `today` on (a marker of kind exam, or an event in the category exam / test / final): its date and title. */
export function projectExam(input: Dated, projectId: string, today: ISODate = todayISO()): Exam | null {
  return examIn(projectLinks(input, projectId, today), today);
}

/** The next exam among links already found. */
export function examIn(l: ProjectLinks, today: ISODate): Exam | null {
  const found: Exam[] = [];
  for (const m of l.markers) if (m.kind === "exam" && m.date >= today) found.push({ kind: "marker", id: m.id, title: m.title, date: m.date, ...(m.time && { time: m.time }) });
  for (const { event: e, date } of l.events) if (date && date >= today && isExamCategory(e.category)) found.push({ kind: "event", id: e.id, title: e.title, date, time: e.start });
  found.sort((a, b) => (a.date + (a.time ?? "") < b.date + (b.time ?? "") ? -1 : 1));
  return found[0] ?? null;
}

/** "Exam · Jan 14 · 24 days" */
export function examText(e: Exam, today: ISODate): string {
  return `${e.title} · ${formatShort(e.date)} · ${countdownText(e.date, today)}`;
}

/** The exam shown with a task: its project's. */
export function examOfTask(input: Dated, taskId: string, today: ISODate = todayISO()): Exam | null {
  const g = projectOf(input.work, taskId);
  return g ? projectExam(input, g.id, today) : null;
}

export interface ExamDue {
  exam: Exam;
  /** "the day before" it, to store as the task's deadline reference */
  ref: DateRef;
  date: ISODate;
}

/**
 * The deadline to offer a task (or a project's new task) in one press: the day before its project's next exam, the
 * first one whose eve hasn't passed. It follows the exam, so moving the exam moves it. A repeating event's
 * reference names the occurrence, so it doesn't roll on to the next one.
 */
export function dueBeforeExam(input: Dated, taskOrProjectId: string, today: ISODate = todayISO()): ExamDue | null {
  const g = projectOf(input.work, taskOrProjectId);
  const exam = g ? examIn(projectLinks(input, g.id, today), addDays(today, 1)) : null;
  if (!exam) return null;
  const repeats = exam.kind === "event" && input.events.find((e) => e.id === exam.id)?.date === undefined;
  return { exam, ref: { kind: exam.kind, id: exam.id, days: -1, ...(repeats && { on: exam.date }) }, date: addDays(exam.date, -1) };
}

/** Items linked to a project: their kinds and ids, for the palette. */
export function linkedItems(input: Dated, projectId: string, today: ISODate = todayISO()): { ref: Linkable; title: string; date: ISODate | null }[] {
  const l = projectLinks(input, projectId, today);
  return [
    ...l.events.map((x) => ({ ref: { kind: "event" as const, id: x.event.id }, title: x.event.title, date: x.date })),
    ...l.markers.map((m) => ({ ref: { kind: "marker" as const, id: m.id }, title: m.title, date: m.date })),
    ...l.reminders.map((r) => ({ ref: { kind: "reminder" as const, id: r.reminder.id }, title: r.target.title, date: r.target.date })),
  ];
}
