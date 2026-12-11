import { addDays, type ISODate } from "./dates";
import type { Work } from "./schema";

/**
 * A study template (TODO "Before more days" D1): the parts an exam needs, with their session rules
 * and their order, from a few numbers. The order is by dates, not "after" links (cheap for the
 * solver, A2): writing and problems are due first, reviews start the next day, past exams in the
 * last days before the exam.
 * - Writing flashcards: at least 30m a sitting.
 * - Problems: at least 45m a sitting.
 * - Reviews: 15–45m, never two days running (`spread` 2).
 * - Past exams: one unbroken sitting of the exam's length each.
 */
export interface StudyKit {
  sections: number;
  /** hours per section */
  write: number;
  review: number;
  problems?: number;
  past?: { count: number; hours: number };
  /** the exam's date; everything is due the day before */
  exam: ISODate;
  today: ISODate;
}

/** The dates the parts follow: writing and problems due by `writeBy`, past exams from `pastFrom`. */
export function studyDates(k: Pick<StudyKit, "sections" | "past" | "exam" | "today">) {
  const last = addDays(k.exam, -1);
  const clamp = (d: ISODate) => (d < k.today ? k.today : d > last ? last : d);
  const pastFrom = clamp(addDays(k.exam, -((k.past?.count ?? 0) + 1)));
  // reviews need days: about two per section before the exam, and the past exams after the writing
  const writeBy = clamp(addDays(k.exam, -Math.max(4, 2 * k.sections, (k.past?.count ?? 0) + 3)));
  return { writeBy, reviewFrom: clamp(addDays(writeBy, 1)), pastFrom, last };
}

export function studyParts(parent: Pick<Work, "id" | "color">, k: StudyKit, newId: () => string): Work[] {
  const { writeBy, reviewFrom, pastFrom, last } = studyDates(k);
  const part = (name: string, hours: number, extra: Partial<Work>): Work => ({ id: newId(), name, color: parent.color, parent: parent.id, demand: { kind: "fixed", hours }, ...extra });
  const out: Work[] = [];
  for (let i = 1; i <= k.sections; i++) {
    if (k.write > 0) out.push(part(`Flashcards writing: section ${i}`, k.write, { deadline: writeBy, minSession: 0.5 }));
    if ((k.problems ?? 0) > 0) out.push(part(`Problems: section ${i}`, k.problems!, { deadline: writeBy, minSession: 0.75 }));
  }
  for (let i = 1; i <= k.sections; i++)
    if (k.review > 0) out.push(part(`Flashcards review: section ${i}`, k.review, { start: reviewFrom, deadline: last, minSession: 0.25, maxPerDay: 0.75, spread: 2, mixing: 1 }));
  for (let i = 1; i <= (k.past?.count ?? 0); i++) {
    const h = k.past!.hours;
    out.push(part(`Past exam ${i}`, h, { start: pastFrom, deadline: last, minSession: h, sitting: { min: h, max: h } }));
  }
  return out;
}

/** Hours the template adds up to. */
export const studyHours = (k: Pick<StudyKit, "sections" | "write" | "review" | "problems" | "past">) =>
  k.sections * (k.write + k.review + (k.problems ?? 0)) + (k.past ? k.past.count * k.past.hours : 0);
