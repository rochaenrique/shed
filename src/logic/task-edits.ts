import type { PlanInput } from "@/core/schema";
import { hasChildren, placeWorkSet, removeWork } from "@/core/work";

/** Edits of tasks, the same from every view. */

/** Tasks deleted, with what was fixed in them. */
export function removeTasks(d: PlanInput, ids: readonly string[]) {
  for (const x of ids) {
    const { work, removed } = removeWork(d.work, x);
    d.work = work;
    d.locks = d.locks.filter((l) => !removed.has(l.workId));
  }
}
/** Tasks put inside another (null: at the top), before one of its parts or at the end. */
export const placeTasks = (d: PlanInput, ids: string[], parent: Parameters<typeof placeWorkSet>[2], before: Parameters<typeof placeWorkSet>[3]) => void (d.work = placeWorkSet(d.work, ids, parent, before));
/** A task with parts of its own. */
export const isGroup = (inputs: Pick<PlanInput, "work">, id: string) => hasChildren(inputs.work, id);
