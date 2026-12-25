import { readFieldRef } from "@/core/date-ref";
import { addDays, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { countsFromDone } from "@/core/reminders";
import { MAX_TIMES, readStop, seriesOf, setStop, stopAfter, stopAt, stopFollows, stopOf, stopText, upcoming, type RepeatStop, type StopRead } from "@/core/repeat-stop";
import type { PlanInput, Work } from "@/core/schema";
import { hasChildren, removeWork } from "@/core/work";
import { confirmDelete } from "./questions";
import type { Mutator } from "./session";

/** Where a repeating task stops (core/repeat-stop.ts), as its editor and the palette take it. */

/** Reads what's typed for a repeating task's stop: its days as any date field here takes them. */
export function readStopFor(text: string, w: Work, inputs: PlanInput, today: ISODate, here?: ISODate): StopRead {
  return readStop(text, w, {
    planStart: inputs.horizon.start,
    today,
    here,
    readDay: (t) => {
      const r = readFieldRef(t, { input: inputs, today }, { id: w.id, field: "deadline" });
      return r.ok ? r.date : null;
    },
  });
}

type Update = (m: Mutator, key?: string) => void;
/** The last one, picked by its day: its number is said too. */
const oneOn = (o: { date: ISODate; n: number }) => ({ value: o.date, label: `${WEEKDAY_SHORT[weekdayIndex(o.date)]} ${formatShort(o.date)} · #${o.n}` });
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Where it stops now: its last one and which one that is (`last` null: before its first); null when it goes on. */
export const stopNow = (w: Work, planStart: ISODate) => stopOf(w, planStart);
export type StopNow = ReturnType<typeof stopNow>;
/** The most times it can be told to happen. */
export const MOST_TIMES = MAX_TIMES;

/** What its editor shows, for where it stops now. */
export function stopField(w: Work, planStart: ISODate, now: StopNow, today: ISODate) {
  const next = upcoming(w, planStart, today, 60);
  const left = now?.last ? next.filter((o) => o.date <= now.last!).length : 0;
  return {
    // its days aren't known ahead (reminders.ts): only a last day can be said
    byDay: countsFromDone(w),
    next,
    /** "Last one Thu Jan 14 (5 times), 2 to come" */
    says: `${cap(stopText(now))}${now?.last ? (now.last < today ? ", in the past" : left > 0 && left < now.n ? `, ${left} to come` : "") : ""}${stopFollows(w) ? ", following another date" : ""}`,
  };
}

/** The ones it can stop with (or after), to pick from; the one picked is kept when it isn't ahead anymore. */
export const stopChoices = (next: { date: ISODate; n: number }[], now: StopNow, picked: string | null | undefined) => [
  { value: "", label: "pick one…" },
  ...(picked && now && !next.some((o) => o.date === picked) ? [oneOn({ date: picked, n: now.n })] : []),
  ...next.map(oneOn),
];

/** A stop as typed ("5 more", "2 after Jan 14", "before Exam"), and what it means, said before it's set. */
export function typedStop(text: string, w: Work, inputs: PlanInput, today: ISODate): { ok: true; stop: RepeatStop | null; says: string } | { ok: false; says: string } {
  const r = readStopFor(text, w, inputs, today);
  return r.ok ? { ok: true, stop: r.stop, says: `${cap(stopText(r.stop))}${r.stop?.moved ? ": none that day, so the one before" : ""}` } : { ok: false, says: r.error };
}

/** Stops after so many times in all; null for a number it can't be. */
export const stopAfterTimes = (w: Work, planStart: ISODate, n: number) => stopAfter(w, planStart, n);
/** Stops with the one on a day, or `plus` after that one. */
export const stopWithOne = (w: Work, planStart: ISODate, day: ISODate, plus = 0) => stopAt(w, planStart, day, plus);
/** Sets where it stops (null: it goes on). It is kept as the task's deadline, where its repeating ends. */
export const stopRepeating = (d: PlanInput, id: string, stop: RepeatStop | null) => setStop(d, id, stop);

/** The repeating task that an occurrence (its id) is one of, with the occurrence's day; null for any other task. */
export const seriesOfTask = (work: Work[], id: string) => seriesOf(work, id);

/** Stops the repeat at one of its occurrences: with it, or `before` it, so this one and every later one go. */
export async function stopSeriesAt({ template, date }: { template: Work; date: ISODate }, before: boolean, { inputs, update, onGone }: { inputs: PlanInput; update: Update; /** the occurrence is no more */ onGone: () => void }) {
  const stop = stopAt(template, inputs.horizon.start, before ? addDays(date, -1) : date);
  // the first one: nothing is left of it, so the task goes
  if (!stop) return removeSeries(template, inputs, update, onGone);
  update((d) => setStop(d, template.id, stop));
  if (before) onGone();
}

async function removeSeries(t: Work, inputs: PlanInput, update: Update, onGone: () => void) {
  if (!(await confirmDelete(t.name, hasChildren(inputs.work, t.id)))) return;
  update((d) => {
    const { work, removed } = removeWork(d.work, t.id);
    d.work = work;
    d.locks = d.locks.filter((l) => !removed.has(l.workId.split("@")[0]));
  });
  onGone();
}
