import { addDays, daysBetweenInclusive, type ISODate } from "./dates";
import type { InsightVersion } from "./insights";
import { viewLog, type LogEntry } from "./log";
import type { PlanInput, Work } from "./schema";
import { ancestors } from "./work";

/**
 * Going stale (DESIGN §3.14): an open task nobody touched for some days, to be archived, kept or finished. Worked out
 * from the versions and the log, so nothing is written as days pass; only "Keep" is, on the task (`kept`), and its days
 * count from then.
 */
export const STALE_DAYS = 15;

export interface StaleTask {
  workId: string;
  /** the last day it was touched, as far back as the versions go */
  since: ISODate;
  days: number;
  /** a part goes with its project: it can be dropped, not archived by itself */
  part: boolean;
}

const localDay = (at: number): ISODate => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * The open tasks untouched for the plan's number of days, the longest first. Touched: edited (its own fields), time
 * logged, its checklist marked, finished and reopened, or kept. Skipping isn't: it is what a stale task gets. Not asked
 * about: groups (their parts are), the backlog, what repeats, reminders, and what has a day to come of its own (a start
 * or a fixed block). `versions` are oldest first; without them nobody knows when anything was edited.
 */
export function staleTasks(p: PlanInput, log: LogEntry[], versions: InsightVersion[] | undefined, today: ISODate): StaleTask[] {
  const after = p.staleAfter ?? STALE_DAYS;
  if (after === "never" || !versions?.length) return [];
  const line = addDays(today, -after);
  const v = viewLog(log);
  const byId = new Map(p.work.map((w) => [w.id, w]));
  const groups = new Set(p.work.map((w) => w.parent));
  const fixed = new Set(p.locks.filter((l) => l.date >= today).map((l) => l.workId));
  const last = new Map<string, ISODate>();
  const touch = (id: string, date: ISODate | undefined) => {
    if (date && date > (last.get(id) ?? "")) last.set(id, date);
  };
  for (const a of v.actuals) if (a.hours > 0) touch(a.workId, a.date);
  const dones = new Map(log.flatMap((e) => (e.kind === "done" ? [[e.id, e.workId] as const] : [])));
  for (const e of log) {
    if (e.kind === "step") touch(e.workId, e.date);
    else if (e.kind === "remove" && dones.has(e.target)) touch(dones.get(e.target)!, localDay(e.at));
  }

  const open = p.work.filter((w) => {
    if (groups.has(w.id) || w.repeat || w.reminder || fixed.has(w.id)) return false;
    const up = [w, ...ancestors(p.work, w.id, byId)];
    if (up.some((x) => v.done.has(x.id) || x.status === "dropped" || x.status === "backlog" || (x.start ?? "") > today)) return false;
    for (const x of up) touch(w.id, x.start);
    touch(w.id, w.kept);
    return (last.get(w.id) ?? "") <= line;
  });
  if (!open.length) return [];

  // back from the newest version until each was different (or wasn't there): the version after that one edited it
  const left = new Map<string, { w: Work; at: number }>(open.map((w) => [w.id, { w, at: versions.at(-1)!.at }]));
  const works = versions.map((x) => x.inputs.work);
  let was: Work[] | null = null;
  // the plan as given has its dates worked out and its archived links off: the versions are compared with each other
  const at = (i: number) => (works[i] === was ? null : new Map((was = works[i]).map((w) => [w.id, w])));
  const newest = at(works.length - 1)!;
  for (const [id, x] of left) x.w = newest.get(id) ?? x.w;
  for (let i = works.length - 1; i >= 0 && left.size; i--) {
    const there = i === works.length - 1 ? newest : at(i);
    for (const [id, x] of [...left]) {
      const w = there ? there.get(id) : x.w;
      if (w && (w === x.w || JSON.stringify(w) === JSON.stringify(x.w))) {
        x.at = versions[i].at;
        x.w = w;
        continue;
      }
      touch(id, localDay(x.at));
      left.delete(id);
    }
  }
  for (const [id, x] of left) touch(id, localDay(x.at));

  return open
    .map((w) => ({ workId: w.id, since: last.get(w.id)!, part: w.parent !== undefined }))
    .filter((x) => x.since <= line)
    .map((x) => ({ ...x, days: daysBetweenInclusive(x.since, today) - 1 }))
    .sort((a, b) => b.days - a.days);
}
