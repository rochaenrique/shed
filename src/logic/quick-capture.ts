import { applyCapture, describeCapture, dueWhy, findParent, isInbox, parseCapture, whenWords, type Capture } from "@/core/capture";
import { formatShort, type ISODate } from "@/core/dates";
import { withTime } from "@/core/due-time";
import type { LogEntry } from "@/core/log";
import { dueBeforeExam } from "@/core/project-link";
import { findProject } from "@/core/projects";
import { onItsDates, repeatText } from "@/core/repeat";
import type { Schedule } from "@/core/schedule";
import { parseWorkDuring } from "@/core/schedule-command";
import { applyEdit, describeEdit, type ScheduleEdit } from "@/core/schedule-edits";
import type { PlanInput, Work } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, projectRows, taskRows, type TaskRow } from "@/core/task-rows";
import { ancestors, placeWork } from "@/core/work";
import { PALETTE, uid } from "./ids";
import type { CheckingIn } from "./today-checkins";

export { describeCapture, whenWords };
/** Add a task: what a typed line says, with what was clicked on top; what it completes to; and adding it. */

/** An exact place in the tree: its parent and the part it goes before. */
export interface CapturePlace {
  parent: string | undefined;
  before: string | undefined;
}

/** A line as Add a task reads it in this plan; null when there's no task in it. */
export const readTaskLine = (text: string, inputs: PlanInput, today: ISODate, nowMinute: number): Capture | null => parseCapture(text, today, inputs.work, { nowMinute, places: (inputs.places ?? []).map((x) => x.name), plan: inputs });

/** What a line says, where the plan isn't known (the desktop app's capture window). */
export function lineSays(text: string, today: ISODate): string | null {
  const c = parseCapture(text, today);
  return c && describeCapture(c);
}

/** A part of a line that can be taken out of it: a value's key, or "project" (every #word). */
export type Said = Exclude<keyof Capture, "name" | "parentRef" | "projects" | "whenAfter" | "range"> | "project";
/** What may change with a value because it came from it: "by 18:00" is today's, "for 3 days" repeats every day. */
const COMES_WITH: Partial<Record<Said, (keyof Capture)[]>> = {
  hours: ["range"],
  date: ["due", "from", "when", "whenAfter", "until"],
  time: ["date", "due", "from"],
  by: ["date", "due"],
  later: ["due", "from", "time"],
  when: ["whenAfter", "date"],
  repeat: ["due", "from", "date", "until", "reminder"],
  until: ["repeat", "date"],
  reminder: ["due", "from", "date", "meeting", "rough"],
  rough: ["reminder"],
};
/**
 * The line without the words that say one value: the shortest run of words whose loss takes that value and nothing
 * else, the name included. Null when the words say more than that ("Buy milk after class", where no day has one).
 */
