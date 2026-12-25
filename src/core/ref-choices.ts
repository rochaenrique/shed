/**
 * The dated things to pick while a deadline or start is typed (DESIGN §3.8), one list for the palette and the date
 * field: events, markers and tasks whose name has the words typed so far, with their date and the day the field
 * would get. Before any letter: what comes next. A trip, a holiday or a labelled change (trips.ts) is one of them.
 */
import { addDays, type ISODate } from "./dates";
import { circles, entities, offsetDays, refDate, type Ent, type RefInput } from "./date-ref";
import { originOf } from "./events";
import { eventProject, isExamCategory, markerProject } from "./project-link";
import { projectOf } from "./projects";
import { readDateText } from "./quick-time";
import type { DateRef } from "./schema";
import { fold } from "./task-query";
import { periods, periodText, tripPhrase, type Period } from "./trips";

export interface RefChoice {
  kind: DateRef["kind"];
  id: string;
  name: string;
  /** what it is, for its row: "exam", "event", "marker", "task", "trip"… */
  what: string;
  /** its own day (a repeating event: its next one, a task: its deadline) and time */
  at: ISODate;
  atTime?: string;
  /** what the field would hold: a repeating event's reference names the occurrence, so it doesn't roll on */
  ref: DateRef;
  date: ISODate;
  time?: string;
  /** the whole text with this name filled in, to go on typing ("+ 1 week") */
  text: string;
}

/** `none`: what was typed for a name, when nothing has it. */
export interface RefChoices {
  list: RefChoice[];
  none?: string;
}

export interface ChoiceContext {
  input: RefInput;
  today: ISODate;
  field: "deadline" | "start";
  /** the tasks it is for: their project's things come first, and nothing that waits on their own dates is offered */
  ids?: string[];
}

const KEYWORD = /^(.*\b(?:before|after|of|from|next|marker|event|task)\s+)?([^+*/()]*)$/i;

/** What is typed before the name: how far from it the day is, and which kind or end of it. Null: not a form of ours. */
function readHead(head: string): { days: number; edge?: "start" | "end"; only?: DateRef["kind"]; text: string } | null {
  let h = head.trim().replace(/\s+/g, " ");
  let only: DateRef["kind"] | undefined;
  const k = h.match(/^(.*?)\s?\b(marker|event|task)$/i);
  if (k) [h, only] = [k[1], k[2].toLowerCase() as DateRef["kind"]];
  const next = h.match(/^(.*?)\s?\b(?:the )?next$/i);
  if (next) [h, only] = [next[1], "event"];
  let edge: "start" | "end" | undefined;
  const of = h.match(/^(.*?)\s?\b(?:the )?(start|first day|beginning|end|last day|deadline|due date|finish|day) of$/i);
  if (of) {
    h = of[1];
    edge = /^(start|first day|beginning)$/i.test(of[2]) ? "start" : /^(end|last day|finish)$/i.test(of[2]) ? "end" : undefined;
  }
  const extra = { ...(edge && { edge }), ...(only && { only }) };
  if (!h) return { days: 0, ...extra, text: head };
  const rel = h.match(/^(.*?)\s?\b(before|after)$/i);
  if (!rel) return null;
  // "before " alone is the day before
  const days = rel[1] ? offsetDays(rel[1]) : 1;
  if (days === null) return null;
  return { days: rel[2].toLowerCase() === "before" ? -days : days, ...extra, text: rel[1] ? head : `the day ${head.trimStart()}` };
}

/** Every word typed starts a word of the name ("final" finds "Physics final"); with a "/", the task's path. */
function hasWords(e: Ent, typed: string): boolean {
  if (typed.includes("/")) return e.keys.some((k) => fold(k).startsWith(typed));
  const words = fold(e.name).split(/[^\p{L}\p{N}]+/u);
  return fold(e.name).startsWith(typed) || typed.split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((t) => words.some((w) => w.startsWith(t)));
}

/** A stretch of days by its names, as `hasWords`; one away from home also by "trip" ("the tr", "the Lisbon trip"). */
function periodHas(p: Period, typed: string): boolean {
  const words = [...p.names, ...(p.away ? ["trip"] : [])].flatMap((x) => fold(x).split(/[^\p{L}\p{N}]+/u));
  const asked = typed.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return asked.length > 0 && asked.every((t) => words.some((w) => w.startsWith(t)));
}

/**
 * Up to `limit` things to follow for what is typed. They are listed the task's own project first, then exams, then by
 * date; with nothing typed yet, tasks and what repeats (a class, lunch) come after the dated ones. What is past comes
 * last, and only by name. An occurrence that was replaced (a midterm instead of a class) is one of its own, by its new name.
 */
