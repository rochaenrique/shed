import { archivedIds, editLive } from "../core/archive";
import { branchLog } from "../core/branches";
import type { ISODate } from "../core/dates";
import * as H from "../core/history";
import { editResolved } from "../core/horizon";
import type { LogEntry } from "../core/log";
import type { PlanInput } from "../core/schema";

/**
 * One way to edit a stored plan, for the session and for the assistant's tools (assistant.ts), which have no session:
 * the edit is made on the plan as read, and put back as stored (a rolling end doesn't change), and on what's shown of
 * it: archived work goes back in as it was. Not committed yet.
 */
export function editedPlan(tree: H.VersionTree, log: LogEntry[], today: ISODate, edit: (d: PlanInput) => PlanInput | void): PlanInput {
  const stored = H.headNode(tree).inputs;
  return editResolved(stored, today, editLive(archivedIds(stored, branchLog(tree, log), today), edit));
}
