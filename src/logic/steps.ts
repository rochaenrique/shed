import { baseDerivedHours } from "@/core/compile";
import type { ISODate } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { projectOf } from "@/core/projects";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Step, Steps, Work } from "@/core/schema";
import { countOf, mark, newStepId, seriesId, startsAgain, stepsNow, stepsOwner, type StepNow, type StepsNow } from "@/core/steps";
import { createListeners } from "./device";

/** Progress you mark yourself, in the app (core/steps.ts; DESIGN §8.12): the list in a task's panel, the line after a check-in, the ring and tint on rows. */

export { countOf, startsAgain, stepsNow, stepsOwner };
export type { StepNow, StepsNow };

// ---- the list (edits, on the task's own draft)

/** "Slides 40", "Slides 0/40" and "Slides x40" are bars; anything else is something to tick. */
export function typedStep(text: string): Pick<Step, "name" | "max"> | null {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return null;
  const m = /^(.*?)\s*(?:\d+\s*\/|\/|[x×]\s*)\s*(\d+)$/i.exec(t);
  return m && Number(m[2]) > 0 ? { name: m[1].trim(), max: Number(m[2]) } : { name: t };
}
export function addStep(w: Work, s: Pick<Step, "name" | "max" | "counted">, today: ISODate): string {
  w.steps ??= { items: [], since: today };
  const id = newStepId(w.steps.items, s.name);
  w.steps.items.push({ id, ...s });
  return id;
}
/** A bar in one press: what the length counts, when it counts something no bar has yet, else out of 100. */
export function addBar(w: Work, today: ISODate): string {
  const free = w.demand.kind === "derived" ? w.demand.items.find((i) => i.units > 0 && !w.steps?.items.some((s) => s.counted && countOf(w, s.name)?.label === i.label)) : undefined;
  return addStep(w, free ? { name: free.label, max: free.units, counted: true } : { name: "", max: 100 }, today);
}
export function removeStep(w: Work, id: string) {
  if (!w.steps) return;
  w.steps.items = w.steps.items.filter((s) => s.id !== id);
  if (!w.steps.items.length) delete w.steps;
}
export function moveStep(w: Work, id: string, dir: -1 | 1) {
  const xs = w.steps?.items ?? [];
  const i = xs.findIndex((s) => s.id === id);
  if (i < 0 || !xs[i + dir]) return;
  [xs[i], xs[i + dir]] = [xs[i + dir], xs[i]];
}
/** Dragged onto another: it takes that one's place. */
export function placeStep(w: Work, id: string, on: string) {
  const xs = w.steps?.items ?? [];
  const [i, j] = [xs.findIndex((s) => s.id === id), xs.findIndex((s) => s.id === on)];
  if (i >= 0 && j >= 0) xs.splice(j, 0, ...xs.splice(i, 1));
}
const editStep = (w: Work, id: string, fn: (s: Step) => void) => {
  const s = w.steps?.items.find((x) => x.id === id);
  if (s) fn(s);
};
export const renameStep = (w: Work, id: string, name: string) => editStep(w, id, (s) => void (s.name = name));
/** Its maximum, typed: its own from now on. None: something to tick again. */
export const setStepMax = (w: Work, id: string, max: number | null) =>
  editStep(w, id, (s) => {
    delete s.counted;
    if (max && max > 0) s.max = max;
    else delete s.max;
  });
/** Whether each occurrence starts it again; what it would do anyway isn't kept. */
export function setAgain(w: Work, again: boolean) {
  if (!w.steps) return;
  delete w.steps.again;
  if (startsAgain(w.steps) !== again) w.steps.again = again;
}
/** Does it repeat, so that starting again means something? */
export const repeats = (work: Work[], w: Work) => {
  for (let x: Work | undefined = w; x; x = x.parent ? work.find((y) => y.id === x!.parent) : undefined) if (x.repeat) return true;
  return false;
};

// ---- marking

/** The first bar not full, else the first item not ticked. */
export const nextStep = (s: StepsNow): StepNow | undefined => s.items.find((i) => !i.done);
export const setMark = (workId: string, s: Pick<StepNow, "id" | "max">, value: number, date: ISODate): LogEntry[] => [mark(workId, s, value, date)];
export const toggleStep = (workId: string, s: StepNow, date: ISODate): LogEntry[] => [mark(workId, s, s.done ? 0 : s.max, date)];

/** How far a press takes a bar: a few sizes that fit its length. */
export const jumps = (max: number): number[] => (max <= 5 ? [1] : max <= 12 ? [1, 2] : max <= 60 ? [1, 5, 10] : max <= 250 ? [5, 10, 25] : [10, 50, 100]);

export const stepName = (s: Pick<StepNow, "name" | "bar">) => s.name || (s.bar ? "Progress" : "Item");
const n = (x: number) => String(Math.round(x * 100) / 100);
/** "Slides 30 of 40". */
export const stepSays = (s: StepNow) => (s.bar ? `${stepName(s)} ${n(s.value)} of ${n(s.max)}` : `${stepName(s)}${s.done ? " ✓" : ""}`);

/**
 * What a person types to say how far it is: "30", "+5", "30/40" and "60%" move the first bar not full; with a name in
 * front ("slides 30") that one; a name alone ticks it; "all" everything; nothing, the next. Or what's wrong with it.
 */
