import type { ISODate } from "./dates";
import { farCells } from "./far-view";
import { splitGenName } from "./gen-name";
import { generatedWork } from "./generate";
import { isProject, projectOf } from "./projects";
import { templateIds } from "./repeat";
import { roughDay, type Schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { hasOwnTime } from "./work";

/**
 * "Show every block of a task" (DESIGN §8.4): which of the plan's blocks belong to what was asked for, by id, never
 * by name (two tasks can share one). Views outline those and fade the rest; the bar says how many and their hours.
 */
export type MarkTarget =
  /** one task, or one occurrence of one that repeats */
  | { kind: "task"; id: string }
  /** every repeat: `id` is any of them, or the repeating task itself */
  | { kind: "series"; id: string }
  /** a task with its parts, or a whole project */
  | { kind: "tree"; id: string }
  /** everything an event makes */
  | { kind: "event"; id: string };

export const sameTarget = (a: MarkTarget | null, b: MarkTarget | null) => a === b || (!!a && !!b && a.kind === b.kind && (a.kind === "series" ? seriesOfId(a.id) === seriesOfId(b.id) : a.id === b.id));

export interface MarkedBlock {
  workId: string;
  date: ISODate;
  /** minutes since midnight; back-to-back blocks of a task are one, as Today draws them */
  start: number;
  end: number;
  /** planned by week this far out: it stands for its week's hours (`far`), its day and time aren't set */
  rough?: true;
  /** on a List day: it has no time, and `end` only says how long it is */
  list?: true;
}

/** A week (or four) planned as an amount, and the hours of it that are the target's. */
export interface MarkedCell {
  from: ISODate;
  to: ISODate;
  hours: number;
}

export interface Marks {
  target: MarkTarget;
  /** the tasks it is, and the schedule's buckets with their time (a far summed task included) */
  ids: Set<string>;
  /** the blocks with a day and a time, in time order */
  blocks: MarkedBlock[];
  far: MarkedCell[];
  /** all of it, the far weeks' included */
  hours: number;
  /** where next / previous stop: each block, and each far week once */
  stops: MarkedBlock[];
  /** the hours on each day with blocks of its own (far weeks are in `far`) */
  days: Map<ISODate, number>;
}

// `prep@2026-12-14`, `calc@2026-12-14#0:SO`, and far ones summed `prep@~2027-03-01`
const OCCURRENCE = /^(.*)@~?(\d{4}-\d{2}-\d{2})(.*)$/;
export function readOccurrence(id: string): { head: string; date: ISODate; suffix: string } | null {
  const m = id.match(OCCURRENCE);
  return m && { head: m[1], date: m[2], suffix: m[3] };
}
/** What every repeat of one series shares: its id without the date; the repeating task's own id gives the same. */
function seriesOfId(id: string): string {
  const o = readOccurrence(id);
  return o ? `${o.head}@${o.suffix}` : `${id}@`;
}

interface Tree {
  /** the plan's work and what it generates, one by one */
  all: Work[];
  byId: Map<string, Work>;
  kids: Map<string, Work[]>;
  templates: Set<string>;
}
// the last plan's: several views ask for the same one
let treeOf: { inputs: PlanInput; tree: Tree } | null = null;
function workTree(inputs: PlanInput): Tree {
  if (treeOf?.inputs === inputs) return treeOf.tree;
  const all = [...inputs.work, ...generatedWork(inputs)];
  const kids = new Map<string, Work[]>();
  for (const w of all)
    if (w.parent !== undefined) {
      const list = kids.get(w.parent);
      if (list) list.push(w);
      else kids.set(w.parent, [w]);
    }
  const tree = { all, byId: new Map(all.map((w) => [w.id, w])), kids, templates: templateIds(inputs.work) };
  treeOf = { inputs, tree };
  return tree;
}

/** `id` and everything inside it, added to `out`. */
function addInside(t: Tree, id: string, out: Set<string>) {
  if (out.has(id)) return;
  out.add(id);
  for (const k of t.kids.get(id) ?? []) addInside(t, k.id, out);
}

function members(t: Tree, target: MarkTarget): Set<string> {
  const out = new Set<string>();
  if (target.kind === "task") out.add(target.id);
  else if (target.kind === "tree") addInside(t, target.id, out);
  else if (target.kind === "series") {
    const key = seriesOfId(target.id);
    for (const w of t.all) if (seriesOfId(w.id) === key) addInside(t, w.id, out);
  } else
    for (const w of t.all) {
      const o = readOccurrence(w.id);
      if (o && o.head === target.id && o.suffix.startsWith("#")) out.add(w.id);
    }
  return out;
}

const hoursOf = (w: Work | undefined) => (w?.demand.kind === "fixed" ? w.demand.hours : 0);

function resolve(inputs: PlanInput, sched: Schedule, target: MarkTarget): Marks {
  const t = workTree(inputs);
  const ids = members(t, target);
  // each bucket that is (partly) the target's, and how much of it: a far one sums several occurrences, of which only
  // some may be it (one occurrence, or one part of a group that repeats)
  const share = new Map<number, number>();
  sched.buckets.forEach((b, i) => {
    if (ids.has(b.id)) return void share.set(i, 1);
    if (!b.summed) return;
    let [mine, all] = [0, 0];
    for (const id of b.summed.ids) {
      const inside = new Set<string>();
      addInside(t, id, inside);
      for (const x of inside) {
        const h = hoursOf(t.byId.get(x));
        all += h;
        if (ids.has(x)) mine += h;
      }
    }
    if (mine > 0) share.set(i, mine / all);
  });
  for (const i of share.keys()) ids.add(sched.buckets[i].id);

  const blocks: MarkedBlock[] = [];
  const stops: MarkedBlock[] = [];
  const days = new Map<ISODate, number>();
  const cells = farCells(sched);
  const far = new Map<ISODate, MarkedCell>();
  let hours = 0;
  if (share.size)
    for (const d of sched.days) {
      const rough = roughDay(sched, d.date);
      // a List day: hours, with a time only where you set one
      for (const x of d.list ?? []) {
        if (!share.has(x.bucketIndex)) continue;
        const h = x.hours * share.get(x.bucketIndex)!;
        const block: MarkedBlock = { workId: sched.buckets[x.bucketIndex].id, date: d.date, start: x.at ?? 0, end: (x.at ?? 0) + Math.round(x.hours * 60), ...(x.at === undefined && { list: true as const }) };
        hours += h;
        days.set(d.date, (days.get(d.date) ?? 0) + h);
        blocks.push(block);
        stops.push(block);
      }
      if (d.list) continue;
      const mine = d.sessions.filter((s) => share.has(s.bucketIndex)).sort((a, b) => a.start - b.start);
      // each task's last block of the day: one that goes on from it is the same block
      const last = new Map<number, MarkedBlock>();
      for (const s of mine) {
        const h = s.duration * share.get(s.bucketIndex)!;
        const [start, end] = [Math.round(s.start * 60), Math.round((s.start + s.duration) * 60)];
        const workId = sched.buckets[s.bucketIndex].id;
        hours += h;
        if (rough && !s.pinned) {
          const c = cells.find((x) => x.from <= d.date && d.date <= x.to) ?? { from: d.date, to: d.date };
          const cell = far.get(c.from);
          if (cell) cell.hours += h;
          else {
            far.set(c.from, { from: c.from, to: c.to, hours: h });
            stops.push({ workId, date: d.date, start, end, rough: true });
          }
          continue;
        }
        days.set(d.date, (days.get(d.date) ?? 0) + h);
        const before = last.get(s.bucketIndex);
        if (before && before.end === start) before.end = end;
        else {
          const block = { workId, date: d.date, start, end };
          last.set(s.bucketIndex, block);
          blocks.push(block);
          stops.push(block);
        }
      }
    }
  return { target, ids, blocks, far: [...far.values()], hours, stops, days };
}

// the views, the bar and the commands ask for the same marks after each change
const cache: { inputs: PlanInput; sched: Schedule; target: MarkTarget; marks: Marks }[] = [];
/** The blocks of a target in the plan on screen. Callers only read the result. */
export function marksOf(inputs: PlanInput, sched: Schedule, target: MarkTarget): Marks {
  const hit = cache.find((c) => c.inputs === inputs && c.sched === sched && c.target === target);
  if (hit) return hit.marks;
  const marks = resolve(inputs, sched, target);
  cache.unshift({ inputs, sched, target, marks });
  cache.length = Math.min(cache.length, 2);
  return marks;
}

/** Whether there is still such a task, project or event (it can be deleted, or another plan opened, while it's shown). */
export function targetExists(inputs: PlanInput, sched: Schedule | null, target: MarkTarget): boolean {
  if (target.kind === "event") return inputs.events.some((e) => e.id === target.id);
  const t = workTree(inputs);
  if (t.byId.has(target.id) || sched?.buckets.some((b) => b.id === target.id)) return true;
  return target.kind === "series" && members(t, target).size > 0;
}

export type ScopeKey = "task" | "parts" | "series" | "event" | "project";
export interface Scope {
  key: ScopeKey;
  target: MarkTarget;
}

/** What can be shown for a task, narrowest first: itself, with its parts, every repeat, all its event makes, its project. */
export function scopesOf(inputs: PlanInput, sched: Schedule | null, id: string): Scope[] {
  const t = workTree(inputs);
  const out: Scope[] = [];
  const occ = readOccurrence(id);
  const template = !occ && t.templates.has(id);
  const parts = t.kids.has(id);
  const w = t.byId.get(id);
  const project = !!w && isProject(t.all, w) && parts;
  // a repeating task has no time of its own, only its repeats; a group without its own time is its parts
  if (!template && (!parts || (w && hasOwnTime(w)))) out.push({ key: "task", target: { kind: "task", id } });
  if (!template && parts) out.push({ key: project ? "project" : "parts", target: { kind: "tree", id } });
  if (template || occ) out.push({ key: "series", target: { kind: "series", id } });
  if (occ?.suffix.startsWith("#")) {
    const made = new Set(t.all.flatMap((x) => (readOccurrence(x.id)?.head === occ.head ? [seriesOfId(x.id)] : [])));
    // the same as every repeat when it makes one thing
    if (made.size > 1) out.push({ key: "event", target: { kind: "event", id: occ.head } });
  }
  // a far summed task is no work item: it is where its occurrences are
  const here = w ? id : sched?.buckets.find((b) => b.id === id)?.summed?.ids.find((x) => t.byId.has(x));
  const p = here ? projectOf(t.all, here) : undefined;
  if (p && p.id !== id && !p.id.startsWith("gen:") && !t.templates.has(p.id)) out.push({ key: "project", target: { kind: "tree", id: p.id } });
  return out;
}

/** "Every block of the task": itself when it has time of its own, else what it is made of. */
export const targetFor = (inputs: PlanInput, sched: Schedule | null, id: string): MarkTarget => scopesOf(inputs, sched, id)[0].target;

/**
 * The block after (or before) another one, or after (before) a moment: null at the end. `at` is inside the block it
 * is about, whose start can differ a little from what a view drew.
 */
export function stepMark(stops: MarkedBlock[], at: { workId?: string; date: ISODate; start: number }, dir: 1 | -1): MarkedBlock | null {
  const i = markIndex(stops, at);
  if (i >= 0) return stops[i + dir] ?? null;
  const after = (s: MarkedBlock) => s.date > at.date || (s.date === at.date && (!!s.list || s.start >= at.start));
  return (dir === 1 ? stops.find(after) : stops.filter((s) => !after(s)).at(-1)) ?? null;
}
export const markIndex = (stops: MarkedBlock[], at: { workId?: string; date: ISODate; start: number }) =>
  stops.findIndex((s) => s.workId === at.workId && s.date === at.date && (!!s.list || (s.start <= at.start && at.start < s.end)));

/**
 * What a search in a view can mean exactly: each task when several share a name, and the wider sets whose name matches
 * (a task with parts, a project, an event that makes tasks). Only those with time in the plan.
 */
export function targetsNamed(inputs: PlanInput, sched: Schedule, match: (name: string) => boolean, max = 6): { same: MarkTarget[]; wide: MarkTarget[] } {
  const t = workTree(inputs);
  const names = new Map<string, MarkTarget[]>();
  const add = (name: string, target: MarkTarget) => {
    const key = name.trim().toLowerCase();
    names.set(key, [...(names.get(key) ?? []), target]);
  };
  const seen = new Set<string>();
  const makers = new Set<string>();
  const wide: MarkTarget[] = [];
  for (const w of t.all) {
    const occ = readOccurrence(w.id);
    if (occ) {
      // one entry for all an event's repeats of a task; those of a repeating task are under the task itself
      if (!occ.suffix.startsWith("#")) continue;
      makers.add(occ.head);
      const key = seriesOfId(w.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const name = splitGenName(w.name)?.base ?? w.name;
      if (match(name)) add(name, { kind: "series", id: w.id });
      continue;
    }
    if (w.reminder || !match(w.name)) continue;
    const parts = t.kids.has(w.id);
    if (t.templates.has(w.id)) {
      const target: MarkTarget = { kind: "series", id: w.id };
      if (inputs.work.some((x) => x.parent === w.id)) wide.push(target);
      else add(w.name, target);
    } else {
      if (parts) wide.push({ kind: "tree", id: w.id });
      if (!parts || hasOwnTime(w)) add(w.name, { kind: "task", id: w.id });
    }
  }
  for (const e of inputs.events) if (makers.has(e.id) && match(e.title)) wide.push({ kind: "event", id: e.id });
  // a short search can match a lot: only so many are looked into
  let left = 40;
  const planned = (target: MarkTarget) => left-- > 0 && resolve(inputs, sched, target).hours > 0;
  const same: MarkTarget[] = [];
  for (const list of names.values()) {
    if (list.length < 2 || same.length >= max) continue;
    const real = list.filter(planned);
    if (real.length > 1) same.push(...real);
  }
  const wideOut: MarkTarget[] = [];
  for (const x of wide) if (wideOut.length < max && planned(x)) wideOut.push(x);
  return { same: same.slice(0, max), wide: wideOut };
}
