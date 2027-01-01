import { addDays, type ISODate } from "./dates";
import { refOf } from "./date-ref";
import { eventProject, type Exam, isExamCategory, markerProject } from "./project-link";
import { projectOf } from "./projects";
import type { DateRef, PlanInput, Work } from "./schema";

/**
 * Exams and the work for them (DESIGN §3.13): an exam is a marker of that kind, or an event on one date in the category
 * exam, test or final. Its work is ordinary tasks that are due before it, by a reference to it.
 */
type Plan = Pick<PlanInput, "work" | "events" | "markers" | "noExamWork">;

/** Those still ahead with a day left before them, soonest first. */
export function examsAhead(input: Plan, today: ISODate): Exam[] {
  const all: Exam[] = [
    ...input.markers.filter((m) => m.kind === "exam").map((m) => ({ kind: "marker" as const, id: m.id, title: m.title, date: m.date, ...(m.time && { time: m.time }) })),
    ...input.events.filter((e) => e.date !== undefined && isExamCategory(e.category)).map((e) => ({ kind: "event" as const, id: e.id, title: e.title, date: e.date!, time: e.start })),
  ];
  return all.filter((e) => e.date > today).sort((a, b) => (a.date + (a.time ?? "") < b.date + (b.time ?? "") ? -1 : 1));
}

export const examProject = (input: Plan, e: Pick<Exam, "kind" | "id">): Work | undefined => {
  const [m, ev] = e.kind === "marker" ? [input.markers.find((x) => x.id === e.id), undefined] : [undefined, input.events.find((x) => x.id === e.id)];
  return m ? markerProject(input, m) : ev && eventProject(input, ev);
};

/** The tasks and projects due by it, done ones too. */
export const workFor = (input: Plan, e: Pick<Exam, "kind" | "id">): Work[] => input.work.filter((w) => ((r) => r?.kind === e.kind && r.id === e.id)(refOf(w, "deadline")));

/** Due the day before it, wherever it moves. */
export const eveOf = (e: Exam): { date: ISODate; ref: DateRef } => ({ date: addDays(e.date, -1), ref: { kind: e.kind, id: e.id, days: -1 } });

/**
 * The exams nothing is linked to yet. Work in its project with a deadline of its own by the exam counts as well: it was
 * thought of, only not linked. `noExamWork`: those you said need none.
 */
export function examsWithoutWork(input: Plan, today: ISODate): Exam[] {
  return examsAhead(input, today).filter((e) => {
    if (input.noExamWork?.includes(e.id) || workFor(input, e).length) return false;
    const p = examProject(input, e);
    return !p || !input.work.some((w) => w.deadline && w.deadline > today && w.deadline <= e.date && projectOf(input.work, w.id)?.id === p.id);
  });
}
