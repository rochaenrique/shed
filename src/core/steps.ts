import type { ISODate } from "./dates";
import { entry, viewLog, type LogEntry } from "./log";
import type { Step, Steps, Work } from "./schema";

/**
 * Progress you mark yourself (DESIGN §8.12): a task's checklist, whose items can each have a bar with a maximum; a bar
 * alone is a list of one. What the items are is in the plan (`Work.steps`); how far each is, in the log, with its time.
 * It means nothing to the planner.
 */

export type Mark = Extract<LogEntry, { kind: "step" }>;

const read = new WeakMap<LogEntry[], Map<string, Mark[]>>();
/** Every mark in effect, per task (an occurrence has its own), oldest first. */
export function marksOf(log: LogEntry[]): Map<string, Mark[]> {
  let out = read.get(log);
  if (out) return out;
  out = new Map();
  const gone = new Set(log.flatMap((e) => (e.kind === "remove" ? [e.target] : [])));
  for (const e of log) if (e.kind === "step" && !gone.has(e.id)) out.set(e.workId, [...(out.get(e.workId) ?? []), e]);
  for (const xs of out.values()) xs.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  read.set(log, out);
  return out;
}

const DATED = /@\d{4}-\d{2}-\d{2}$/;
/** The task a list is written on: itself, or the repeating one an occurrence comes from. */
export const seriesId = (id: string) => id.replace(DATED, "");
export const stepsOwner = (work: Work[], id: string): Work | undefined => work.find((w) => w.id === id) ?? work.find((w) => w.id === seriesId(id));

/** On a repeating task: whether each occurrence starts it again. Unsaid, a list does, and a bar alone carries on. */
export const startsAgain = (s: Steps): boolean => s.again ?? !(s.items.length === 1 && s.items[0].max !== undefined);

/** What its length is counted in ("40 slides × 3m"), for a bar that goes by it. */
export function countOf(w: Pick<Work, "demand">, name = ""): { units: number; label: string; hoursPerUnit: number } | null {
  if (w.demand.kind !== "derived") return null;
  const items = w.demand.items.filter((i) => i.units > 0);
  return items.find((i) => i.label.toLowerCase() === name.toLowerCase()) ?? items[0] ?? null;
}
/** A bar's maximum: its own, or the count its length has now. */
export const maxOf = (w: Pick<Work, "demand">, s: Step): number => (s.max === undefined ? 1 : ((s.counted ? countOf(w, s.name)?.units : undefined) ?? s.max));

export interface StepNow {
  id: string;
  name: string;
  /** a bar; else something to tick */
  bar: boolean;
  max: number;
  /** 0 to max; 1 is a tick */
  value: number;
  done: boolean;
  /** the time it was given, if any */
  hours?: number;
  /** its maximum is what the task's length counts */
  counted?: boolean;
}
export interface StepsNow {
  items: StepNow[];
  /** how much is marked, 0 to 1: items count the same, or by their time once each has one */
  part: number;
  /** everything is ticked */
  all: boolean;
  /** time was logged on it several times and nothing marked since: it is not asked about any more, and its ring is grey */
  stale: boolean;
  /** check-ins since the last mark */
  quiet: number;
  /** the task is finished: shown complete, whatever the marks say */
  finished: boolean;
  /** nothing was ever marked */
  untouched: boolean;
}

/** Check-ins with no mark after which it stops asking. */
export const QUIET_AFTER = 3;

/** The marks that count for a task or an occurrence: its own, or with a list that carries on, the whole series'. */
export function marksFor(log: LogEntry[], w: Work, id: string): Mark[] {
  const all = marksOf(log);
  if (!w.repeat && !DATED.test(id)) return all.get(id) ?? [];
  if (!w.steps || startsAgain(w.steps)) return all.get(id) ?? [];
  const base = seriesId(id);
  return [...all].flatMap(([k, xs]) => (seriesId(k) === base ? xs : [])).sort((a, b) => a.at - b.at);
}

