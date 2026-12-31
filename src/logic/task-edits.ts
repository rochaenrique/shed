import { setDay } from "@/core/date-ref";
import { unfixBlock } from "@/core/fixed";
import type { Lock, PlanInput, Work } from "@/core/schema";
import { removeSlot } from "@/core/slots";
import { addBelow, hasChildren, indentWorkSet, moveWorkSet, outdentWorkSet, placeWorkSet, removeWork } from "@/core/work";
import { PALETTE } from "./ids";

/** Edits of tasks, the same from every view. */

/** Tasks deleted, with what was fixed in them, a repeat's occurrences (`id@date`) included. */
export function removeTasks(d: PlanInput, ids: readonly string[]) {
  for (const x of ids) {
    const { work, removed } = removeWork(d.work, x);
    d.work = work;
    d.locks = d.locks.filter((l) => !removed.has(l.workId.split("@")[0]));
  }
}
/** Tasks put inside another (null: at the top), before one of its parts or at the end. */
export const placeTasks = (d: PlanInput, ids: string[], parent: Parameters<typeof placeWorkSet>[2], before: Parameters<typeof placeWorkSet>[3]) => void (d.work = placeWorkSet(d.work, ids, parent, before));
/** One step up or down: past the sibling there, into the project above or below past the ends (a loose task: past the next loose one). `unseen`: done tasks that don't show, which aren't a step. */
export const stepTasks = (d: PlanInput, ids: string[], dir: -1 | 1, unseen?: ReadonlySet<string>) => void (d.work = moveWorkSet(d.work, ids, dir, unseen));
/** Tasks nested under the one above them, or taken out of their group. */
export const nestTasks = (d: PlanInput, ids: string[]) => void (d.work = indentWorkSet(d.work, ids));
export const unnestTasks = (d: PlanInput, ids: string[]) => void (d.work = outdentWorkSet(d.work, ids));
/** A new, unnamed task `newId` right below another, in its group. */
export const addTaskBelow = (d: PlanInput, id: string, newId: string) => void (d.work = addBelow(d.work, id, newId, PALETTE));
/** A new, empty project (a top-level group). */
export function addProject(d: PlanInput, id: string) {
  const top = d.work.filter((w) => w.parent === undefined).length;
  d.work.push({ id, name: `Project ${top + 1}`, color: PALETTE[top % PALETTE.length], demand: { kind: "fixed", hours: 0 } });
}
/** No deadline (or start) of its own any more, nor anything it followed. */
export const clearDay = (b: Work, field: "deadline" | "start") => setDay(b, field, undefined);
/** One fixed block let go: the plan decides that day again. One a time range made goes with its range. */
export const unfix = (d: PlanInput, { workId, date, start, slot }: Lock, today: string) => (slot ? removeSlot(d, slot) : unfixBlock(d, workId, date, start, today));
/** One occurrence of a repeat or of an event's rules won't happen (its series goes on); what was fixed of it goes too. */
export function dropOccurrence(d: PlanInput, id: string) {
  d.dismissed = [...new Set([...(d.dismissed ?? []), id])];
  d.locks = d.locks.filter((l) => l.workId !== id);
}
/** A task with parts of its own. */
export const isGroup = (inputs: Pick<PlanInput, "work">, id: string) => hasChildren(inputs.work, id);
