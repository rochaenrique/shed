import type { LogEntry } from "@/core/log";
import { projectOf } from "@/core/projects";
import type { PlanInput, Work } from "@/core/schema";
import type { SearchMode } from "@/core/task-query";
import { matches, taskRows, type TaskRow } from "@/core/task-rows";
import { workRef } from "@/core/text-format";
import { ancestors, badDependency, hasChildren, orderTree } from "@/core/work";

/** What a task waits for: starting only once those are done. */

/** The ones it waits for, by name (with their groups when two share it) and colour. */
export const waitedFor = (work: Work[], w: Work) => (w.after ?? []).map((id) => ({ id, name: workRef(work, id), color: work.find((x) => x.id === id)?.color }));

/** What it could wait for (and what it does): tasks, and the groups and projects as a whole; no loops, not its own parent or parts. */
export function waitChoices(inputs: PlanInput, w: Work, log: LogEntry[], today: string): TaskRow[] {
  const all = inputs.work;
  const after = w.after ?? [];
  // spare-time work (share / leftover) is never "done", so it can't be waited for; nor can what would make a loop
  const elastic = (x: Work) => !hasChildren(all, x.id) && (x.demand.kind === "share" || x.demand.kind === "fill");
  const can = (r: TaskRow) => after.includes(r.w.id) || (!r.done && r.status !== "dropped" && r.w.id !== w.id && !elastic(r.w) && !badDependency(all, w.id, r.w.id));
  const tasks = taskRows(inputs, null, log, today);
  const listed = new Set(tasks.map((r) => r.w.id));
  // groups and projects aren't in the task list: added as rows of their own, so a task can wait for a whole project
  const groups: TaskRow[] = orderTree(all)
    .filter((x) => !listed.has(x.id) && hasChildren(all, x.id))
    .map((x) => {
      const p = projectOf(all, x.id);
      return { w: x, project: p && p.id !== x.id ? p : null, status: "next", done: false, deadline: x.deadline ?? null, overdue: false, left: null, today: 0, shortfall: 0, next: null, toPick: false, path: ancestors(all, x.id).map((a) => a.name).reverse() };
    });
  return [...groups, ...tasks].filter(can);
}
/** Those a search is on (task-query.ts). */
export const findWaitChoices = (rows: TaskRow[], query: string, mode: SearchMode, today: string, inputs: PlanInput) => rows.filter((r) => matches(r, query, mode, today, inputs));

export const waitFor = (b: Work, id: string) => void (b.after = [...(b.after ?? []), id]);
export function stopWaitingFor(b: Work, id: string) {
  b.after = (b.after ?? []).filter((x) => x !== id);
  if (b.after.length === 0) delete b.after;
}
