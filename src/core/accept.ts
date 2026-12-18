import { toClock } from "./events";
import { acceptedTo, entry, type Accepted, type LogEntry } from "./log";
import type { Schedule } from "./schedule";

/**
 * The accepted plan (TODO R4.2): what the user has seen and agreed to, from a
 * date on. Re-plans pay a small cost for moving away from it, and the Today
 * screen shows what changed since. Stored in the log, never a version.
 */
export function acceptEntry(s: Schedule, from: string): LogEntry {
  const alloc: Accepted["alloc"] = [];
  s.days.forEach((d) => {
    if (d.date < from) return;
    // done blocks too: the day's hours are what the plan is compared against
    for (const x of d.sessions) {
      alloc.push({ workId: s.buckets[x.bucketIndex].id, date: d.date, hours: x.duration, start: toClock(x.start * 60) });
    }
  });
  // a two-level horizon (coarse.ts): its boundary, kept by later re-plans (CoarseOptions.hold), and its far
  // cells, compared per cell (their days' hours are a spread of the cell's)
  const c = s.stats.coarse;
  const cells = c?.farCells.filter((x) => x.to >= from);
  return entry({ kind: "accept", from, ...(s.days.length && { to: s.days[s.days.length - 1].date }), ...(c && { near: c.nearEnd }), ...(cells?.length && { cells }), alloc });
}

export interface PlanChange {
  workId: string;
  name: string;
  /** dates whose hours for this item went down / up, with the difference */
  less: { date: string; hours: number }[];
  more: { date: string; hours: number }[];
}

/** Hours per item per day that differ from the accepted plan, from `from` on (moved times on the same day don't count). */
export function changesSinceAccepted(s: Schedule, accepted: Accepted | null, from: string): PlanChange[] {
  if (!accepted) return [];
  const start = from > accepted.from ? from : accepted.from;
  // days past what it covered aren't accepted yet: nothing to compare them with
  const end = acceptedTo(accepted);
  const was = new Map<string, number>();
  for (const a of accepted.alloc) if (a.date >= start) was.set(`${a.workId}|${a.date}`, (was.get(`${a.workId}|${a.date}`) ?? 0) + a.hours);
  const out: PlanChange[] = [];
  s.buckets.forEach((b, bi) => {
    const c: PlanChange = { workId: b.id, name: b.name, less: [], more: [] };
    s.days.forEach((d, di) => {
      if (d.date < start || d.date > end) return;
      const now = s.alloc[bi][di];
      const before = was.get(`${b.id}|${d.date}`) ?? 0;
      was.delete(`${b.id}|${d.date}`);
      const diff = Math.round((now - before) * 4) / 4;
      if (diff < 0) c.less.push({ date: d.date, hours: -diff });
      if (diff > 0) c.more.push({ date: d.date, hours: diff });
    });
    if (c.less.length || c.more.length) out.push(c);
  });
  // accepted hours of work that's no longer planned (dropped, done, deleted)
  const gone = new Map<string, { date: string; hours: number }[]>();
  for (const [k, h] of was) {
    const [workId, date] = k.split("|");
    if (h > 0) gone.set(workId, [...(gone.get(workId) ?? []), { date, hours: h }]);
  }
  for (const [workId, less] of gone) if (!out.some((c) => c.workId === workId)) out.push({ workId, name: workId, less, more: [] });
  return out;
}