export function typedMarks(s: StepsNow, text: string): { step: StepNow; value: number }[] | string {
  const t = text.trim();
  if (!t) {
    const x = nextStep(s);
    return x ? [{ step: x, value: x.bar ? Math.min(x.max, x.value + 1) : x.max }] : "Everything is ticked.";
  }
  if (/^(all|everything|done)$/i.test(t)) return s.items.filter((i) => !i.done).map((step) => ({ step, value: step.max }));
  const m = /^(.*?)\s*([+-]?)(\d+(?:[.,]\d+)?)\s*(%|\/\s*\d+)?$/.exec(t);
  const find = (name: string) => {
    const l = name.toLowerCase();
    return s.items.find((i) => stepName(i).toLowerCase() === l) ?? s.items.find((i) => stepName(i).toLowerCase().startsWith(l)) ?? s.items.find((i) => stepName(i).toLowerCase().includes(l));
  };
  // a whole name wins over a number at its end ("Exercise 3")
  const exact = s.items.find((i) => stepName(i).toLowerCase() === t.toLowerCase());
  if (exact) return [{ step: exact, value: exact.max }];
  if (m) {
    const step = m[1] ? find(m[1]) : (s.items.find((i) => i.bar && !i.done) ?? s.items.find((i) => i.bar));
    if (step?.bar) {
      const x = Number(m[3].replace(",", "."));
      const by = m[4] === "%" ? (x / 100) * step.max : x;
      return [{ step, value: Math.min(step.max, Math.max(0, m[2] === "+" ? step.value + by : m[2] === "-" ? step.value - by : by)) }];
    }
    if (!m[1]) return "It has no bar: type an item's name to tick it.";
  }
  const step = find(t);
  return step ? [{ step, value: step.max }] : `No item is called “${t}”: ${s.items.map(stepName).join(", ")}.`;
}

// ---- the line after a check-in

/** A check-in is asked about for this long. */
const ASK_FOR = 10 * 60_000;
/** Asked this many check-ins in a row with nothing marked, then no more until something is. */
const ASK_TIMES = 3;
const off = createListeners();
let dropped: string | null = null;
/** "Not now": the line goes, until the next check-in. */
export const stepAskDropped = {
  get: () => dropped,
  set(id: string | null) {
    dropped = id;
    off.changed();
  },
  subscribe: off.subscribe,
};
/** The task just checked in, when it has a list: where are you now? Told by the log alone, so whatever logged it. */
export function stepsToAsk(inputs: PlanInput, log: LogEntry[], today: ISODate, minute: number, not: string | null = dropped): { id: string; workId: string; name: string; now: StepsNow } | null {
  if (!inputs.work.some((w) => w.steps?.items.length)) return null;
  const [y, m, d] = today.split("-").map(Number);
  const now = new Date(y, m - 1, d, 0, minute).getTime();
  const v = viewLog(log);
  let last: { id: string; workId: string; at: number } | null = null;
  for (const c of v.checkins.values()) if (c.hours > 0 && c.at > now - ASK_FOR && c.at >= (last?.at ?? 0)) last = c;
  if (!last || last.id === not || v.done.has(last.workId)) return null;
  const s = stepsNow(inputs.work, log, last.workId, v);
  const w = stepsOwner(inputs.work, last.workId);
  return s && w && s.quiet <= ASK_TIMES ? { id: last.id, workId: last.workId, name: w.name, now: s } : null;
}

// ---- on rows

export interface RowMarks {
  /** the project's colour */
  color: string;
  /** hours logged of its length, 0 to 1; null without a length */
  time: number | null;
  /** its ring; null with no list */
  ring: { part: number; stale: boolean } | null;
  /** "time 50% · marked 20%" */
  says: string;
}
const pct = (x: number) => (x >= 1 ? 100 : Math.min(99, Math.round(x * 100)));

/** How far tasks are, for rows of them: one lookup for all of a view's. Null: nothing to show. */
export function rowMarksOf(inputs: PlanInput, sched: Schedule | null, log: LogEntry[]): (id: string) => RowMarks | null {
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const buckets = new Map((sched?.buckets ?? []).map((b) => [b.id, b]));
  const byId = new Map(inputs.work.map((w) => [w.id, w]));
  const listed = new Set(inputs.work.filter((w) => w.steps?.items.length).map((w) => w.id));
  return (id) => {
    const w = byId.get(id) ?? byId.get(seriesId(id));
    const b = buckets.get(id);
    const total = b?.mode === "fixed" && !w?.noLength ? b.demand : !b && w && !w.noLength ? (w.demand.kind === "fixed" ? w.demand.hours : w.demand.kind === "derived" ? baseDerivedHours(w.demand) * w.demand.difficulty * w.demand.volume : 0) : 0;
    const time = v.done.has(id) ? 1 : total > 0 ? Math.min(1, (logged.get(id) ?? 0) / total) : null;
    const s = w && listed.has(w.id) ? stepsNow([w], log, id, v) : null;
    if (!s && !time) return null;
    const says = [time !== null && `time ${pct(time)}%`, s && `marked ${pct(s.part)}%${s.stale ? ", not for a while" : ""}`].filter(Boolean).join(" · ");
    return { color: (w && projectOf(inputs.work, w.id)?.color) ?? w?.color ?? "#888888", time, ring: s && { part: s.part, stale: s.stale }, says };
  };
}
export type { Steps };
