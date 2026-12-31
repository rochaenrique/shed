import { guessed } from "@/core/rough-length";
import { formatShort } from "@/core/dates";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { allProjectLinks, examIn, hasLinks, type Exam, type ProjectLinks } from "@/core/project-link";
import { isProject, projectOf } from "@/core/projects";
import { occurrenceHours, repeatText, templateIds } from "@/core/repeat";
import { fmtH, type Schedule, type ScheduleBucket } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { doneHidden } from "@/core/show-done";
import { plannedBlocks } from "@/core/task-rows";
import { formatHours, parseWorkText, workRefs, workToText } from "@/core/text-format";
import { ancestors, doneGroups, hasOwnTime, moveTarget, orderTree, placeWorkSet, removeWork, rollup } from "@/core/work";
import { matchesFind } from "./find";
import { PALETTE, uid } from "./ids";
import { placeFor, type DropZone } from "./task-tree";

/**
 * The outline of Tasks (DESIGN §3.6): what its rows say of each task, and what its keys, its drags and its two "new"
 * buttons do. What is worked out once for the whole plan (`outlineOf`, `nextBlocksOf`…) is apart from what depends on
 * the row pointed at, the search or the folds, so going from row to row works out none of it again.
 */

// ───────────────────────── what it shows ─────────────────────────

/** The plan's tasks with what their rows need, looked up once (rows used to scan the whole list each). */
export interface Outline {
  work: Work[];
  /** projects first, in their order; loose top-level tasks last, under "No project" */
  ordered: Work[];
  loose: Set<string>;
  byId: Map<string, Work>;
  parents: Set<string>;
  /** repeating templates and their parts: planned only through their copies */
  templates: Set<string>;
  /** the done tasks, and everything inside a done group: what goes while "show done" is off */
  doneRows: Set<string>;
  /** the day each done task was done on: by its mark, or its parts' */
  doneOn: (id: string) => string | undefined;
  /** what each task is called where another waits for it */
  refs: Map<string, string>;
  /** hours, summed up the tree */
  needed: Map<string, number>;
  planned: Map<string, number>;
  short: Map<string, number>;
  /** how many of its tasks take spare time, with no total of their own */
  elastic: Map<string, number>;
  /** due or starting after the plan ends: kept, not planned (compile's afterEnd) */
  afterEnd: Map<string, NonNullable<Schedule["afterEnd"]>[number]>;
  /** there is a schedule to take hours from */
  solved: boolean;
  /** what waits for a task without a length */
  guessed: Set<string>;
}

export function outlineOf(work: Work[], results: ScheduleBucket[] | undefined, sched: Schedule | null, log: LogEntry[]): Outline {
  // per-leaf results summed up the tree
  const leaf = (pick: (r: ScheduleBucket) => number) => rollup(work, new Map(results?.map((r) => [r.id, pick(r)])));
  const tree = orderTree(work);
  const loose = new Set(work.filter((w) => !w.parent && !isProject(work, w)).map((w) => w.id));
  const resultById = new Map(results?.map((r) => [r.id, r]));
  // a task whose parts are all done is done too (crossed out like them)
  const doneLog = viewLog(log).done;
  const groupsDone = doneGroups(work, (id) => doneLog.get(id) ?? resultById.get(id)?.doneOn);
  const doneOn = (id: string) => resultById.get(id)?.doneOn ?? doneLog.get(id) ?? groupsDone.get(id);
  return {
    work,
    ordered: [...tree.filter((w) => !loose.has(w.id)), ...tree.filter((w) => loose.has(w.id))],
    loose,
    byId: new Map(work.map((w) => [w.id, w])),
    parents: new Set(work.flatMap((w) => (w.parent !== undefined ? [w.parent] : []))),
    templates: templateIds(work),
    // a group goes only when all its parts are done
    doneRows: doneHidden(work, (id) => !!doneOn(id)),
    doneOn,
    refs: workRefs(work),
    needed: leaf((r) => (r.mode === "fixed" ? r.demand : 0)),
    planned: leaf((r) => r.allocated),
    short: leaf((r) => (r.mode === "fixed" ? r.shortfall : 0)),
    elastic: leaf((r) => (r.mode === "fixed" ? 0 : 1)),
    afterEnd: new Map((sched?.afterEnd ?? []).map((a) => [a.workId, a])),
    solved: !!results,
    guessed: guessed({ work }, log),
  };
}

/** Where each task's next block is, as text: a new object each time would defeat the memo of the task's row. */
export function nextBlocksOf(sched: Schedule | null, work: Work[], today: string): Map<string, string> {
  const groups = new Set(work.map((w) => w.parent));
  const out = new Map<string, string>();
  for (const w of work) {
    const next = groups.has(w.id) ? undefined : plannedBlocks(sched, work, w.id, today)[0];
    if (next) out.set(w.id, JSON.stringify(next));
  }
  return out;
}