export function takeOut(text: string, key: Said, read: (text: string) => Capture | null): string | null {
  const words = text.trim().split(/\s+/);
  if (key === "project") return words.filter((w) => !/^#\S/.test(w)).join(" ");
  const was = read(text);
  if (!was?.[key]) return null;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const loose = new Set<string>([key, ...(COMES_WITH[key] ?? [])]);
  // a value it falls back to: "fri" out of "fri 15:00" leaves today at 15:00
  let other: string | null = null;
  for (let n = 1; n < words.length; n++)
    for (let i = words.length - n; i >= 0; i--) {
      const rest = [...words.slice(0, i), ...words.slice(i + n)].join(" ");
      const now = read(rest);
      if (!now || [...new Set([...Object.keys(was), ...Object.keys(now)])].some((k) => !loose.has(k) && !same(was[k as keyof Capture], now[k as keyof Capture]))) continue;
      if (!now[key]) return rest;
      // "next" out of "next friday" is another day it says, not a day it falls back to
      if (other === null && !same(was[key], now[key]) && takeOut(rest, key, read) === null) other = rest;
    }
  return other;
}
/** What the × on a value does: the words that say it leave the line, and what was clicked is dropped. */
export function clearSaid(text: string, extra: Partial<Capture>, key: Said, read: (text: string) => Capture | null): { text: string; extra: Partial<Capture> } {
  const keys: (keyof Capture)[] = key === "project" ? ["parentRef", "projects"] : key === "hours" ? ["hours", "range"] : [key];
  const kept = Object.fromEntries(Object.entries(extra).filter(([k]) => !keys.includes(k as keyof Capture))) as Partial<Capture>;
  const rest = takeOut(text, key, read);
  if (rest !== null) return { text: rest, extra: kept };
  // its words can't go alone: only the value does
  const says = read(text);
  return { text, extra: { ...kept, ...Object.fromEntries(keys.filter((k) => says?.[k]).map((k) => [k, undefined])) } };
}

/** The tasks lately finished or worked on, newest first, one of each name: pressed, they fill in a new one like it. */
export function recentTasks(inputs: PlanInput, log: LogEntry[], n = 5): Work[] {
  const byId = new Map(inputs.work.map((w) => [w.id, w]));
  const out = new Map<string, Work>();
  for (const e of [...log].sort((a, b) => b.at - a.at)) {
    if (out.size >= n) break;
    if (e.kind !== "done" && !(e.kind === "checkin" && e.hours > 0)) continue;
    const w = byId.get(e.workId);
    if (w?.name && !w.reminder && !w.repeat && !out.has(w.name) && !inputs.work.some((x) => x.parent === w.id)) out.set(w.name, w);
  }
  return [...out.values()];
}
/** The length one of those had, when it was a plain number of hours. */
export const recentHours = (w: Work): number | undefined => (w.demand.kind === "fixed" && w.demand.hours > 0 ? w.demand.hours : undefined);

/** What was clicked, on top of what the line says. What was `prefilled` (from a similar task) only fills what the line doesn't say. */
export function withClicked(parsed: Capture | null, extra: Partial<Capture>, prefilled: Partial<Capture>, today: ISODate): { clicked: Partial<Capture>; c: Capture | null } {
  const clicked = Object.fromEntries(Object.entries(extra).filter(([k, v]) => !(parsed?.[k as keyof Capture] && v === prefilled[k as keyof Capture]))) as Partial<Capture>;
  return { clicked, c: parsed ? { ...parsed, ...clicked, ...(clicked.by && !clicked.date && !parsed.date && { date: today }) } : null };
}

/** The task or project a capture goes in, when the plan has it. */
export const captureParent = (work: Work[], c: Capture | null): Work | undefined => (c ? findParent(work, c.parentRef) : undefined);
/** Naming this project makes it: there's none called that yet. */
export const isNewProject = (work: Work[], name: string) => !findProject(work, name);
/** The next exam of the project it goes in, offered as its deadline in one press; none for what has a time or repeats. */
export const examToMeet = (inputs: PlanInput, project: string | undefined, c: Capture | null, today: ISODate) => (project && c && !c.reminder && !c.repeat && !c.time && !c.later ? dueBeforeExam(inputs, project, today) : null);

/** "Thesis › Chapter 2, before Edit": the place chosen in the tree. */
export function capturePlaceText(work: Work[], place: CapturePlace): string {
  const path = place.parent ? [...ancestors(work, place.parent).reverse(), work.find((w) => w.id === place.parent)].map((w) => w?.name).join(" › ") : "top level";
  const before = place.before ? work.find((w) => w.id === place.before)?.name : undefined;
  return before ? `${path}, before ${before}` : `${path}, last`;
}

/** "Fri Dec 11 · the day before Exam": a deadline that follows something. */
export const dueText = (due: NonNullable<Capture["due"]>) => `${withTime(formatShort(due.date), due.time)} · ${dueWhy(due)}`;
/** How a capture that repeats does. */
export const captureRepeat = (c: Capture, repeat: NonNullable<Capture["repeat"]>) => repeatText(c.reminder ? repeat : onItsDates(repeat));
/** With so little said (no length, due date or link) it goes to the inbox. */
export const goesToInbox = (c: Capture) => isInbox(c);

/** "work during Lunch at 50%": not a task but a change to today's event; null for any other line. */
export function readDuring(text: string, inputs: PlanInput, today: ISODate): { ok: true; edits: ScheduleEdit[]; says: string } | { ok: false; error: string } | null {
  const r = parseWorkDuring(text, inputs, today);
  return r && (r.ok ? { ok: true, edits: r.edits, says: describeEdit(inputs, r.edits[0]) } : { ok: false, error: r.error });
}
/** Changes to events' days; one to today re-plans the rest of it. */
export function applyDuring(d: PlanInput, edits: ScheduleEdit[], today: ISODate) {
  for (const e of edits) applyEdit(d, e, uid);
  if (edits.some((e) => "date" in e && e.date === today)) d.replanFrom = today;
}

/** Adds the task, in its project or at an exact place in the tree, which wins over `#project`. Its id. */
export function addCapture(d: PlanInput, c: Capture, today: ISODate, nowMinute: number, place: CapturePlace | null = null): string {
  const made = applyCapture(d, place ? { ...c, parentRef: undefined, projects: undefined } : c, uid, PALETTE[d.work.filter((w) => !w.parent).length % PALETTE.length], PALETTE, { today, nowMinute });
  if (!place) return made.id;
  d.work = placeWork(d.work, made.id, place.parent, place.before);
  // it takes its new parent's color, as a task added there does
  const p = place.parent ? d.work.find((w) => w.id === place.parent) : undefined;
  const m = d.work.find((w) => w.id === made.id);
  if (p && m) m.color = p.color;
  return made.id;
}
/** A new task typed over a List day's list ("Write the letter 1h"): with nothing said of its length nobody knows it, and it's on the list all the same. */
export function readForDay(text: string, inputs: PlanInput, today: ISODate, nowMinute: number): Capture | null {
  const c = text.trim() ? readTaskLine(text, inputs, today, nowMinute) : null;
  return c && (isInbox(c) ? { ...c, rough: { noLength: true } } : c);
}
/** Adds it, and puts it on that day: all of it when it's short, else an hour. One that repeats or only reminds goes by its own dates. */
export function addForDay(p: Pick<CheckingIn, "update" | "resolve" | "date" | "today" | "now">, c: Capture) {
  p.update((d) => {
    const id = addCapture(d, c, p.today, p.now);
    const w = d.work.find((x) => x.id === id);
    if (w && !w.reminder && !w.repeat && !c.time && w.demand.kind === "fixed" && w.demand.hours > 0) d.locks.push({ workId: id, date: p.date, hours: w.demand.hours <= 1.5 ? Math.ceil(w.demand.hours * 4 - 1e-6) / 4 : 1 });
    if (p.date === p.today) d.replanFrom = p.today;
  });
  if (p.date === p.today) p.resolve();
}
/** What adding it is answered with, where the plan isn't in sight. */
export const addedSays = (work: Work[], c: Capture) => `Added ${describeCapture(c, findParent(work, c.parentRef)?.name)}`;

/** The tasks another can be linked to: open and planned. */
export const linkable = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, minute: number): TaskRow[] => taskRows(inputs, sched, log, today, { minute }).filter((r) => !r.done && r.status === "next");
/** Those a search finds. */
export const linkableFound = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, minute: number, q: string, mode: SearchMode): TaskRow[] =>
  taskRows(inputs, sched, log, today, { minute }).filter((r) => !r.done && r.status === "next" && matches(r, q, mode, today, inputs));
