import { upToQuantum } from "@/core/compile";
import type { ISODate } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { ownLength } from "@/core/pace";
import { loggedOn } from "@/core/rough-length";
import type { PlanInput, Step, Work } from "@/core/schema";
import { fmtMin } from "@/core/schedule";
import { countOf, mark, seriesId, stepsNow, stepsOwner, type StepNow } from "@/core/steps";
import { hasChildren, orderTree } from "@/core/work";
import { createListeners } from "./device";
import { PALETTE, uid } from "./ids";
import type { RecordLog, Update } from "./session";
import { stepName } from "./steps";

/** Time for each item of a checklist, and its items made subtasks: how their time is shared out (DESIGN §8.12). In minutes. */

// ---- the time of each item, in the task's panel

/** It has no parts yet. */
export const canSplit = (inputs: PlanInput, w: Work) => !hasChildren(inputs.work, w.id) && !w.reminder && !w.setTime;
/** The task's length in minutes; null when it has none of its own (no length, a share of what's left). */
export const lengthOf = (w: Work): number | null => Math.round((ownLength(w) ?? 0) * 60) || null;
export interface StepTimes {
  items: { step: StepNow; /** null: not said */ minutes: number | null; /** "36s each", of a bar */ each: string | null; /** less than a minute each: hardly realistic */ tight: boolean }[];
  /** all that was said, together */
  sum: number;
  /** every item has its time */
  whole: boolean;
  length: number | null;
  /** the sum as the task's length: whole quarter hours, as lengths go */
  make: number;
  says: string;
}
const eachText = (sec: number) => (sec < 90 ? `${Math.round(sec)}s each` : `${fmtMin(Math.round(sec / 60))} each`);
export function stepTimes(w: Work, items: StepNow[]): StepTimes {
  const rows = items.map((step) => {
    // what the length counts has its time there, unless it's given another here
    const counted = step.counted && step.hours === undefined ? countOf(w, step.name) : null;
    const minutes = step.hours !== undefined ? Math.round(step.hours * 60) : counted ? Math.round(step.max * counted.hoursPerUnit * 60) : null;
    const sec = step.bar && minutes ? (minutes * 60) / step.max : null;
    return { step, minutes, each: sec === null ? null : eachText(sec), tight: sec !== null && sec < 60 };
  });
  const sum = rows.reduce((t, r) => t + (r.minutes ?? 0), 0);
  const whole = rows.every((r) => r.minutes);
  const length = lengthOf(w);
  const off = length === null ? 0 : sum - length;
  const says = !sum
    ? ""
    : `Together ${fmtMin(sum)}${length === null ? "" : `, the task has ${fmtMin(length)}${off > 0 ? `: ${fmtMin(off)} too much` : off < 0 && whole ? `: ${fmtMin(-off)} not given out` : whole ? ": it fits" : ""}`}.`;
  return { items: rows, sum, whole, length, make: Math.ceil(sum / 15) * 15, says };
}
const putHours = (w: Work, minutes: Map<string, number>) => w.steps?.items.forEach((s) => minutes.has(s.id) && (s.hours = minutes.get(s.id)! / 60));
/** An item's time; none: it's not said any more. */
export function setStepMinutes(w: Work, id: string, minutes: number | null) {
  const s = w.steps?.items.find((x) => x.id === id);
  if (!s) return;
  if (minutes && minutes > 0) s.hours = minutes / 60;
  else delete s.hours;
}
/** Every item's time scaled to come to the task's length; `equal`: the same for each. */
export function fitSteps(w: Work, items: StepNow[], equal = false) {
  const t = stepTimes(w, items);
  if (!t.length) return;
  const made = shareOut(t.length, t.items.map((r) => (equal ? 1 : (r.minutes ?? 0))));
  putHours(w, new Map(t.items.map((r, i) => [r.step.id, made[i]])));
}

// ---- sharing out

