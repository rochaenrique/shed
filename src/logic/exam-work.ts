import { setDay } from "@/core/date-ref";
import { formatShort, type ISODate } from "@/core/dates";
import { eveOf, examProject, examsAhead, examsWithoutWork, workFor } from "@/core/exam-work";
import type { LogEntry } from "@/core/log";
import { countdownText, type Exam } from "@/core/project-link";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { createListeners } from "./device";

/**
 * Work for an exam (core/exam-work.ts), linked from tasks you have: the exam is made once, and shed says that nothing
 * is linked to it yet, in Today and in its editor, until something is or you say it needs none.
 */
export type { Exam };
type Ref = Pick<Exam, "kind" | "id">;

/** The exam in an editor, or undefined: it isn't one, or it is over. */
export const examOf = (inputs: PlanInput, ref: Ref, today: ISODate): Exam | undefined => examsAhead(inputs, today).find((e) => e.kind === ref.kind && e.id === ref.id);
export const needsNone = (inputs: PlanInput, id: string) => !!inputs.noExamWork?.includes(id);
export function setNeedsNone(d: PlanInput, id: string, on: boolean) {
  const rest = (d.noExamWork ?? []).filter((x) => x !== id);
  if (on) d.noExamWork = [...rest, id];
  else if (rest.length) d.noExamWork = rest;
  else delete d.noExamWork;
}
export const linkedWork = (inputs: PlanInput, ref: Ref) => workFor(inputs, ref).map((w) => ({ id: w.id, name: w.name }));

/** The task is due the day before the exam, and moves with it. */
export function linkWork(d: PlanInput, e: Exam, workId: string) {
  const w = d.work.find((x) => x.id === workId);
  if (!w) return;
  const { date, ref } = eveOf(e);
  setDay(w, "deadline", date, ref);
  setNeedsNone(d, e.id, false);
}
/** It keeps the date, as a plain one. */
export function unlinkWork(d: PlanInput, workId: string) {
  const w = d.work.find((x) => x.id === workId);
  if (w) setDay(w, "deadline", w.deadline);
}

/** The next exam with nothing linked, as Today says it; null: none. */
export function examToSay(inputs: PlanInput, today: ISODate): { exam: Exam; says: string; more: number } | null {
  const [exam, ...more] = examsWithoutWork(inputs, today);
  return exam ? { exam, says: `${exam.title} is ${((t) => (t === "tomorrow" ? t : `in ${t}`))(countdownText(exam.date, today))} (${formatShort(exam.date)}), with no work linked to it.`, more: more.length } : null;
}

/** What could be the work for it: open tasks, its project's first under their own heading. */
export function workChoices(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], e: Exam, today: ISODate): { rows: TaskRow[]; group: (r: TaskRow) => string } {
  const p = examProject(inputs, e);
  const had = new Set(workFor(inputs, e).map((w) => w.id));
  // one made again each time has a deadline for each
  const rows = taskRows(inputs, sched, log, today).filter((r) => !r.done && r.status !== "dropped" && !r.w.repeat && !r.w.reminder && !had.has(r.w.id));
  const own = (r: TaskRow) => !!p && r.project?.id === p.id;
  return { rows: [...rows.filter(own), ...rows.filter((r) => !own(r))], group: (r) => (own(r) ? `In ${p!.name}` : (r.project?.name ?? "No project")) };
}
export const findChoices = (rows: TaskRow[], query: string, mode: SearchMode, today: ISODate, inputs: PlanInput) => (query.trim() ? rows.filter((r) => matches(r, query, mode, today, inputs)) : rows);

// ---- the exam whose work is being picked (exam-work.tsx)

const { subscribe, changed } = createListeners();
let picking: Ref | null = null;
export const examDialog = {
  get: () => picking,
  open(ref: Ref | null) {
    picking = ref && { kind: ref.kind, id: ref.id };
    changed();
  },
  subscribe,
};

/** The commands `exam-link` and `exam-none`, on the next exam with nothing linked. */
export function runExamCommand(id: string, r: { inputs: PlanInput | null | undefined; update: (m: (d: PlanInput) => void) => void; say?: (text: string) => void }, today: ISODate) {
  if (!r.inputs) return;
  const next = examToSay(r.inputs, today);
  // with work on each of them, more can still go to the next one
  const exam = next?.exam ?? (id === "exam-link" ? examsAhead(r.inputs, today)[0] : undefined);
  if (!exam) return r.say?.(examsAhead(r.inputs, today).length ? "Every exam ahead has work linked, or needs none." : "No exam ahead.");
  if (id === "exam-link") return examDialog.open(exam);
  r.update((d) => setNeedsNone(d, exam.id, true));
  r.say?.(`“${exam.title}” needs no work. Undo brings the reminder back.`);
}