/** The projects to choose from, with what is open in each. */
export const projectChoices = (inputs: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate) => projectRows(inputs, taskRows(inputs, sched, log, today));

/** What the end of the line completes to (like @ mentions), and the capture and text that picking one leaves. */
export interface Completion {
  key: string;
  label: string;
  detail: string;
  set: Partial<Capture>;
  text: string;
}

/**
 * After "before" / "after" the rest is a task to find, and after "#" a project. `closed`: the lists closed, by where
 * their keyword is ("12:before", "#12"), so typing on doesn't reopen them; `keys` are those of the ones here.
 */
export function completions(text: string, parsed: Capture | null, all: TaskRow[], closed: string[], inputs: PlanInput, mode: SearchMode, today: ISODate): { keys: string[]; list: Completion[] } {
  const relM = text.match(/(?:^|\s)(before|after|antes de|despu[eé]s de)\s+([^#!]*)$/i);
  // the space after "before" / "after" is enough to open the list (an empty query lists everything)
  const relKey = relM ? `${relM.index}:${relM[1].toLowerCase()}` : null;
  const relQ = relM && !closed.includes(relKey!) ? relM[2] : null;
  const resolved = relQ !== null && relQ.trim() !== "" && parsed && (parsed.before ?? parsed.after) && all.some((r) => r.w.name.toLowerCase() === relQ.trim().toLowerCase());
  const tagM = text.match(/(?:^|\s)#(\S*)$/);
  const tagKey = tagM ? `#${tagM.index}` : null;
  const tasks = relQ !== null && !resolved && !parsed?.due && !parsed?.from ? all.filter((r) => matches(r, relQ, mode, today, inputs)).slice(0, 8) : [];
  const projects = tagM && !closed.includes(tagKey!) ? projectRows(inputs, all).filter((x) => x.p.name.toLowerCase().startsWith(tagM[1].toLowerCase())).slice(0, 6) : [];
  return {
    keys: [relKey, tagKey].filter((k) => k !== null),
    list: [
      ...tasks.map((r): Completion => {
        const task = { id: r.w.id, name: r.w.name };
        return {
          key: r.w.id,
          label: r.w.name,
          detail: [r.project?.name, r.deadline && `due ${withTime(formatShort(r.deadline), r.deadlineTime)}`].filter(Boolean).join(" · "),
          set: /^(before|antes de)$/i.test(relM![1]) ? { before: task, after: undefined } : { after: task, before: undefined },
          text: text.slice(0, relM!.index).trimEnd() + " ",
        };
      }),
      ...projects.map(({ p, open }): Completion => ({
        key: p.id,
        label: `#${p.name}`,
        detail: `${open} open`,
        set: { parentRef: p.name, projects: undefined },
        text: text.slice(0, tagM!.index).trimEnd() + " ",
      })),
    ],
  };
}