/** `total` minutes in whole steps of five by these weights, nobody without any; it comes to `total` to the minute. */
export function shareOut(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (!n) return [];
  const unit = total >= 5 * n ? 5 : 1;
  const all = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((x) => (all > 0 ? (x / all) * total : total / n));
  const out = parts.map((x) => Math.max(unit, Math.floor(x / unit + 1e-9) * unit));
  // what the rounding left goes to those it took most from; what is too much comes off the longest
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of parts.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i)) {
    if (left < unit) break;
    out[i] += unit;
    left -= unit;
  }
  while (left < 0) {
    const i = out.indexOf(Math.max(...out));
    if (out[i] <= unit) break;
    out[i] -= Math.min(unit, -left);
    left += Math.min(unit, -left);
  }
  if (left > 0) out[out.length - 1] += left;
  return out;
}

/** A square of the board, in minutes: five, or more when the board would get too large. */
export const squareOf = (total: number) => [5, 10, 15, 30, 60].find((u) => total / u <= 120) ?? 120;

/**
 * The boundary before item `b` moved to `at` minutes from the start: one snake eats the next one's time, and pushes on
 * to those behind it. Nobody goes below `least`, and all of it stays the same.
 */
export function pushEdge(minutes: number[], b: number, at: number, least: number): number[] {
  const n = minutes.length;
  if (b < 1 || b >= n) return minutes;
  const total = minutes.reduce((x, y) => x + y, 0);
  const low = Math.min(least, total / n);
  const edge = [0];
  for (const m of minutes) edge.push(edge[edge.length - 1] + m);
  edge[b] = Math.max(b * low, Math.min(total - (n - b) * low, at));
  for (let j = b + 1; j < n; j++) edge[j] = Math.max(edge[j], edge[j - 1] + low);
  for (let j = b - 1; j > 0; j--) edge[j] = Math.min(edge[j], edge[j + 1] - low);
  return minutes.map((_, i) => Math.round(edge[i + 1]) - Math.round(edge[i]));
}
/** One bite of the fight: somebody takes a square or two from who is next to them. `dice`: three numbers from 0 to 1. */
export function bite(minutes: number[], unit: number, dice: [number, number, number]): number[] {
  if (minutes.length < 2) return minutes;
  const b = 1 + Math.floor(dice[0] * (minutes.length - 1));
  const at = minutes.slice(0, b).reduce((x, y) => x + y, 0);
  return pushEdge(minutes, b, at + (dice[1] < 0.5 ? -1 : 1) * (1 + Math.floor(dice[2] * 2)) * unit, unit);
}

/** One snake that ate: how much, of whom, and with its head or from its tail. */
export interface Bite {
  who: number;
  from: number;
  minutes: number;
  head: boolean;
}
/** Who ate between these two, for the board to show; nothing when there is more or less time in all, which nobody won. */
export function bitesOf(before: number[], after: number[]): Bite[] {
  const sum = (m: number[]) => m.reduce((a, b) => a + b, 0);
  if (before.length !== after.length || sum(before) !== sum(after)) return [];
  let end = 0;
  // where each one's end went: on, it ate the next one's time there; back, it was eaten into
  const moved = after.map((m, i) => (end += m - before[i]));
  return after.flatMap((m, i) => {
    const minutes = m - before[i];
    if (minutes <= 0) return [];
    const head = moved[i] > 0;
    return [{ who: i, from: head ? i + 1 : i - 1, minutes, head }];
  });
}

// ---- making them subtasks

