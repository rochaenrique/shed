import type { PlanInput } from "./schema";

/**
 * The phone version has no UI for some of the desktop's fields that decide another one: a deadline or start that
 * follows a marker, event or task (`deadlineRef`, `startRef`), the rolling end, a cycle's days. It keeps them
 * (read-plan.ts), so when an edit here sets the plain field by hand, the link has to go: the desktop would
 * otherwise put the old value back. Changes `next` in place.
 */
export function unlinkEdited(prev: PlanInput, next: PlanInput): void {
  if (next.horizon.rolling && next.horizon.end !== prev.horizon.end) delete next.horizon.rolling;
  const works = new Map(prev.work.map((w) => [w.id, w]));
  for (const w of next.work) {
    const was = works.get(w.id);
    if (!was) continue;
    if (w.deadlineRef && w.deadline !== was.deadline) delete w.deadlineRef;
    if (w.startRef && w.start !== was.start) delete w.startRef;
  }
  const events = new Map(prev.events.map((e) => [e.id, e]));
  for (const e of next.events) {
    const was = events.get(e.id);
    if (e.cycle && was && (e.everyDays !== was.everyDays || e.anchor !== was.anchor || e.date !== was.date)) delete e.cycle;
  }
}
