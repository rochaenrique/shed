import { generatedWork } from "./generate";
import { templateIds } from "./repeat";
import { todayISO, type ISODate } from "./dates";
import { viewLog, type LogEntry } from "./log";
import { dueKey } from "./due-time";
import { deadlineOf, deadlineTimeOf } from "./markers";
import { isProject, projectOf } from "./projects";
import { roughDay, type Schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { needsPick } from "./set-time";
import { overdueIds } from "./task-state";
import { parseQuery, type SearchMode } from "./task-query";
import type { SpanPlan } from "./date-span";
import { groupPath } from "./task-path";
import { hasChildren, hasOwnTime, inherited } from "./work";

/**
 * One row per task, with everything a list shows about it (the task browser,
 * the before / after and project pickers all list these).
 */
export interface TaskRow {
  w: Work;
  project: Work | null;
  status: "inbox" | "backlog" | "next" | "dropped";
  done: boolean;
  deadline: ISODate | null;
  /** its time of day, when it has one */
  deadlineTime?: string;
  /** its deadline passed and it isn't done (task-state.ts) */
  overdue: boolean;
  /** hours still needed (fixed work), null for elastic */
  left: number | null;
  /** hours planned on `today` */
  today: number;
  shortfall: number;
  /** where it ended up: its next block from `today` on (minutes since midnight; null on a List day), null when none; `rough`: see PlannedBlock */
  next: { date: ISODate; start: number | null; rough?: boolean } | null;
  /** at a time still to be picked (core/set-time.ts) */
  toPick: boolean;
  /** names of the groups it's in, outermost first (project included) */
  path?: string[];
  /**
   * A far occurrence planned inside a summed task (a two-level horizon, lazy.ts): that task's id, its name
   * and its hours. `left`, `today` and `next` then come from it.
   */
  summed?: { id: string; name: string; n: number; hours: number };
}

export function taskRows(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, opts: { generated?: boolean; /** also projects with hours of their own */ projects?: boolean; /** now, since midnight: a deadline's time passes too */ minute?: number } = {}): TaskRow[] {
  // with `generated`, also the tasks made when the plan is built: each repeat of a repeating task, and those events make
  const work = opts.generated ? [...input.work, ...generatedWork(input)] : input.work;
  const v = viewLog(log);
  const logged = new Map<string, number>();
  for (const a of v.actuals) logged.set(a.workId, (logged.get(a.workId) ?? 0) + a.hours);
  const di = sched?.days.findIndex((d) => d.date === today) ?? -1;
  const byId = new Map(work.map((w) => [w.id, w]));
  const isDone = (w: Work) => {
    for (let x: Work | undefined = w; x; x = x.parent ? byId.get(x.parent) : undefined) if (v.done.has(x.id)) return true;
    return false;
  };
  const templates = templateIds(input.work);
  const pathOf = (w: Work) => groupPath(work, w.id, byId);
  // each task's next block, from today on
  const next = new Map<string, NonNullable<TaskRow["next"]>>();
  for (const d of sched?.days ?? []) {
    if (d.date < today) continue;
    for (const x of d.list ?? []) {
      const id = sched!.buckets[x.bucketIndex].id;
      if (x.hours > x.done + 1e-6 && !next.has(id)) next.set(id, { date: d.date, start: x.at ?? null });
    }
    for (const s of d.list ? [] : d.sessions) {
      const id = sched!.buckets[s.bucketIndex].id;
      if (!s.done && !next.has(id)) next.set(id, { date: d.date, start: Math.round(s.start * 60), ...(!s.pinned && roughDay(sched, d.date) && { rough: true }) });
    }
  }
  // far occurrences summed per series and cell: the summed task they're in (ScheduleBucket.summed)
  const inSum = new Map<string, number>();
  sched?.buckets.forEach((b, bi) => b.summed?.ids.forEach((id) => inSum.set(id, bi)));
  const overdue = overdueIds(input, log, today, opts.minute);
  const asOf = { ...input, now: { date: today } };
  return work
    .filter((w) => !(templates.has(w.id) && !w.repeat))
    .filter((w) => (isProject(work, w) ? !!opts.projects && hasOwnTime(w) : !hasChildren(work, w.id) || (w.demand.kind === "fixed" && w.demand.hours > 0)))
    .map((w) => {
      const at = sched?.buckets.findIndex((b) => b.id === w.id) ?? -1;
      const si = at < 0 ? inSum.get(w.id) : undefined;
      const bi = at >= 0 ? at : (si ?? -1);
      const b = bi >= 0 ? sched!.buckets[bi] : null;
      const p = projectOf(work, w.id);
      const own = deadlineOf(asOf, w);
      const up = own ? undefined : inherited(work, w.id);
      const time = own ? deadlineTimeOf(asOf, w) : up?.deadlineTime;
      return {
        ...(si !== undefined && b && { summed: { id: b.id, name: b.name, n: b.summed!.ids.length, hours: b.allocated } }),
        w,
        project: p && p.id !== w.id ? p : null,
        status: inherited(work, w.id).status ?? "next",
        done: isDone(w),
        deadline: own ?? up?.deadline ?? null,
        ...(time && { deadlineTime: time }),
        overdue: overdue.has(w.id),
        // in a summed task: its share, as it isn't planned on its own yet
        left: b && b.mode === "fixed" ? Math.max(0, (si !== undefined ? b.demand / b.summed!.ids.length : b.demand) - (logged.get(w.id) ?? 0)) : null,
        today: b && di >= 0 ? sched!.alloc[bi][di] : 0,
        shortfall: (b?.shortfall ?? 0) / (si !== undefined ? b!.summed!.ids.length : 1),
        next: next.get(b?.id ?? w.id) ?? null,
        toPick: needsPick(w),
        path: pathOf(w),
      };
    })
    // by project (no project last), then due date, then name
    .sort((a, b) => Number(!a.project) - Number(!b.project) || (a.project?.name ?? "").localeCompare(b.project?.name ?? "") || (a.deadline ? dueKey(a.deadline, a.deadlineTime) : "9999").localeCompare(b.deadline ? dueKey(b.deadline, b.deadlineTime) : "9999") || a.w.name.localeCompare(b.w.name));
}

/** Projects with how many open tasks they hold and the hours those still need. */
export function projectRows(input: PlanInput, rows: TaskRow[]): { p: Work; open: number; left: number }[] {
  return input.work
    .filter((w) => isProject(input.work, w))
    .map((p) => {
      const mine = rows.filter((r) => r.project?.id === p.id && !r.done && r.status === "next");
      return { p, open: mine.length, left: mine.reduce((s, r) => s + (r.left ?? 0), 0) };
    });
}

/**
 * Does a task match a search? The search is a small query language (see
 * task-query.ts): words in any order (or the exact text), #project,
 * overdue, due next week, -done… `mode` is the Words / Exact toggle.
 */
export function matches(r: TaskRow, q: string, mode: SearchMode = "words", today: ISODate = todayISO(), plan?: SpanPlan): boolean {
  return !q.trim() || parseQuery(q, today, mode, plan).test(r);
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const words = (s: string) => new Set(fold(s).split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !/^\d+$/.test(x)));

/**
 * The existing task most like a new one, to pre-fill it: same project first,
 * then shared words in the name (dates and numbers ignored). Null when
 * nothing shares a word.
 */
export function similarTask(input: PlanInput, name: string, projectId?: string | null): Work | null {
  const mine = words(name);
  if (mine.size === 0) return null;
  let best: { w: Work; score: number } | null = null;
  for (const w of input.work) {
    if (isProject(input.work, w) || hasChildren(input.work, w.id)) continue;
    const shared = [...words(w.name)].filter((x) => mine.has(x)).length;
    if (shared === 0) continue;
    const score = shared * 2 + (projectId && projectOf(input.work, w.id)?.id === projectId ? 3 : 0);
    if (!best || score > best.score) best = { w, score };
  }
  return best?.w ?? null;
}

/** One planned block of a task: where it ended up. */
export interface PlannedBlock {
  workId: string;
  date: ISODate;
  /** minutes since midnight; null on a List day (no time but the ones you set) */
  start: number | null;
  end: number | null;
  /** on a List day: how long */
  hours?: number;
  pinned: boolean;
  outside: boolean;
  /** planned by week this far out (`roughDay`): its month means something, its day and time don't */
  rough?: boolean;
}

/**
 * Where a task (or every part of a group) ended up in the plan: its blocks
 * from `from` on, in time order. Done blocks are left out.
 */
export function plannedBlocks(sched: Schedule | null, work: Pick<Work, "id" | "parent">[], id: string, from: ISODate): PlannedBlock[] {
  if (!sched) return [];
  const ids = new Set([id]);
  // parts of a group, and copies of a repeating task ("id@date")
  for (let grew = true; grew; ) {
    grew = false;
    for (const w of work)
      if (w.parent && ids.has(w.parent) && !ids.has(w.id)) {
        ids.add(w.id);
        grew = true;
      }
  }
  const out: PlannedBlock[] = [];
  for (const d of sched.days) {
    if (d.date < from) continue;
    for (const x of d.list ?? []) {
      const b = sched.buckets[x.bucketIndex];
      if (x.hours <= x.done + 1e-6 || !(ids.has(b.id) || [...ids].some((k) => b.id.startsWith(`${k}@`)))) continue;
      const hours = x.hours - x.done;
      out.push({ workId: b.id, date: d.date, start: x.at ?? null, end: x.at === undefined ? null : x.at + Math.round(hours * 60), hours, pinned: x.at !== undefined, outside: false });
    }
    for (const s of d.list ? [] : d.sessions) {
      const b = sched.buckets[s.bucketIndex];
      if (s.done || !(ids.has(b.id) || [...ids].some((x) => b.id.startsWith(`${x}@`)))) continue;
      const start = Math.round(s.start * 60);
      out.push({ workId: b.id, date: d.date, start, end: start + Math.round(s.duration * 60), pinned: !!s.pinned, outside: !!s.outside, ...(!s.pinned && roughDay(sched, d.date) && { rough: true }) });
    }
  }
  return out;
}

/**
 * Tasks made when the plan is built (each repeat of a repeating task, each
 * task an event makes) belong to a series: the same id without its date
 * ("prep@2026-12-07#0" and "prep@2026-12-14#0" are "prep@#0").
 */
export const seriesKey = (id: string) => (id.includes("@") ? id.replace(/@\d{4}-\d{2}-\d{2}/, "@") : null);

/** The date of one occurrence in a series ("prep@2026-12-07#0" → 2026-12-07). */
export const occurrenceDate = (id: string): ISODate | null => id.match(/@(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;

/** One series of generated tasks, listed once with its occurrences inside. */
export interface SeriesGroup {
  key: string;
  /** the name without the occurrence's date ("Prepare for work") */
  name: string;
  color: string;
  project: Work | null;
  /** occurrences, by date */
  rows: TaskRow[];
  /** open ones (not done), and the hours they still need */
  open: number;
  left: number;
  /** the next block of any of them */
  next: TaskRow["next"];
}

export type ListItem = { kind: "task"; row: TaskRow } | { kind: "series"; group: SeriesGroup };

/**
 * Rows with each series of generated tasks folded into one item, where its
 * first occurrence was (rows keep their order). A series with one
 * occurrence stays a plain task.
 */
export function groupSeries(rows: TaskRow[], baseName: (name: string) => string = (n) => n): ListItem[] {
  const by = new Map<string, TaskRow[]>();
  for (const r of rows) {
    const k = seriesKey(r.w.id);
    if (k) by.set(k, [...(by.get(k) ?? []), r]);
  }
  const out: ListItem[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = seriesKey(r.w.id);
    const list = k ? by.get(k)! : [];
    if (!k || list.length < 2) {
      out.push({ kind: "task", row: r });
      continue;
    }
    if (seen.has(k)) continue;
    seen.add(k);
    const sorted = [...list].sort((a, b) => (occurrenceDate(a.w.id) ?? "").localeCompare(occurrenceDate(b.w.id) ?? ""));
    const open = sorted.filter((x) => !x.done);
    const next = sorted.map((x) => x.next).filter((x): x is NonNullable<TaskRow["next"]> => !!x).sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0))[0] ?? null;
    out.push({
      kind: "series",
      group: { key: k, name: baseName(r.w.name), color: r.w.color, project: r.project, rows: sorted, open: open.length, left: open.reduce((s, x) => s + (x.left ?? 0), 0), next },
    });
  }
  return out;
}
