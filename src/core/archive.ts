import { addDays, type ISODate } from "./dates";
import { viewLog, type LogEntry } from "./log";
import type { PlanInput, Work } from "./schema";

/**
 * Archived work (DESIGN §3.14): finished long ago, so it's out of the views, search and planning, and still in the
 * plan. Nothing is written when it happens: what is archived is worked out from the log's done marks, the plan's
 * number of days and today. Only a choice of the user's is stored on the work: `archived` (put away by hand, sooner)
 * and `restored` (the days count from then).
 *
 * A top-level task, group or project goes as a whole, once everything in it is finished. What the app reads is
 * `withoutArchived`; an edit made on that goes back into the whole plan with `editLive`, so no view can lose what it
 * wasn't shown (the plan text, a list reordered).
 */
export const ARCHIVE_DAYS = 30;

export interface ArchivedItem {
  work: Work;
  /** when the last of it was finished; undefined: never marked done (dropped, put away by hand) */
  finished?: ISODate;
  /** its parts, itself not counted */
  parts: number;
}

type Plan = Pick<PlanInput, "work" | "archiveAfter">;

/** Each top-level item with nothing left to do, and when the last of it was finished. */
function finishedRoots(work: Work[], done: Map<string, ISODate>): Map<string, ISODate | undefined> {
  const kids = new Map<string, Work[]>();
  for (const w of work) if (w.parent) kids.set(w.parent, [...(kids.get(w.parent) ?? []), w]);
  // false: something in it is still to do; undefined: only dropped things
  const of = (w: Work): ISODate | undefined | false => {
    const own = done.get(w.id);
    if (own) return own;
    if (w.status === "dropped") return undefined;
    const parts = kids.get(w.id);
    if (!parts) return false;
    // a group with time of its own isn't finished by its parts
    if (w.demand.kind !== "fixed" || w.demand.hours > 0) return false;
    let last: ISODate | undefined;
    for (const p of parts) {
      const d = of(p);
      if (d === false) return false;
      if (d && (!last || d > last)) last = d;
    }
    return last;
  };
  const out = new Map<string, ISODate | undefined>();
  for (const w of work) {
    if (w.parent) continue;
    const d = of(w);
    if (d !== false) out.set(w.id, d);
  }
  return out;
}

/** The top-level items that are archived today. */
export function archivedItems(p: Plan, log: LogEntry[], today: ISODate): ArchivedItem[] {
  const after = p.archiveAfter ?? ARCHIVE_DAYS;
  if (after === "never" && !p.work.some((w) => w.archived)) return [];
  const finished = finishedRoots(p.work, viewLog(log).done);
  const roots = p.work.filter((w) => {
    if (w.parent || !finished.has(w.id)) return false;
    if (w.archived) return true;
    const d = finished.get(w.id);
    if (after === "never" || !d) return false;
    const from = w.restored && w.restored > d ? w.restored : d;
    return addDays(from, after) <= today;
  });
  if (!roots.length) return [];
  const count = new Map<string, number>();
  const root = rootOf(p.work);
  for (const w of p.work) if (w.parent) count.set(root(w.id), (count.get(root(w.id)) ?? 0) + 1);
  return roots.map((work) => ({ work, finished: finished.get(work.id), parts: count.get(work.id) ?? 0 }));
}

function rootOf(work: Work[]) {
  const parent = new Map(work.map((w) => [w.id, w.parent]));
  return (id: string) => {
    let at = id;
    for (let p = parent.get(at); p !== undefined; p = parent.get(at)) at = p;
    return at;
  };
}

const NONE: ReadonlySet<string> = new Set();

/** Every archived id, parts included. */
export function archivedIds(p: Plan, log: LogEntry[], today: ISODate): ReadonlySet<string> {
  const roots = new Set(archivedItems(p, log, today).map((x) => x.work.id));
  if (!roots.size) return NONE;
  const root = rootOf(p.work);
  return new Set(p.work.filter((w) => roots.has(root(w.id))).map((w) => w.id));
}

/** Whether an id is archived work's, or an occurrence of an archived repeat's ("id@date"). */
export const isArchived = (ids: ReadonlySet<string>, id: string) => ids.has(id) || ids.has(id.split("@")[0]);

/**
 * The plan without its archived work. What waited for it waits no more (it's done), and a date that followed it keeps
 * the last one it gave. The same object when nothing is archived.
 */
export function withoutArchived<T extends PlanInput>(p: T, ids: ReadonlySet<string>): T {
  if (!ids.size) return p;
  const work = p.work.flatMap((w) => {
    if (ids.has(w.id)) return [];
    const after = w.after?.some((a) => ids.has(a));
    const [dl, st] = [follows(w.deadlineRef, ids), follows(w.startRef, ids)];
    if (!after && !dl && !st) return [w];
    const next = { ...w };
    if (after) {
      next.after = w.after!.filter((a) => !ids.has(a));
      if (!next.after.length) delete next.after;
    }
    if (dl) delete next.deadlineRef;
    if (st) delete next.startRef;
    return [next];
  });
  const locks = p.locks.some((l) => isArchived(ids, l.workId)) ? p.locks.filter((l) => !isArchived(ids, l.workId)) : p.locks;
  return { ...p, work, locks };
}
const follows = (r: Work["deadlineRef"], ids: ReadonlySet<string>) => r?.kind === "task" && ids.has(r.id);

