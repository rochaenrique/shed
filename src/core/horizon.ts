import { addDays, type ISODate } from "./dates";
import { resolveDateRefs } from "./date-ref";
import { pruneProjectLinks } from "./project-link";
import type { PlanInput } from "./schema";

/**
 * A rolling end (TODO "a longer time range"): the plan ends this many years after today, so nothing is ever
 * after the end. The stored plan says `horizon.rolling` and keeps `horizon.end` as it was (the last fixed
 * end), so it doesn't change because a day passed. What reads a plan reads it resolved (`resolveHorizon`:
 * `end` computed from today), and an edit of a resolved plan is put back as stored (`editResolved`).
 */
export const ROLLING_YEARS = 2;

/** "Fixed date" from a rolling end with nothing dated to go by: at least this many days from today. */
export const FIXED_END_MIN_DAYS = 91;

/** The same day `n` years later (29 Feb becomes 1 Mar). */
export function addYears(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y + n, m - 1, day)).toISOString().slice(0, 10);
}

/** A rolling plan's end today; never before its start. */
export function rollingEnd(today: ISODate, start: ISODate = today): ISODate {
  const end = addYears(today, ROLLING_YEARS);
  return end > start ? end : start;
}

// the same object for the same plan and end, so views and caches keyed on it stay put
const resolved = new WeakMap<object, unknown>();

/** The plan with a rolling end computed from `today`; a fixed one (or one already resolved) as it is. */
export function resolveHorizon<T extends Pick<PlanInput, "horizon">>(p: T, today: ISODate): T {
  if (!p.horizon.rolling) return p;
  const end = rollingEnd(today, p.horizon.start);
  if (p.horizon.end === end) return p;
  const have = resolved.get(p) as T | undefined;
  if (have?.horizon.end === end) return have;
  const out = { ...p, horizon: { ...p.horizon, end } };
  resolved.set(p, out);
  return out;
}

/**
 * An edit of a plan as it's read (resolved), given back as it's stored. A rolling plan keeps its stored end;
 * an edit that sets an end date makes the end fixed.
 */
export function editResolved<T extends PlanInput>(stored: T, today: ISODate, mutate: (draft: T) => T | void): T {
  const view = resolveHorizon(stored, today);
  const draft = structuredClone(view);
  // a date that follows another (a task due "the day before Exam") keeps in step with what it follows
  // and no event, marker or reminder keeps a link to a project that is gone (project-link.ts)
  const next = pruneProjectLinks(resolveDateRefs(mutate(draft) ?? draft, today).input);
  if (!next.horizon.rolling || !stored.horizon.rolling) return next;
  if (next.horizon.end !== view.horizon.end) {
    const { rolling: _, ...fixed } = next.horizon;
    void _;
    return { ...next, horizon: fixed };
  }
  return { ...next, horizon: { ...next.horizon, end: stored.horizon.end } };
}

/**
 * The end offered when a rolling plan goes back to a fixed one: the latest date anything in it has (a
 * deadline, a start, a marker, a routine's range), so nothing drops out of the plan, and at least three months.
 */
export function fixedEndFor(p: PlanInput, today: ISODate): ISODate {
  const latest = [
    ...p.work.filter((w) => w.status !== "dropped").flatMap((w) => [w.deadline, w.start]),
    ...p.markers.map((m) => m.date),
    ...(p.ranges ?? []).map((r) => r.to),
    addDays(today > p.horizon.start ? today : p.horizon.start, FIXED_END_MIN_DAYS),
  ]
    .filter((d): d is ISODate => !!d && d <= p.horizon.end)
    .sort()
    .pop();
  return latest ?? p.horizon.end;
}

/** The overviews that draw every day (Timeline, the Dates calendar) stop this far past today on a rolling plan. */
export const DRAWN_AHEAD_DAYS = 182;

/**
 * The last day those draw: the plan's end; on a rolling plan six months ahead, or further for a day asked
 * for (`also`: the selected or focused one).
 */
export function drawnTo(horizon: PlanInput["horizon"], today: ISODate, ...also: (ISODate | null | undefined)[]): ISODate {
  if (!horizon.rolling) return horizon.end;
  const to = [addDays(today > horizon.start ? today : horizon.start, DRAWN_AHEAD_DAYS), ...also].filter((d): d is ISODate => !!d).sort().pop()!;
  return to < horizon.end ? to : horizon.end;
}