export interface OutlineRow {
  isParent: boolean;
  depth: number;
  /** its time, or why it has none */
  summary: string;
  /** hours short */
  miss: number;
  /** the day it was done */
  done: string | null;
  /** a status that keeps it out of the plan */
  off: string | null;
  /** its next planned block (nextBlocksOf), "" when it has none to show */
  nextBlock: string;
  /** what it waits for, by name */
  waitsFor: string;
  /** its dates hang on a task without a length (rough-length.ts): "≈" */
  about: boolean;
}

/** What a task's row says. */
export function outlineRow(o: Outline, w: Work, nextBlocks: Map<string, string>): OutlineRow {
  const isParent = o.parents.has(w.id);
  // done (a mark in the log) or not planned (a status): shown faded, with why
  const done = o.doneOn(w.id) ?? null;
  const off = w.status && w.status !== "next" ? w.status : null;
  let depth = 0;
  for (let p = w.parent, n = 0; p !== undefined && n <= o.work.length; p = o.byId.get(p)?.parent, n++) if (o.byId.has(p)) depth++;
  return {
    isParent,
    depth,
    summary: summaryOf(o, w, done, off),
    miss: o.short.get(w.id) ?? 0,
    done,
    off,
    nextBlock: (!isParent && !done && !off && nextBlocks.get(w.id)) || "",
    waitsFor: (w.after ?? []).map((a) => `${w.afterPart?.[a] ? `${formatHours(w.afterPart[a].hours)} of ` : ""}${o.refs.get(a) ?? a}`).join(", "),
    about: !done && o.guessed.has(w.id),
  };
}

function summaryOf(o: Outline, w: Work, done: string | null, off: string | null): string {
  if (w.reminder) return `reminder${w.repeat ? ` · ${repeatText(w.repeat)}` : ""}${w.reminder.minutes ? ` · ${w.reminder.minutes}m` : ""}`;
  if (o.templates.has(w.id)) return `${fmtH(w.repeat ? occurrenceHours(o.work, w.id) : w.demand.kind === "fixed" ? w.demand.hours : 0)} each`;
  const got = o.planned.get(w.id) ?? 0;
  if (done) return `done ${fmtH(got)}`;
  if (off) return off;
  const after = o.afterEnd.get(w.id);
  if (after) return `not planned · ${after.reason} ${formatShort(after.date)}, after the plan ends`;
  if (!o.solved) return "";
  const need = o.needed.get(w.id) ?? 0;
  // all of it planned: the time once
  if (need > 0 && (w.noLength || w.workDays) && !o.parents.has(w.id)) return w.noLength ? `~${fmtH(need)}` : fmtH(got) === fmtH(need) ? `${w.workDays}d, ${fmtH(need)}` : `${fmtH(got)} / ${fmtH(need)}`;
  if (need > 0) return fmtH(got) === fmtH(need) ? fmtH(need) : `${fmtH(got)} / ${fmtH(need)}`;
  return (o.elastic.get(w.id) ?? 0) > 0 ? `gets ${fmtH(got)}` : fmtH(0);
}

/** A group's time of its own, on top of its parts': "2h", "own" when it isn't a number of hours, null for none. */
export const ownTimeText = (w: Work): string | null => (hasOwnTime(w) ? (w.demand.kind === "fixed" ? fmtH(w.demand.hours) : "own") : null);

/** Whether a group it is in is folded, so it doesn't show. */
export function inFolded(o: Outline, w: Work, folded: (id: string) => boolean): boolean {
  for (let p = w.parent, n = 0; p !== undefined && n <= o.work.length; p = o.byId.get(p)?.parent, n++) if (folded(p)) return true;
  return false;
}

/** The groups that must be open for a task to show. */
export const groupIdsOf = (work: Work[], id: string, byId?: Map<string, Work>) => new Set(ancestors(work, id, byId).map((a) => a.id));

/** "No project" heads the first loose task that shows. */
export const firstLoose = (o: Outline, hidden: ReadonlySet<string>) => o.ordered.find((w) => o.loose.has(w.id) && !hidden.has(w.id))?.id;

/**
 * The tasks a search in this view is on, in order. A task is found by its own words and its groups' ("calculus exam"),
 * one of them its own: "calculus" goes to the project, not to every task in it.
 */
export function findInOutline(o: Outline, query: string, hidden: ReadonlySet<string>): string[] {
  const words = query.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return o.ordered.filter((w) => !hidden.has(w.id) && words.some((x) => matchesFind(x, w.name)) && matchesFind(query, w.name, ...ancestors(o.work, w.id, o.byId).map((a) => a.name))).map((w) => w.id);
}