/** The log a plan without them is made with: time on archived work isn't time on a task that got lost (schedule.ts says those). */
export const logWithoutArchived = (log: LogEntry[], ids: ReadonlySet<string>) => (ids.size ? log.filter((e) => !((e.kind === "checkin" || e.kind === "done") && isArchived(ids, e.workId))) : log);

const whole = new WeakSet<(d: PlanInput) => PlanInput | void>();
/** An edit that is made on the whole plan, archived work included (Restore). */
export function onWholePlan<F extends (d: PlanInput) => PlanInput | void>(edit: F): F {
  whole.add(edit);
  return edit;
}

/** Several edits as one: on the whole plan when one of them is. */
export function editsTogether(edits: ((d: PlanInput) => PlanInput | void)[]): (d: PlanInput) => PlanInput | void {
  const all = (d: PlanInput) => edits.reduce<PlanInput>((x, edit) => edit(x) ?? x, d);
  return edits.some((e) => whole.has(e)) ? onWholePlan(all) : all;
}

/** An edit made on the plan as it's shown, put back into the whole plan: archived work, its places and its links stay. */
export function editLive<T extends PlanInput>(ids: ReadonlySet<string>, edit: (d: T) => T | void): (d: T) => T | void {
  if (!ids.size || whole.has(edit as never)) return edit;
  return (full) => {
    const before = structuredClone(full);
    const live = withoutArchived(full, ids);
    const out = edit(live) ?? live;
    const now = new Map(out.work.map((w) => [w.id, w]));
    // each archived item back after the one it followed, where that is still there
    const work = [...out.work];
    let prev: string | undefined;
    for (const w of before.work) {
      if (ids.has(w.id)) {
        const at = prev === undefined ? 0 : work.findIndex((x) => x.id === prev) + 1;
        work.splice(prev !== undefined && at === 0 ? work.length : at, 0, w);
        prev = w.id;
        continue;
      }
      const is = now.get(w.id);
      if (!is) continue;
      prev = w.id;
      const gone = w.after?.filter((a) => ids.has(a)) ?? [];
      if (gone.length) is.after = same(w.after!.filter((a) => !ids.has(a)), is.after ?? []) ? w.after : [...(is.after ?? []), ...gone];
      if (follows(w.deadlineRef, ids) && !is.deadlineRef && !is.deadlinePeriod && !is.deadlineMarker && is.deadline === w.deadline && is.deadlineTime === w.deadlineTime) is.deadlineRef = w.deadlineRef;
      if (follows(w.startRef, ids) && !is.startRef && !is.startPeriod && is.start === w.start) is.startRef = w.startRef;
    }
    const kept = before.locks.filter((l) => isArchived(ids, l.workId));
    const locks = !kept.length ? out.locks : same(before.locks.filter((l) => !kept.includes(l)), out.locks) ? before.locks : [...out.locks, ...kept];
    return { ...out, work, locks };
  };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Back in the plan, with its hours and links; its days until it goes again count from today. */
export function restoreWork(d: PlanInput, ids: string[], today: ISODate) {
  for (const w of d.work) {
    if (!ids.includes(w.id)) continue;
    delete w.archived;
    w.restored = today;
  }
}

/** Why something can't be archived now, or null. */
export function archiveProblem(p: Plan, log: LogEntry[], id: string): string | null {
  const w = p.work.find((x) => x.id === id);
  if (!w) return "Only tasks and projects of the plan can be archived.";
  const root = p.work.find((x) => x.id === rootOf(p.work)(id))!;
  if (root.id !== id) return `“${w.name}” is archived with “${root.name}”, once all of that is finished.`;
  if (!finishedRoots(p.work, viewLog(log).done).has(id)) return `“${w.name}” isn't finished. Finish it (or drop it) first, then archive it.`;
  return null;
}

/** Put away now, without waiting for the days. */
export function archiveWork(d: PlanInput, id: string, today: ISODate) {
  const w = d.work.find((x) => x.id === id);
  if (!w) return;
  delete w.restored;
  w.archived = today;
}

/** "30", "30 days", "never" → what `archiveAfter` holds; null: can't be read. */
export function readArchiveAfter(text: string): number | "never" | null {
  const t = text.trim().toLowerCase();
  if (/^(never|off)$/.test(t)) return "never";
  const m = t.match(/^(\d{1,4})\s*(?:d|days?)?$/);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 3650 ? n : null;
}
