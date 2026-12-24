import { ensureProject } from "@/core/projects";
import type { PlanInput } from "@/core/schema";
import { applySeries, parseGen, parseSeriesText, seriesToText } from "@/core/series-text";
import { parseTimetable, timetableEvents, type TimetableClass } from "@/core/timetable";
import { PALETTE, uid } from "./ids";

/** Each project's repeating events (classes, meetings, rides) and the tasks they make, as text; and a timetable pasted. */

type Recurring = Parameters<typeof applySeries>[1];

export const recurringText = (inputs: Pick<PlanInput, "events" | "series" | "horizon">) => seriesToText(inputs);
export const readRecurring = (text: string, inputs: PlanInput) => parseSeriesText(text, inputs, uid);
/** What was typed takes the place of every project's repeating events; a new name makes a project. */
export function setRecurring(d: PlanInput, v: Recurring) {
  for (const name of v.projects) ensureProject(d, name, uid, PALETTE);
  applySeries(d, v, true);
}

// ───────────── a timetable pasted ─────────────

/** The classes found in a timetable, the subjects they are of, and what couldn't be read. */
export function readTimetable(text: string) {
  const { classes, errors } = parseTimetable(text);
  return { classes, errors, subjects: [...new Set(classes.map((c) => c.subject))] };
}

type Generates = Exclude<ReturnType<typeof parseGen>, string>;
/** What each class generates ("prep 15m day before evening; review 45m until next"), and the first thing that couldn't be read. */
export function readClassRules(text: string): { rules: Generates[]; error?: string } {
  const gens = text
    .split(/\s*;\s*/)
    .filter(Boolean)
    .map((r) => parseGen(r));
  return { rules: gens.filter((x): x is Generates => typeof x !== "string"), error: gens.find((g) => typeof g === "string") as string | undefined };
}

/** The classes as weekly events (those there already are left out), each subject a project, with the rules where it has none. */
export function addTimetable(d: PlanInput, t: { classes: TimetableClass[]; subjects: string[] }, term: { from: string; to: string }, rules: Generates[]) {
  const evs = timetableEvents(t.classes, term, uid).filter(
    (e) => !d.events.some((x) => x.project === e.project && x.start === e.start && JSON.stringify(x.weekdays) === JSON.stringify(e.weekdays)),
  );
  for (const s of t.subjects) ensureProject(d, s, uid, PALETTE);
  d.events.push(...evs);
  if (rules.length)
    for (const s of t.subjects)
      if (!d.series.some((x) => x.project === s)) d.series.push({ id: uid(), project: s, rules: rules.map((generates) => ({ generates })) });
}