export function refChoices(typed: string, ctx: ChoiceContext, limit = 6): RefChoices {
  const { input, today } = ctx;
  // "the day before" and the space after it: the palette's box is read trimmed
  const text = typed.trimStart().replace(/\s+/g, " ").replace(/\b(before|after|of|from|next)$/i, "$1 ");
  const m = text.match(KEYWORD);
  if (!m) return { list: [] };
  // "state of a…" is a name being typed, not one of our forms
  const form = readHead(m[1] ?? "");
  const head = form ?? { days: 0, text: "" };
  const said = (form ? m[2] : text).trim();
  const name = fold(said);
  if ((!m[1] || !form) && name.length === 1) return { list: [] };
  const mine = new Set((ctx.ids ?? []).flatMap((id) => projectOf(input.work, id)?.id ?? []));
  const events = new Map((input.events ?? []).map((e) => [e.id, e]));
  const markers = new Map(input.markers.map((x) => [x.id, x]));
  const work = new Map(input.work.map((w) => [w.id, w]));
  const found: { c: RefChoice; rank: string }[] = [];
  let named = false;
  const changes = input.eventChanges ?? [];
  // an occurrence with a name or kind of its own ("Calculus midterm", an exam in the place of a class)
  const replaced = (input.events ?? []).flatMap((ev) => (ev.date !== undefined ? [] : changes.filter((c) => c.eventId === ev.id && !c.cancel && (c.title !== undefined || c.category !== undefined)).map((c) => ({ ev, c }))));
  const own = replaced.map(({ ev, c }): Ent & { on: ISODate } => ({ kind: "event", id: ev.id, name: c.title ?? ev.title, keys: [], on: c.date }));
  for (const e of [...own, ...entities(input)] as (Ent & { on?: ISODate })[]) {
    if (!e.name.trim() || (head.only && e.kind !== head.only) || (head.edge === "start" && e.kind !== "task")) continue;
    if (name && !hasWords(e, name)) continue;
    named = true;
    const ev = e.kind === "event" ? events.get(e.id) : undefined;
    const mk = e.kind === "marker" ? markers.get(e.id) : undefined;
    const task = e.kind === "task" ? work.get(e.id) : undefined;
    if (task && (task.status === "dropped" || ctx.ids?.includes(task.id))) continue;
    const base: DateRef = { kind: e.kind, id: e.id, ...(head.edge === "start" && { edge: "start" as const }) };
    // a repeating event: the first one the day before which (or whatever is asked) isn't past
    const repeats = !!ev && ev.date === undefined;
    const at = refDate(input, { ...base, ...(e.on && { on: e.on }) }, repeats && head.days < 0 ? addDays(today, -head.days) : today);
    if ("error" in at) continue;
    // a moved occurrence is kept under its usual day
    const on = !repeats ? undefined : (e.on ?? originOf({ ...input, eventChanges: changes }, e.id, at.date));
    // its next one was replaced: listed by its own name already, unless only the usual one was typed
    if (on && !e.on && own.some((x) => x.id === e.id && x.on === on && (!name || hasWords(x, name)))) continue;
    const ref: DateRef = { ...base, ...(on && { on }), ...(head.days && { days: head.days }) };
    const got = refDate(input, ref, today);
    if ("error" in got || (task && ctx.ids?.some((id) => circles(input, ref, id, ctx.field, today)))) continue;
    const past = got.date < today;
    if (past && !name) continue;
    const exam = mk ? mk.kind === "exam" : !!ev && isExamCategory((e.on && changes.find((c) => c.eventId === e.id && c.date === e.on)?.category) || ev.category);
    const project = ev ? eventProject(input, ev) : mk ? markerProject(input, mk) : projectOf(input.work, e.id);
    const c: RefChoice = {
      kind: e.kind,
      id: e.id,
      name: e.name,
      what: exam ? "exam" : mk && mk.kind !== "other" ? mk.kind : e.kind,
      at: at.date,
      ...(at.time && { atTime: at.time }),
      ref,
      date: got.date,
      ...(got.time && ctx.field === "deadline" && { time: got.time }),
      text: head.text + (e.on ? `${ev!.title} on ${e.on}` : e.path && work.get(e.id) && input.work.filter((w) => w.name === e.name).length > 1 ? e.path : e.name),
    };
    const order = [past, !!name && !fold(e.name).startsWith(name), !project || !mine.has(project.id), !exam, !name && ((repeats && !e.on) || !!task)];
    found.push({ c, rank: `${order.map(Number).join("")}${past ? "" : at.date + (at.time ?? "")}` });
  }
  // the stretches of days: "after" one counts from its last day, "before" (or its name alone) from its first
  const asked = name.replace(/^(the|my)(\s+|$)/, "");
  const keys = new Set(entities(input).flatMap((e) => e.keys));
  const taken = (n: string) => keys.has(n.trim().replace(/\s+/g, " ").toLowerCase());
  for (const p of head.only ? [] : periods(input)) {
    if (asked ? !periodHas(p, asked) : !p.away) continue;
    named = true;
    const edge = head.edge ?? (head.days > 0 ? "end" : "start");
    const at = edge === "end" ? p.to : p.from;
    const date = addDays(at, head.days);
    const past = date < today;
    // "trip" is one to come; an old one is there by its own name
    if (past && (!asked || !p.names.some((n) => fold(n).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(asked.split(" ")[0]))))) continue;
    const text = head.text + periodText(input, p, taken);
    const c: RefChoice = { kind: "period", id: p.id, name: p.label, what: p.away ? "trip" : "dates", at, ref: { kind: "period", id: p.id, edge, ...(head.days && { days: head.days }) }, date, text };
    const order = [past, !!asked && ![...p.names, "trip"].some((n) => fold(n).startsWith(asked)), true, true, false];
    found.push({ c, rank: `${order.map(Number).join("")}${past ? "" : at}` });
  }
  // "I return" is read whole: nothing is missing
  if (name && tripPhrase(said)) named = true;
  const list = found.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0)).slice(0, limit).map((x) => x.c);
  // a name is missing when it isn't a day either ("due fri", "the day before 14 Jan")
  const none = !named && name && !readDateText(typed.trim(), today, ctx.field === "deadline") && m[1] && form ? said : undefined;
  return { list, ...(none && { none }) };
}
