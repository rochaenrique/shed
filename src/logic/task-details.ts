import { lengthText, onGuess } from "./length";
import { afterEndNote } from "@/core/compile";
import { formatShort, type ISODate } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { toClock } from "@/core/events";
import { monthLabel, placeItems, type PlaceItem } from "@/core/far-view";
import { fixBlock } from "@/core/fixed";
import { generatedWork } from "@/core/generate";
import { viewLog, type LogEntry } from "@/core/log";
import { deadlineOf } from "@/core/markers";
import { examOfTask, examText } from "@/core/project-link";
import { countsFromDone, doneToday } from "@/core/reminders";
import { fmtH, fmtLogged, type Schedule } from "@/core/schedule";
import type { Lock, PlanInput, Work } from "@/core/schema";
import type { PlannedBlock } from "@/core/task-rows";
import { overdueIds } from "@/core/task-state";
import { waitingGroups, type WaitingGroup } from "@/core/waiting";
import { moveTarget, moveWork, placeOf, subtreeIds } from "@/core/work";
import { dayLabel } from "./labels";
import { confirmDelete } from "./questions";
import type { Mutator } from "./session";
import { dropOccurrence, isGroup, removeTasks } from "./task-edits";
import { blocksFrom, fixedBlocks, groupsOf, inRepeatingGroup, projectOfTask } from "./task-facts";

/**
 * What the task panel says of a task (task-editor.tsx): one of the plan's, an occurrence of a repeat or of an event's
 * rules (generated), or a far part of a series planned as one (summed). Its settings are in task-settings.ts.
 */

/** A line about the task. `kind`: how it is drawn, and what goes with it. */
export type Fact = { label: string; text: string; kind?: "off-plan" | "overdue" | "in-summed" | "summed" } | { label: string; text: string; kind: "exam"; date: ISODate } | { label: string; kind: "waiting"; group: WaitingGroup };

export function taskDetails(inputs: PlanInput, sched: Schedule | null, log: LogEntry[], workId: string, today: ISODate, nowMinute: number) {
  const w = inputs.work.find((x) => x.id === workId);
  const b = sched?.buckets.find((x) => x.id === workId);
  const generated = !w;
  // a summed far task (lazy.ts): several occurrences planned as one this far out; nothing of its own to edit
  const summed = b?.summed;
  const v = viewLog(log);
  const done = v.done.has(workId);
  // a far occurrence summed with others of its series (lazy.ts): no bucket of its own; the summed one it's in
  const inSum = !w && !b ? sched?.buckets.find((x) => x.summed?.ids.includes(workId)) : undefined;
  const genName = inSum ? generatedWork(inputs).find((x) => x.id === workId)?.name : undefined;
  // an occurrence's task: what the plan has of it
  const own = workId.split("@")[0];
  const project = projectOfTask(inputs.work, own);
  const hasParts = isGroup(inputs, workId);
  const isParent = !!w && hasParts;
  const logged = v.actuals.filter((a) => a.workId === workId).reduce((s, a) => s + a.hours, 0);
  const at = w ? placeOf(inputs.work, w.id) : null;

  const facts: Fact[] = [];
  // done: the time it took (a project: its tasks' time too), not what's left of an estimate that's gone
  if (done) {
    const ids = w ? subtreeIds(inputs.work, w.id) : new Set([workId]);
    const spent = v.actuals.filter((a) => ids.has(a.workId) || ids.has(a.workId.split("@")[0])).reduce((s, a) => s + a.hours, 0);
    facts.push({ label: "Completed", text: spent > 0 ? `${fmtLogged(spent)} spent${isParent ? " (with its tasks)" : ""}` : "no time logged" });
  } else if (b && b.mode === "fixed") facts.push({ label: "Progress", text: `${fmtLogged(logged)} of ${w ? lengthText(w, b.demand) : fmtH(b.demand)}${b.shortfall >= 0.25 ? ` · ${fmtH(b.shortfall)} short` : ""}` });
  if (!done && w && onGuess(inputs, log).has(w.id)) facts.push({ label: "≈", text: "Its dates hang on a task without a length, so they are a guess." });
  // the exam of its project (an event or a marker linked to it): its date and how far it is (project-link.ts)
  const exam = examOfTask(inputs, own, today);
  if (exam) facts.push({ label: "Exam", kind: "exam", text: examText(exam, today), date: exam.date });
  if (b?.deadline && !w?.setTime) facts.push({ label: "Window", text: `${formatShort(b.from)} – ${withTime(formatShort(b.deadline), b.deadlineTime)}${b.to < b.deadline ? ` (planned to finish ${formatShort(b.to)})` : ""}` });
  // due (or starting) after the plan ends: kept, but not planned until the plan reaches it
  const after = sched?.afterEnd?.find((a) => a.workId === workId);
  if (after && !done) facts.push({ label: "Not planned", kind: "off-plan", text: afterEndNote(after, inputs.horizon.end).replace(/^Not planned: /, "") });
  // past its deadline it gets no more time: say so, and what still works
  const due = overdueIds(inputs, log, today, nowMinute).has(workId) ? (b?.deadline ?? (w && deadlineOf({ ...inputs, now: { date: today } }, w))) : undefined;
  if (due)
    facts.push({
      label: "Overdue",
      kind: "overdue",
      text: `it was due ${withTime(formatShort(due), b?.deadlineTime ?? w?.deadlineTime)} and isn't done. ${b ? "Fix a block below to still do it" : "Plan it (Status: planned)"}${generated ? ", or remove this one" : ", or give it a new deadline"}.`,
    });
  // its repeating group is held up by an occurrence that was missed (the group's panel, or one of its occurrences')
  const waits = done ? undefined : waitingGroups(inputs, sched, today).find((g) => g.id === workId || (workId.includes("@") && subtreeIds(inputs.work, g.id).has(own)));
  if (waits) facts.push({ label: "Waiting", kind: "waiting", group: waits });
  if (inSum)
    facts.push({
      label: "Planned with",
      kind: "in-summed",
      text: `${inSum.name} (~${fmtH(inSum.allocated)}): planned by week this far out. It gets its own days once it's within the next weeks, or when you log, fix, finish or remove it.`,
    });
  if (summed && b) {
    const n = summed.ids.length;
    facts.push({
      label: "Summed",
      kind: "summed",
      text: `${n} ${n === 1 ? "occurrence" : "occurrences"}, ~${fmtH(b.allocated)} ${b.from === b.deadline ? `on ${formatShort(b.from)}` : `in ${formatShort(b.from)} – ${formatShort(b.deadline)}`}: planned by week this far out, so its days are rough. Each gets its own days once it's within the next weeks.`,
    });
  }
  if (done) facts.push({ label: "Status", text: "done" });
  else if (w?.status && w.status !== "next") facts.push({ label: "Status", text: w.status });

  return {
    /** the plan's own task; none for a generated one */
    w,
    generated,
    /** several far occurrences planned as one */
    summed: !!summed,
    /** where a summed one comes from: its repeating task, else its project */
    home: summed && (inputs.work.some((x) => x.id === summed.series) ? summed.series : summed.parent),
    done,
    name: w?.name ?? b?.name ?? genName ?? workId,
    color: w?.color ?? b?.color ?? "#888888",
    /** the project of a task inside one */
    project: project && project.id !== own ? project.name : null,
    hasParts,
    isParent,
    /** it repeats, or a group it is in does */
    repeating: !!w && (!!w.repeat || inRepeatingGroup(inputs.work, w.id)),
    /** its place in the tree: "Thesis › Chapter 2 · 1 of 3" */
    place: w && at ? `${groupsOf(inputs.work, w.id).reverse().map((a) => a.name).join(" › ") || "Top level"}${at.count > 1 ? ` · ${at.index + 1} of ${at.count}` : ""}` : null,
    blocks: blocksFrom(sched, inputs.work, workId, today),
    fixed: fixedBlocks(inputs.locks, workId),
    /** hours it still needs, when it has a number of them */
    left: b && b.mode === "fixed" ? b.demand - logged : null,
    /** its length, when it is a number of hours of its own */
    hours: w && w.demand.kind === "fixed" && !isParent ? w.demand.hours : null,
    facts,
    /** a reminder's: ticked for today, and what a tick does */
    tick: w?.reminder
      ? {
          on: doneToday(w, today, v),
          does: countsFromDone(w) ? `Ticked for today; the next one is ${w.repeat!.every === 1 ? "tomorrow" : `${w.repeat!.every} days from today`}` : w.repeat ? "Ticked for today; it comes back on its next day" : "Marks the reminder done",
        }
      : null,
    ticks: v.ticks,
  };
}
export type TaskDetails = ReturnType<typeof taskDetails>;

