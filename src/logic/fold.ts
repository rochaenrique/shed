import type { Work } from "@/core/schema";
import { ancestors, hasChildren } from "@/core/work";
import { keepSelected, selectedTask, selectedTasks } from "./selection";
import { collapsedIds, saveCollapsed } from "./tree";

/** Folding groups in the tree of tasks: the selected ones, or all of them. Which are folded is kept per plan (tree.ts). */

/** Without the groups inside another of them: folding that one hides them, and they stay as they were for when it opens. */
const outermost = (work: Work[], ids: string[]) => ids.filter((id) => !ancestors(work, id).some((a) => ids.includes(a.id)));

/** The groups a fold of these tasks is on: those of them with parts, else the ones they are in. */
export function groupsOf(work: Work[], ids: string[]): string[] {
  const own = ids.filter((id) => hasChildren(work, id));
  return own.length ? own : [...new Set(ids.flatMap((id) => work.find((w) => w.id === id)?.parent ?? []))];
}

/** Folded: what went out of sight is no longer selected, so nothing is done to a task you can't see. The group itself is, when nothing else is left. */
function leaveHidden(work: Work[], groups: string[]) {
  const hiddenBy = (id: string) => ancestors(work, id).findLast((a) => groups.includes(a.id))?.id;
  const ids = selectedTasks();
  const seen = ids.filter((id) => !hiddenBy(id));
  if (seen.length === ids.length) return;
  const current = selectedTask();
  keepSelected(seen.length ? seen : [(current && hiddenBy(current)) || hiddenBy(ids[0])!]);
}

/** Folds (or unfolds) the groups among these tasks: the folded ones after it. */
export function foldThese(work: Work[], collapsed: Set<string>, ids: string[], fold: boolean): Set<string> {
  const groups = groupsOf(work, ids);
  return fold ? new Set([...collapsed, ...outermost(work, groups)]) : new Set([...collapsed].filter((id) => !groups.includes(id)));
}
/** Keeps the selection to what shows once these are folded. */
export const selectShown = (work: Work[], ids: string[]) => leaveHidden(work, groupsOf(work, ids));

/** The command: folds the groups of these tasks, or unfolds them when all are folded. False when there is none. */
export function toggleFold(planId: string, work: Work[], ids: string[]): boolean {
  const groups = outermost(work, groupsOf(work, ids));
  if (!groups.length) return false;
  const now = new Set(collapsedIds(planId));
  const fold = groups.some((id) => !now.has(id));
  saveCollapsed(planId, foldThese(work, now, ids, fold));
  if (fold) selectShown(work, ids);
  return true;
}

/** Every group folded, down to the projects; or all of them open when they were. */
export function toggleFoldAll(planId: string, work: Work[]) {
  const groups = work.filter((w) => hasChildren(work, w.id)).map((w) => w.id);
  const now = new Set(collapsedIds(planId));
  const fold = groups.some((id) => !now.has(id));
  saveCollapsed(planId, fold ? groups : []);
  if (fold) leaveHidden(work, groups);
}
