import { markIndex, marksOf, readOccurrence, sameTarget, scopesOf, targetExists, targetFor, targetsNamed, type MarkedBlock, type Marks, type MarkTarget, type ScopeKey } from "@/core/block-marks";
import { formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { deadlineOf } from "@/core/markers";
import { repeatText } from "@/core/repeat";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { inherited } from "@/core/work";
import { taskInfoLookup } from "./task-info";

/** What is marked ("Show every block of a task", marks.ts) as its bar, Find and the Calendar say it. */

/** What a marking is of, in words: enough to tell two tasks of one name apart (project, dates). */
export interface MarkLabel {
  name: string;
  color: string;
  /** its project and groups ("SO › Section 5") */
  project?: string;
  /** "Mon Dec 14", "every week", "due Dec 20", "everything it makes" */
  when?: string;
}

export const dayText = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;

export function markLabel(inputs: PlanInput, sched: Schedule | null, target: MarkTarget): MarkLabel {
  if (target.kind === "event") {
    const e = inputs.events.find((x) => x.id === target.id);
    return { name: e?.title ?? "Event", color: "#94a3b8", when: "everything it makes" };
  }
  const info = taskInfoLookup(inputs, sched)(target.id);
  const occ = readOccurrence(target.id);
  const w = inputs.work.find((x) => x.id === target.id);
  const label = { name: info.base, color: info.color, ...(info.project && { project: info.project }) };
  if (target.kind === "series") {
    const r = w?.repeat ?? inputs.work.find((x) => x.id === occ?.head)?.repeat;
    return { ...label, when: r ? `every repeat (${repeatText(r)})` : "every repeat" };
  }
  // a summed far task's name says its weeks already
  if (occ) return { ...label, ...(!target.id.includes("@~") && { when: dayText(occ.date) }) };
  const i = w && inherited(inputs.work, w.id);
  const due = w && (deadlineOf(inputs, w) ?? i?.deadline);
  const when = [i?.start && `from ${formatShort(i.start)}`, due && `due ${formatShort(due)}`].filter(Boolean).join(", ");
  return { ...label, ...(when && { when }) };
}

/** "7 blocks, 9h", with a far part said as what it is: "3 blocks, 4h · ~6h later, planned by week". */
export function marksText(m: Marks): string {
  const far = m.far.reduce((t, c) => t + c.hours, 0);
  const near = m.hours - far;
  const n = m.blocks.length;
  const blocks = n ? `${n} ${n === 1 ? "block" : "blocks"}, ${fmtH(near)}` : "";
  return [blocks, far > 0 && `~${fmtH(far)} ${n ? "more " : ""}planned by week`].filter(Boolean).join(" · ") || "no blocks in the plan";
}

/** What one day of the Calendar says of it: its blocks' hours, or on a week planned as an amount's first day, that amount. */
export function dayMark(m: Marks | null, date: ISODate): { text: string; title: string; far?: true } | null {
  if (!m) return null;
  const h = m.days.get(date);
  if (h !== undefined) {
    const n = m.blocks.filter((b) => b.date === date).length;
    return { text: fmtH(h), title: `${n} ${n === 1 ? "block" : "blocks"} of what's shown, ${fmtH(h)}` };
  }
  const c = m.far.find((x) => x.from === date);
  return c ? { text: `~${fmtH(c.hours)} by ${formatShort(c.to)}`, title: `~${fmtH(c.hours)} of what's shown, planned by week from ${formatShort(c.from)} to ${formatShort(c.to)}: its days aren't set yet`, far: true } : null;
}

/** Labels for a list to choose from: those that read the same say their first block too. */
export function choiceLabels(inputs: PlanInput, sched: Schedule, targets: MarkTarget[]): { target: MarkTarget; label: MarkLabel; about: string }[] {
  const list = targets.map((target) => {
    const marks = marksOf(inputs, sched, target);
    const label = markLabel(inputs, sched, target);
    return { target, label, first: marks.stops[0], about: [label.when, marksText(marks)].filter(Boolean).join(" · ") };
  });
  const text = (x: (typeof list)[number]) => `${x.label.name}|${x.label.project ?? ""}|${x.about}`;
  return list.map((x) => ({
    target: x.target,
    label: x.label,
    about: x.first && list.some((y) => y !== x && text(y) === text(x)) ? `${x.about} · first ${dayText(x.first.date)}` : x.about,
  }));
}

/** Find's box, when names aren't enough: each task when several share the name typed, and the wider sets that match. */
export function findChoices(inputs: PlanInput, sched: Schedule, match: (name: string) => boolean) {
  const { same, wide } = targetsNamed(inputs, sched, match);
  return choiceLabels(inputs, sched, [...same, ...wide]);
}

/** What was marked isn't in the plan any more: deleted, or another plan opened. */
export const markGone = (inputs: PlanInput, sched: Schedule | null, target: MarkTarget) => !targetExists(inputs, sched, target);

/** Following the selection: what another task selected shows. Null when that is another repeat of the same: still every repeat. */
export const followTo = (inputs: PlanInput, sched: Schedule | null, selected: string, target: MarkTarget): MarkTarget | null =>
  target.kind === "series" && sameTarget({ kind: "series", id: selected }, target) ? null : targetFor(inputs, sched, selected);

/** Which of the blocks the one picked is, from 0; -1 when it's none of them. */
export const markPlace = (marks: Marks, picked: MarkedBlock) => markIndex(marks.blocks, picked);

const SCOPE_LABEL: Record<ScopeKey, string> = { task: "This task", parts: "With its parts", series: "Every repeat", event: "All its event makes", project: "Whole project" };

/** What it can be widened to, or back: `from` is the task it was asked on. */
export const markScopes = (inputs: PlanInput, sched: Schedule | null, from: string) =>
  scopesOf(inputs, sched, from).map(({ key, target }) => ({ key, target, label: key === "task" && from.includes("@") ? "This one" : SCOPE_LABEL[key] }));
/** Is that what is marked now? */
export const isMarked = (scope: MarkTarget, target: MarkTarget) => sameTarget(scope, target);