/** Whether it can go one place up or down in the tree (past its last sibling: into the group below). */
export const canStep = (work: Work[], id: string, dir: -1 | 1) => !!moveTarget(work, [id], dir);
export const stepTask = (d: PlanInput, id: string, dir: -1 | 1) => void (d.work = moveWork(d.work, id, dir));

/** Delete the task (asked first), or drop an occurrence: this date only, it won't happen. */
export async function removeFromPlan({ inputs, update, onGone }: { inputs: PlanInput; update: (m: Mutator) => void; onGone: () => void }, workId: string, name: string) {
  if (workId.includes("@") || !inputs.work.some((x) => x.id === workId)) update((d) => dropOccurrence(d, workId));
  else {
    if (!(await confirmDelete(name, isGroup(inputs, workId)))) return;
    update((d) => removeTasks(d, [workId]));
  }
  onGone();
}

// ───────────────────────── where it ended up ─────────────────────────

/** Its next blocks; far ones (planned by week) by month. */
export const endedUp = (blocks: PlannedBlock[]): PlaceItem[] => placeItems(blocks);
/** One of them: "Mon Dec 14 10:00–11:30", or "~3h in Mar 2027"; the day it goes to. */
export function endedUpAt(it: PlaceItem, today: ISODate) {
  if ("month" in it) return { text: monthLabel(it), date: it.date, rough: true, outside: false, pinned: false };
  const { date, start, end, hours, outside, pinned } = it.block;
  return { text: start === null || end === null ? `${dayLabel(date, today)} · ${fmtH(hours ?? 0)}` : `${dayLabel(date, today)} ${toClock(start)}–${toClock(end)}`, date, rough: false, outside, pinned };
}

// ───────────────────────── one block of it at a day and time ─────────────────────────

/** What the panel offers to fix: the block picked, else its next one at up to an hour of what's left. */
export function blockToFix(t: Pick<TaskDetails, "blocks" | "left">, picked: { date: ISODate; start: number; end: number } | undefined, today: ISODate) {
  const at = picked ?? t.blocks[0];
  return {
    date: at?.date ?? today,
    start: at && at.start !== null ? toClock(at.start) : "17:00",
    hours: picked ? (picked.end - picked.start) / 60 : t.left !== null && t.left > 0 ? Math.min(1, Math.max(0.25, Math.ceil(t.left * 4) / 4)) : 1,
  };
}
export const fixAt = (d: PlanInput, sched: Schedule | null, at: { workId: string; date: ISODate; start: string; hours: number }, today: ISODate) => fixBlock(d, sched, at, today);
export const fixedText = (l: Lock, today: ISODate) => `${dayLabel(l.date, today)} ${l.start ? `${l.start} · ${fmtH(l.hours)}` : `· ${fmtH(l.hours)} held`}`;
