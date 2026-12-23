import { refOf } from "./date-ref";
import type { ISODate } from "./dates";
import type { PlanInput, Work } from "./schema";
import { ancestors, hasOwnTime } from "./work";

/**
 * Moving the plan's end later (TODO "Before more days" A4): what changes, so nothing changes silently.
 * - `drifting`: tasks with no deadline (none up their tree either) are due at the plan's end, so they
 *   would move to the new end (Examen Practicas Prep went past its exam this way).
 * - `openRepeats`: repeating tasks (and weekly totals) with no deadline go on until the end, so they'd run on.
 * - `openClasses`: a project's repeating events (classes) with no end date run on, with the work they generate.
 * - `nowCounted`: tasks due or starting between the two ends, left out until now (compile's afterEnd).
 */
export interface EndMove {
  oldEnd: ISODate;
  newEnd: ISODate;
  drifting: { id: string; name: string }[];
  openRepeats: { id: string; name: string }[];
  openClasses: { id: string; name: string }[];
  nowCounted: { id: string; name: string; date: ISODate }[];
}

/** What moving the end to `newEnd` changes; null when it doesn't move later or nothing changes. */
export function endMoveReview(p: PlanInput, newEnd: ISODate): EndMove | null {
  const oldEnd = p.horizon.end;
  if (newEnd <= oldEnd) return null;
  const byId = new Map(p.work.map((w) => [w.id, w]));
  const kids = new Set(p.work.flatMap((w) => (w.parent !== undefined ? [w.parent] : [])));
  const dated = (w: Work) => !!(w.deadline || refOf(w, "deadline"));
  const live = (w: Work) => w.status !== "dropped" && !ancestors(p.work, w.id, byId).some((a) => a.status === "dropped");
  const inRepeat = (w: Work) => !!w.repeat || ancestors(p.work, w.id, byId).some((a) => !!a.repeat);

  const drifting = p.work
    .filter((w) => live(w) && !inRepeat(w) && !w.setTime && !w.reminder && hasOwnTime(w) && !kids.has(w.id))
    .filter((w) => w.demand.kind !== "rate" && !dated(w) && !ancestors(p.work, w.id, byId).some(dated))
    .map((w) => ({ id: w.id, name: w.name }));
  // a weekly total goes on like a repeat: it doesn't move to the new end, it runs until it
  const goesOn = (w: Work) => !!w.repeat || (w.demand.kind === "rate" && !inRepeat(w) && !ancestors(p.work, w.id, byId).some(dated));
  const openRepeats = p.work.filter((w) => live(w) && goesOn(w) && !dated(w)).map((w) => ({ id: w.id, name: w.name }));
  const openClasses = p.events.filter((e) => (e.project || e.generates?.length) && (e.weekdays?.length || e.everyDays) && !e.to).map((e) => ({ id: e.id, name: `${e.title} ${e.start}` }));
  const nowCounted = p.work
    .filter(live)
    .flatMap((w) => {
      const date = [w.deadline, w.start].filter((d): d is string => !!d && d > oldEnd && d <= newEnd).sort()[0];
      return date ? [{ id: w.id, name: w.name, date }] : [];
    });
  if (!drifting.length && !openRepeats.length && !openClasses.length && !nowCounted.length) return null;
  return { oldEnd, newEnd, drifting, openRepeats, openClasses, nowCounted };
}

/** What to keep at the old end when the end becomes rolling: two years on, only what's meant to go on should. */
export const rollingKeep = (m: EndMove, today: ISODate) => {
  // an end already past: keeping to it would make undated work overdue
  const ahead = m.oldEnd >= today;
  return { drifting: ahead, repeats: false, classes: ahead };
};

/**
 * Moves the end, and keeps the chosen items to the old end (deadlines on tasks and repeats, an end date on
 * classes). `rolling`: the end becomes a rolling one (horizon.ts) instead of `newEnd`.
 */
export function applyEndMove(d: PlanInput, m: EndMove, keep: { drifting: boolean; repeats: boolean; classes: boolean }, rolling = false) {
  if (rolling) d.horizon.rolling = true;
  else {
    d.horizon.end = m.newEnd;
    delete d.horizon.rolling;
  }
  const ids = new Set([...(keep.drifting ? m.drifting : []), ...(keep.repeats ? m.openRepeats : [])].map((x) => x.id));
  for (const w of d.work) if (ids.has(w.id) && !w.deadline && !refOf(w, "deadline")) w.deadline = m.oldEnd;
  if (keep.classes) {
    const ev = new Set(m.openClasses.map((x) => x.id));
    for (const e of d.events) if (ev.has(e.id) && !e.to) e.to = m.oldEnd;
  }
}

/**
 * Ends worth offering past the current one (TODO "Before more days", then: allow more days): the last
 * deadline, the last marker (an exam, the term's end) and the end of the last routine range (a trip).
 * Latest first per kind, at most one per kind, the same date once.
 */
export function suggestedEnds(p: Pick<PlanInput, "horizon" | "work" | "markers"> & Partial<Pick<PlanInput, "ranges" | "routines">>): { date: ISODate; why: string }[] {
  const after = (d: ISODate | undefined): d is ISODate => !!d && d > p.horizon.end;
  const latest = <T,>(xs: T[], date: (x: T) => ISODate | undefined) => xs.filter((x) => after(date(x))).sort((a, b) => (date(a)! < date(b)! ? 1 : -1))[0];
  const out: { date: ISODate; why: string }[] = [];
  const add = (date: ISODate | undefined, why: string) => date && !out.some((o) => o.date === date) && out.push({ date, why });
  const w = latest(p.work.filter((x) => x.status !== "dropped"), (x) => x.deadline);
  add(w?.deadline, `${w?.name}'s deadline`);
  const m = latest(p.markers, (x) => x.date);
  add(m?.date, m?.title ?? "a marker");
  const r = latest(p.ranges ?? [], (x) => x.to);
  add(r?.to, `the end of ${p.routines?.find((x) => x.id === r?.routine)?.name ?? "a routine"}`);
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
