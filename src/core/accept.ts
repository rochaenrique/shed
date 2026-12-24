import { addDays, formatShort } from "./dates";
import { toClock } from "./events";
import { acceptedTo, entry, type Accepted, type LogEntry } from "./log";
import type { Schedule } from "./schedule";

/**
 * An accept covers this many days (up to a far cell's end): all of a plan up to six months, and of a longer
 * one (a rolling end is two years out) what's near enough to mean something; the log is saved and synced whole,
 * and two years of blocks were 300 KB per accept.
 */
export const ACCEPT_DAYS = 182;

/**
 * The accepted plan (TODO R4.2): what the user has seen and agreed to, from a
 * date on. Re-plans pay a small cost for moving away from it, and the Today
 * screen shows what changed since. Stored in the log, never a version.
 */
export function acceptEntry(s: Schedule, from: string): LogEntry {
  const alloc: Accepted["alloc"] = [];
  const c = s.stats.coarse;
  const limit = addDays(from, ACCEPT_DAYS);
  let to = s.days[s.days.length - 1]?.date;
  // cut at a far cell's end, so no cell is half covered
  if (to && to > limit) to = c?.farCells.filter((x) => x.to <= limit).pop()?.to ?? limit;
  s.days.forEach((d) => {
    if (d.date < from || d.date > to!) return;
    // done blocks too: the day's hours are what the plan is compared against
    if (d.list) {
      // a List day: hours, and a time only where you set one
      for (const x of d.list) alloc.push({ workId: s.buckets[x.bucketIndex].id, date: d.date, hours: x.hours, ...(x.at !== undefined && { start: toClock(x.at) }) });
      return;
    }
    for (const x of d.sessions) {
      alloc.push({ workId: s.buckets[x.bucketIndex].id, date: d.date, hours: x.duration, start: toClock(x.start * 60) });
    }
  });
  // a two-level horizon (coarse.ts): its boundary, kept by later re-plans (CoarseOptions.hold), and its far
  // cells, compared per cell (their days' hours are a spread of the cell's)
  const cells = c?.farCells.filter((x) => x.to >= from && x.from <= to!);
  return entry({ kind: "accept", from, ...(to && { to }), ...(c && { near: c.nearEnd }), ...(cells?.length && { cells }), alloc });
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
 * A generated occurrence's or a summed task's series, the same for both (`plants@2027-03-05` and
 * `plants@~2027-03-01` → `plants@~`, `ev@2027-03-04#s0:Math` → `ev@~#s0:Math`); null for other work.
 */
export function seriesItem(id: string): string | null {
  const m = id.match(/^(.*)@~?\d{4}-\d{2}-\d{2}(.*)$/);
  return m ? `${m[1]}@~${m[2]}` : null;
}

/** A change's dates as shown: the day, or a far cell's first and last day ("Mar 1–28"). */
export const changeDates = (x: { date: string; to?: string }) => (x.to ? `${formatShort(x.date)}–${x.to.slice(0, 7) === x.date.slice(0, 7) ? Number(x.to.slice(8)) : formatShort(x.to)}` : formatShort(x.date));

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
  // inside a far cell run, a series' occurrences and its summed task (lazy.ts: `plants@2027-03-05`,
  // `plants@~2027-03-01`) are one item: turning far days by week on, or a cell coming near, isn't a change
  const itemOf = (workId: string, key: string) => (key.startsWith("~") ? (seriesItem(workId) ?? workId) : workId);
  const was = new Map<string, number>();
  for (const a of accepted.alloc) {
    if (a.date < start || a.date > end) continue;
    const k = keyOf(a.date);
    const id = `${itemOf(a.workId, k)}|${k}`;
    was.set(id, (was.get(id) ?? 0) + a.hours);
  }
  // now's hours per item and key, in the buckets' order; an item's name and id are its first bucket's
  const now = new Map<string, Map<string, number>>();
  const shown = new Map<string, { workId: string; name: string }>();
  s.buckets.forEach((b, bi) => {
    s.days.forEach((d, di) => {
      if (d.date < start || d.date > end) return;
      const k = keyOf(d.date);
      const item = itemOf(b.id, k);
      if (!shown.has(item)) shown.set(item, { workId: b.id, name: b.name });
      const m = now.get(item) ?? new Map<string, number>();
      now.set(item, m);
      m.set(k, (m.get(k) ?? 0) + s.alloc[bi][di]);
    });
  });
  const out: PlanChange[] = [];
  for (const [item, m] of now) {
    const c: PlanChange = { ...shown.get(item)!, less: [], more: [] };
    for (const [k, h] of m) {
      const before = was.get(`${item}|${k}`) ?? 0;
      was.delete(`${item}|${k}`);
      const diff = Math.round((h - before) * 4) / 4;
      if (diff < 0) c.less.push({ ...span(k), hours: -diff });
      if (diff > 0) c.more.push({ ...span(k), hours: diff });
    }
    if (c.less.length || c.more.length) out.push(c);
  }
  // accepted hours of work that's no longer planned (dropped, done, deleted)
  const gone = new Map<string, { date: string; hours: number; to?: string }[]>();
  for (const [k, h] of was) {
    const i = k.lastIndexOf("|");
    const [workId, key] = [k.slice(0, i), k.slice(i + 1)];
    if (h > 0) gone.set(workId, [...(gone.get(workId) ?? []), { ...span(key), hours: h }]);
  }
  for (const [item, less] of gone) {
    // a series gone from far cells (`plants@~`): shown by its series' id, which views name
    const workId = item.endsWith("@~") ? item.slice(0, -2) : item;
    const at = out.find((c) => c.workId === workId);
    if (at) at.less.push(...less);
    else out.push({ workId, name: workId, less, more: [] });
  }
  return out;
}