export interface Splitting {
  w: Work;
  /** those not ticked, each a subtask */
  items: StepNow[];
  /** the time left for them: the length less what's logged */
  left: number;
  /** how it starts: by the time each was given, else equal */
  minutes: number[];
  /** hours logged already: they stay on the task itself */
  logged: number;
  /** blocks of it fixed from today on, which go */
  fixed: number;
}
/** What making its open items subtasks would start from; or why it can't be. */
export function splitOf(inputs: PlanInput, log: LogEntry[], id: string, today: ISODate): Splitting | string {
  const w = stepsOwner(inputs.work, id);
  const now = w && stepsNow(inputs.work, log, id);
  if (!w || !now) return "It has no checklist to make subtasks of.";
  if (hasChildren(inputs.work, w.id)) return `“${w.name}” has parts already.`;
  if (w.reminder) return "A reminder has no parts.";
  if (w.setTime) return `“${w.name}” is at a set time, so it can't be split.`;
  const items = now.items.filter((s) => !s.done);
  if (items.length < 2) return items.length ? "Only one item is open: nothing to split." : "Everything on it is ticked.";
  // each occurrence of a repeating one has the whole length again
  const logged = w.repeat ? 0 : loggedOn(inputs.work, log, w.id);
  const length = lengthOf(w);
  const left = Math.max(items.length * 5, Math.round((length ?? items.length * 60) - logged * 60));
  const times = stepTimes(w, items);
  const weights = times.whole ? times.items.map((r) => r.minutes! * (1 - r.step.value / r.step.max)) : items.map(() => 1);
  return { w, items, left, logged, minutes: shareOut(left, weights), fixed: inputs.locks.filter((l) => l.workId === w.id && l.date >= today && l.hours > 0).length };
}
/** The items as parts of the task, with these minutes. A bar goes with its part, and its mark too: the entries to record are given back. */
export function splitSteps(d: PlanInput, s: Splitting, minutes: number[], opts: { inOrder: boolean; today: ISODate; ids?: string[] }): LogEntry[] {
  const w = d.work.find((x) => x.id === s.w.id);
  if (!w) return [];
  const marks: LogEntry[] = [];
  const parts = s.items.map((it, i): Work => {
    const id = opts.ids?.[i] ?? uid();
    const step = w.steps?.items.find((x) => x.id === it.id);
    const bar: Step | null = it.bar && step ? { id: step.id, name: step.name, max: it.max } : null;
    if (bar && it.value > 0) marks.push(mark(id, { id: bar.id, max: it.max }, it.value, opts.today));
    return {
      id,
      name: stepName(it),
      color: w.color,
      parent: w.id,
      demand: { kind: "fixed", hours: minutes[i] / 60 },
      ...(bar && { steps: { items: [bar], since: opts.today } }),
      // not passed down by a group, so each has them
      ...(w.places && { places: w.places }),
      ...(w.commutes && { commutes: w.commutes }),
    };
  });
  // the time worked so far is the group's own; the rest is its parts'
  w.demand = { kind: "fixed", hours: Math.round(s.logged * 100) / 100 };
  delete w.steps;
  delete w.noLength;
  delete w.workDays;
  delete w.places;
  delete w.commutes;
  if (opts.inOrder) w.inOrder = true;
  d.locks = d.locks.filter((l) => l.workId !== w.id || l.date < opts.today);
  const at = d.work.indexOf(w);
  d.work = orderTree([...d.work.slice(0, at + 1), ...parts, ...d.work.slice(at + 1)]);
  return marks;
}

/** The dialog's button: the plan's edit, and the marks its parts take along. */
export function makeSplit(p: { inputs: PlanInput; update: Update; record: RecordLog }, s: Splitting, minutes: number[], inOrder: boolean, today: ISODate) {
  const opts = { inOrder, today, ids: s.items.map(() => uid()) };
  const marks = splitSteps(structuredClone(p.inputs), s, minutes, opts);
  p.update((d) => void splitSteps(d, s, minutes, opts));
  if (marks.length) p.record(marks);
}
/** What the plan gives these parts together: each its whole quarters of an hour. */
export const planGives = (minutes: number[]) => minutes.reduce((s, m) => s + Math.round(upToQuantum(m / 60) * 60), 0);
/** A snake's colour. */
export const snakeColor = (i: number) => PALETTE[i % PALETTE.length];

// ---- what is open

const { subscribe, changed } = createListeners();
let splitting: string | null = null;
/** The task whose items are being made subtasks: the dialog with the snakes (steps-split.tsx). */
export const splitDialog = {
  get: () => splitting,
  open(id: string | null) {
    splitting = id === null ? null : seriesId(id);
    changed();
  },
  subscribe,
};
let times = false;
/** The time in each item's row, for every task, as it was last left. */
export const timesOpen = {
  get: () => times,
  set(on: boolean) {
    if (times === on) return;
    times = on;
    changed();
  },
  subscribe,
};