export function stepsNow(work: Work[], log: LogEntry[], id: string, view = viewLog(log)): StepsNow | null {
  const w = stepsOwner(work, id);
  if (!w?.steps?.items.length) return null;
  const marks = marksFor(log, w, id);
  const at = new Map(marks.map((m) => [m.step, m.value]));
  const finished = view.done.has(id);
  const items = w.steps.items.map((s): StepNow => {
    const max = maxOf(w, s);
    const value = finished ? max : Math.min(max, at.get(s.id) ?? 0);
    return { id: s.id, name: s.name, bar: s.max !== undefined, max, value, done: value >= max - 1e-9, ...(s.hours !== undefined && { hours: s.hours }), ...(s.counted && { counted: true }) };
  });
  const timed = items.every((i) => (i.hours ?? 0) > 0);
  const total = items.reduce((t, i) => t + (timed ? i.hours! : 1), 0);
  const part = items.reduce((t, i) => t + (timed ? i.hours! : 1) * (i.value / i.max), 0) / total;
  const last = marks.at(-1)?.at;
  let quiet = 0;
  for (const c of view.checkins.values()) if (c.hours > 0 && c.workId === id && (last !== undefined ? c.at > last : c.date >= (w.steps.since ?? ""))) quiet++;
  return { items, part, all: items.every((i) => i.done), stale: !finished && quiet >= QUIET_AFTER, quiet, finished, untouched: !marks.length };
}

/** The log's entry that says how far one is. */
export const mark = (workId: string, s: Pick<StepNow, "id" | "max">, value: number, date: ISODate): LogEntry =>
  entry({ kind: "step", workId, step: s.id, value: Math.min(s.max, Math.max(0, Math.round(value * 100) / 100)), date });

// ---- the list

const slug = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
/** An id from its name: one taken off and added again finds its marks. */
export function newStepId(items: Step[], name: string): string {
  const base = slug(name);
  let id = base;
  for (let n = 2; items.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

// ---- in the plan's text: `checklist: Slides (0/40, 2h), Exercises, "Read, twice" (30m)`

const num = (n: number) => String(Math.round(n * 100) / 100);
const plain = (name: string) => !!name && !/[",\n]/.test(name) && !name.endsWith(")") && name.split("(").length === name.split(")").length && name === name.trim();
/** At the commas that are in no quotes and no brackets. */
function pieces(text: string): string[] {
  const out = [""];
  let [quoted, deep] = [false, 0];
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") deep++;
    else if (!quoted && c === ")") deep = Math.max(0, deep - 1);
    if (c === "," && !quoted && !deep) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
export function stepsText(s: Steps, hoursText: (h: number) => string): string {
  return s.items
    .map((i) => {
      const say = [i.counted ? "as its length" : i.max !== undefined && `0/${num(i.max)}`, i.hours !== undefined && hoursText(i.hours)].filter(Boolean).join(", ");
      const name = plain(i.name) ? i.name : `"${i.name.replace(/\s*\n\s*/g, " ").replace(/"/g, "'")}"`;
      return say ? `${name} (${say})` : name;
    })
    .join(", ");
}

/** Reads `stepsText`; those that were there keep their ids, by name, or by place when only names changed. */
export function readSteps(text: string, w: Pick<Work, "demand">, before: Steps | undefined, hours: (t: string) => number | null): Steps | string {
  const made: Omit<Step, "id">[] = [];
  for (const piece of pieces(text)) {
    const m = /^(?:"([^"]*)"|(.*?))\s*(?:\(([^()]*)\))?$/.exec(piece)!;
    const s: Omit<Step, "id"> = { name: (m[1] ?? m[2] ?? "").trim() };
    for (const p of (m[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
      const bar = /^(?:\d+(?:\.\d+)?\s*\/\s*)?(\d+(?:\.\d+)?)$/.exec(p);
      const h = bar ? null : hours(p);
      if (bar && Number(bar[1]) > 0) s.max = Number(bar[1]);
      else if (/^as its length$/i.test(p)) Object.assign(s, { max: countOf(w, s.name)?.units ?? 100, counted: true });
      else if (h !== null && h > 0) s.hours = h;
      else return `"${p}" is neither how many (0/40) nor a time (30m)`;
    }
    if (s.name || s.max !== undefined) made.push(s);
  }
  const old = before?.items ?? [];
  const same = made.length === old.length;
  const taken = new Set<string>();
  const ids = made.map((s) => {
    const o = old.find((x) => !taken.has(x.id) && x.name === s.name);
    if (o) taken.add(o.id);
    return o?.id;
  });
  const items: Step[] = [];
  made.forEach((s, i) => {
    const byPlace = same && !taken.has(old[i].id) ? old[i].id : undefined;
    const id = ids[i] ?? byPlace ?? newStepId([...items, ...old], s.name);
    taken.add(id);
    items.push({ id, ...s });
  });
  return { items, ...(before?.since && { since: before.since }) };
}