/** Events, markers and reminders that belong to a project, per project: listed under it, its exam first (project-link.ts). */
export function linkedToProjects(inputs: PlanInput, today: string) {
  const out = new Map<string, { links: ProjectLinks; exam: Exam | null }>();
  for (const [id, links] of allProjectLinks(inputs, today)) if (hasLinks(links)) out.set(id, { links, exam: examIn(links, today) });
  return out;
}

export type GeneratedInfo = { count: number; hours: number; perWeek: number; hoursPerWeek: number; names: string[]; sources: string[]; repeat?: string; next?: { start: string; deadline: string } };

/** Per project: how many tasks its recurring events make over the plan, and per week on average. */
export function generatedPerProject(inputs: PlanInput, today: string): Map<string, GeneratedInfo> {
  const out = new Map<string, GeneratedInfo>();
  const tasks = generatedWork(inputs).filter((w) => w.id.includes("@"));
  if (!tasks.length) return out;
  const weeks = Math.max(1, (Date.parse(inputs.horizon.end) - Date.parse(inputs.horizon.start)) / 86400000 / 7 + 1 / 7);
  for (const t of tasks) {
    const p = inputs.work.find((w) => w.id === t.parent);
    if (!p) continue;
    const g = out.get(p.id) ?? { count: 0, hours: 0, perWeek: 0, hoursPerWeek: 0, names: [], sources: [] };
    g.count++;
    g.hours += p.repeat ? occurrenceHours(inputs.work, p.id) : t.demand.kind === "fixed" ? t.demand.hours : 0;
    // "Prep: Intro Tue Dec 8" → "Prep"
    const kind = t.name.split(/[:\s]/)[0];
    if (!g.names.includes(kind)) g.names.push(kind);
    const ev = inputs.events.find((e) => t.id.startsWith(`${e.id}@`));
    if (ev && !g.sources.includes(ev.title)) g.sources.push(ev.title);
    out.set(p.id, g);
  }
  for (const [id, g] of out) {
    g.perWeek = Math.round((g.count / weeks) * 10) / 10;
    g.hoursPerWeek = g.hours / weeks;
    const w = inputs.work.find((x) => x.id === id);
    if (w?.repeat) {
      g.repeat = repeatText(w.repeat);
      const n = tasks.find((t) => t.parent === id && (t.deadline ?? "") >= today);
      if (n) g.next = { start: n.start!, deadline: n.deadline! };
    }
  }
  return out;
}

/** The tasks as text to edit, and that text read back (the errors, when it can't be). */
export const tasksToText = (inputs: PlanInput, work: Work[]) => workToText(work, inputs.markers, { events: inputs.events, plan: inputs });
export const readTasks = (inputs: PlanInput, text: string) => parseWorkText(text, inputs.work, PALETTE, uid, inputs.markers, inputs.events, inputs);

// ───────────────────────── what can be done in it ─────────────────────────

/** A new task `id`: inside the selected project (or the selected task's project), else under No project. */
export function addTaskNear(d: PlanInput, id: string, selectedId: string | null) {
  const sel = selectedId ? projectOf(d.work, selectedId) : undefined;
  const project = sel && isProject(d.work, sel) ? sel : undefined;
  const top = d.work.filter((w) => w.parent === undefined).length;
  d.work.push({
    id,
    name: "New task",
    color: project?.color ?? PALETTE[top % PALETTE.length],
    ...(project && { parent: project.id }),
    demand: { kind: "fixed", hours: 2 },
  });
  d.work = orderTree(d.work);
}

/** A task made and never named goes. */
export const dropUnnamed = (d: PlanInput, id: string) => void (d.work = removeWork(d.work, id).work);

/** Rows dropped on another: above, inside (last) or below it. */
export function dropTasks(d: PlanInput, ids: string[], targetId: string, zone: DropZone) {
  const p = placeFor(d.work, targetId, zone);
  d.work = placeWorkSet(d.work, ids, p.parent, p.before);
}

/**
 * What a step up or down would do to tasks that move together: null when there is nowhere to go. `into`: the group
 * they go into, when one of them wasn't in it, with the groups to open for them to show there.
 * `unseen`: the tasks that don't show (done ones), which aren't a step.
 */
export function stepOf(work: Work[], ids: string[], dir: -1 | 1, unseen: ReadonlySet<string>): { into: { name: string; open: Set<string> } | null } | null {
  const to = moveTarget(work, ids, dir, unseen);
  if (!to) return null;
  const parent = to.parent !== undefined ? work.find((x) => x.id === to.parent) : undefined;
  if (!parent || !ids.some((x) => work.find((y) => y.id === x)?.parent !== parent.id)) return { into: null };
  return { into: { name: parent.name, open: groupIdsOf(work, parent.id).add(parent.id) } };
}
/** Occurrences removed one by one come back. */
export function restoreRemoved(d: PlanInput, ids: string[]) {
  d.dismissed = (d.dismissed ?? []).filter((x) => !ids.includes(x));
  if (!d.dismissed.length) delete d.dismissed;
}
