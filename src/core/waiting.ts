import type { ISODate } from "./dates";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { subtreeIds } from "./work";

/**
 * Repeating groups "in order" held up by an occurrence that was missed: each occurrence waits for the one
 * before, so one left undone past its dates (it gets no more time) leaves every later one without time too.
 * "Occurrences overlap" (`Work.overlap`) lets them go on; so does finishing or removing the missed one.
 */
export interface WaitingGroup {
  id: string;
  name: string;
  /** the first occurrence missed: the date in its id */
  missed: ISODate;
  /** later occurrences short of time */
  held: number;
  /** the hours they're short */
  hours: number;
}

export function waitingGroups(input: Pick<PlanInput, "work">, sched: Pick<Schedule, "buckets"> | null, today: ISODate): WaitingGroup[] {
  if (!sched) return [];
  const out: WaitingGroup[] = [];
  for (const w of input.work) {
    if (!w.repeat || !w.inOrder || w.overlap || w.reminder || !input.work.some((x) => x.parent === w.id)) continue;
    const ids = subtreeIds(input.work, w.id);
    // its occurrences' tasks ("prep@2026-12-14") and far ones summed ("m@~2027-03-01", lazy.ts)
    const mine = sched.buckets.flatMap((b) => {
      const m = b.id.match(/^(.+)@(~?)(\d{4}-\d{2}-\d{2})$/);
      return m && ids.has(m[1]) ? [{ b, date: m[3] }] : [];
    });
    const missed = mine
      .filter(({ b }) => !b.summed && b.mode === "fixed" && b.doneOn === null && b.deadline < today && b.shortfall >= 0.25)
      .map((x) => x.date)
      .sort()[0];
    if (!missed) continue;
    const held = mine.filter(({ b, date }) => date > missed && b.deadline >= today && b.shortfall >= 0.25);
    if (!held.length) continue;
    out.push({
      id: w.id,
      name: w.name,
      missed,
      held: new Set(held.filter(({ b }) => !b.summed).map((x) => x.date)).size + held.reduce((n, { b }) => n + (b.summed?.ids.length ?? 0), 0),
      hours: held.reduce((h, { b }) => h + b.shortfall, 0),
    });
  }
  return out;
}

/** Turns "Occurrences overlap" on for these groups. */
export function letOverlap(d: Pick<PlanInput, "work">, ids: string[]): void {
  for (const w of d.work) if (ids.includes(w.id) && w.repeat && w.inOrder) w.overlap = true;
}
