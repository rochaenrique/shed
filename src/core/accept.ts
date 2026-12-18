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
  /**
   * dates whose hours for this item went down / up, with the difference. Far cells (a two-level horizon)
   * compare as a whole: `date` is the cell's first day compared and `to` its last.
   */
  less: { date: string; hours: number; to?: string }[];
  more: { date: string; hours: number; to?: string }[];
}

/**
 * The runs of days compared as one (a two-level horizon, coarse.ts): far cells, then or now. Their days'
 * hours are a spread of each cell's total, so only the totals mean something. Overlapping cells (then's and
 * now's differ when the boundary or the four-week grid moved) merge.
 */
function cellRuns(s: Schedule, accepted: Accepted): { from: string; to: string }[] {
  const all = [...(accepted.cells ?? []), ...(s.stats.coarse?.farCells ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1));
  const out: { from: string; to: string }[] = [];
  for (const c of all) {
    const last = out[out.length - 1];
    if (last && c.from <= last.to) last.to = c.to > last.to ? c.to : last.to;
    else out.push({ ...c });
  }
  return out;
}

/**
 * Hours per item per day that differ from the accepted plan, from `from` on (moved times on the same day don't
 * count). Far cells, then or now, compare their totals (cellRuns), not their days.
 */
export function changesSinceAccepted(s: Schedule, accepted: Accepted | null, from: string): PlanChange[] {
  if (!accepted) return [];
  const start = from > accepted.from ? from : accepted.from;
  // days past what it covered aren't accepted yet: nothing to compare them with
  const end = acceptedTo(accepted);
  const runs = cellRuns(s, accepted);
  /** a date's key: itself, or its far cell's run */
  let r = 0;
  const runOf = new Map<string, number>();
  const keyOf = (date: string): string => {
    const hit = runOf.get(date);
    if (hit !== undefined) return `~${hit}`;
    while (r < runs.length && runs[r].to < date) r++;
    // dates come mostly in order; fall back to a search when they don't
    const k = r < runs.length && runs[r].from <= date ? r : runs.findIndex((x) => x.from <= date && date <= x.to);
    if (k >= 0) runOf.set(date, k);
    return k >= 0 ? `~${k}` : date;
  };
  const span = (key: string) => {
    if (!key.startsWith("~")) return { date: key };
    const run = runs[Number(key.slice(1))];
    const to = run.to < end ? run.to : end;
    return { date: run.from > start ? run.from : start, ...(to !== (run.from > start ? run.from : start) && { to }) };
  };
  const was = new Map<string, number>();
  for (const a of accepted.alloc) if (a.date >= start && a.date <= end) was.set(`${a.workId}|${keyOf(a.date)}`, (was.get(`${a.workId}|${keyOf(a.date)}`) ?? 0) + a.hours);
  const out: PlanChange[] = [];
  s.buckets.forEach((b, bi) => {
    const c: PlanChange = { workId: b.id, name: b.name, less: [], more: [] };
    const now = new Map<string, number>();
    const order: string[] = [];
    s.days.forEach((d, di) => {
      if (d.date < start || d.date > end) return;
      const k = keyOf(d.date);
      if (!now.has(k)) order.push(k);
      now.set(k, (now.get(k) ?? 0) + s.alloc[bi][di]);
    });
    for (const k of order) {
      const before = was.get(`${b.id}|${k}`) ?? 0;
      was.delete(`${b.id}|${k}`);
      const diff = Math.round((now.get(k)! - before) * 4) / 4;
      if (diff < 0) c.less.push({ ...span(k), hours: -diff });
      if (diff > 0) c.more.push({ ...span(k), hours: diff });
    }
    if (c.less.length || c.more.length) out.push(c);
  });
  // accepted hours of work that's no longer planned (dropped, done, deleted)
  const gone = new Map<string, { date: string; hours: number; to?: string }[]>();
  for (const [k, h] of was) {
    const i = k.indexOf("|");
    const [workId, key] = [k.slice(0, i), k.slice(i + 1)];
    if (h > 0) gone.set(workId, [...(gone.get(workId) ?? []), { ...span(key), hours: h }]);
  }
  for (const [workId, less] of gone) if (!out.some((c) => c.workId === workId)) out.push({ workId, name: workId, less, more: [] });
  return out;
}
