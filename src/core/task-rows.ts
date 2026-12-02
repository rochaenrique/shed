import { generatedWork } from "./generate";
import { templateIds } from "./repeat";
import type { ISODate } from "./dates";
import { viewLog, type LogEntry } from "./log";
import { deadlineOf } from "./markers";
import { isProject, projectOf } from "./projects";
import type { Schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { hasChildren, inherited } from "./work";

/**
 * One row per task, with everything a list shows about it (the task browser,
 * the Big 3 picker, the before / after and project pickers all list these).
 */
export interface TaskRow {
  w: Work;
  project: Work | null;
  status: "inbox" | "backlog" | "next" | "dropped";
  done: boolean;
  deadline: ISODate | null;
  /** hours still needed (fixed work), null for elastic */
  left: number | null;
  /** hours planned on `today` */
  today: number;
  shortfall: number;
}

export function taskRows(input: PlanInput, sched: Schedule | null, log: LogEntry[], today: ISODate, opts: { generated?: boolean } = {}): TaskRow[] {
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
  return work
    .filter((w) => !(templates.has(w.id) && !w.repeat))
    .filter((w) => !isProject(work, w) && (!hasChildren(work, w.id) || (w.demand.kind === "fixed" && w.demand.hours > 0)))
    .map((w) => {
      const bi = sched?.buckets.findIndex((b) => b.id === w.id) ?? -1;
      const b = bi >= 0 ? sched!.buckets[bi] : null;
      const p = projectOf(work, w.id);
      return {
        w,
        project: p && p.id !== w.id ? p : null,
        status: inherited(work, w.id).status ?? "next",
        done: isDone(w),
        deadline: deadlineOf(input, w) ?? inherited(work, w.id).deadline ?? null,
        left: b && b.mode === "fixed" ? Math.max(0, b.demand - (logged.get(w.id) ?? 0)) : null,
        today: b && di >= 0 ? sched!.alloc[bi][di] : 0,
        shortfall: b?.shortfall ?? 0,
      };
    })
    // by project (no project last), then due date, then name
    .sort((a, b) => Number(!a.project) - Number(!b.project) || (a.project?.name ?? "").localeCompare(b.project?.name ?? "") || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.w.name.localeCompare(b.w.name));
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

/** Case- and accent-insensitive "contains" on name, project and notes. */
export function matches(r: TaskRow, q: string): boolean {
  const k = fold(q.trim());
  return !k || fold(`${r.w.name} ${r.project?.name ?? ""} ${r.w.notes ?? ""}`).includes(k);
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
