import type { PlanFile } from "@/core/plan-file";
import { applyPieces, blankPlan, type Incoming, type Piece, type SyncMode } from "@/core/sync";

/** What sync does to the open plan (core/sync.ts). The account, the key and the network are the app's (use-sync.ts). */

/** A plan with nothing in it yet, to fill with what the account keeps. */
export const planToFill = (planId: string): PlanFile => blankPlan(planId);

/**
 * The plan as it is by now with what came in (edits made during the sync stay), or null when that changes nothing, or
 * when another plan was opened meanwhile. `incoming` is what the sync itself brought.
 */
export function withCame(cur: PlanFile, planId: string, came: Piece[], incoming: Incoming, device: string, mode: SyncMode): PlanFile | null {
  if (cur.tree.planId !== planId) return null;
  const next = applyPieces(cur, came, device, mode).file;
  const same =
    next.tree.head === cur.tree.head &&
    next.tree.currentBranch === cur.tree.currentBranch &&
    next.log.length === cur.log.length &&
    Object.keys(next.tree.nodes).length === Object.keys(cur.tree.nodes).length &&
    JSON.stringify(next.tree.branches) === JSON.stringify(cur.tree.branches) &&
    !incoming.nodes;
  return same ? null : next;
}
