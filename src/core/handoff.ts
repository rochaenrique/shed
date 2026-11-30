import type { VersionTree } from "./history";
import { mergeLogs } from "./log";
import type { PlanFile } from "./plan-file";

/**
 * Phone ↔ laptop by file (TODO R4.5, decided): exporting on one device and
 * importing on the other merges instead of replacing.
 *
 * - The log merges by union of entry ids, so check-ins from both sides survive
 *   and importing the same file twice changes nothing.
 * - Versions are immutable nodes with ids, so the two history trees merge by
 *   union too. If only one side has a current version the other lacks, that
 *   one becomes current. If both changed, the newer wins and the other stays
 *   reachable as the branch "other device", with a warning.
 */
export interface HandoffResult {
  file: PlanFile;
  /** what happened, for the user */
  message: string;
  /** both sides changed the plan */
  conflict: boolean;
}

export const OTHER_BRANCH = "other device";

export function mergePlanFiles(local: PlanFile, remote: PlanFile): HandoffResult {
  if (local.tree.planId !== remote.tree.planId) throw new Error("This file is a different plan; it can only replace the current one.");
  const a = local.tree;
  const b = remote.tree;
  const nodes = { ...b.nodes, ...a.nodes };
  const localNew = !b.nodes[a.head];
  const remoteNew = !a.nodes[b.head];
  const logBefore = local.log.length;
  const log = mergeLogs(local.log, remote.log);
  const added = log.length - logBefore;
  const logMsg = added ? `${added} log entr${added === 1 ? "y" : "ies"} added` : "no new log entries";

  const branches: Record<string, string> = { ...a.branches };
  for (const [name, id] of Object.entries(b.branches)) if (!(name in branches)) branches[name] = id;
  const lastChild = { ...b.lastChild, ...a.lastChild };
  let tree: VersionTree = { ...a, nodes, branches, lastChild };
  let message: string;
  let conflict = false;

  if (!remoteNew) message = localNew ? `This device's plan is newer; kept it (${logMsg}).` : `Plans were the same (${logMsg}).`;
  else if (!localNew) {
    tree = { ...tree, head: b.head, currentBranch: b.currentBranch && branches[b.currentBranch] === b.head ? b.currentBranch : null };
    if (tree.currentBranch) branches[tree.currentBranch] = b.head;
    message = `Took the other device's newer plan (${logMsg}).`;
  } else {
    conflict = true;
    const remoteWins = b.nodes[b.head].createdAt > a.nodes[a.head].createdAt;
    const [win, lose] = remoteWins ? [b, a] : [a, b];
    branches[OTHER_BRANCH] = lose.head;
    tree = { ...tree, branches, head: win.head, currentBranch: remoteWins ? null : a.currentBranch };
    message = `Both devices changed the plan. Kept the newer one (${remoteWins ? "the other device's" : "this device's"}); the other is the branch "${OTHER_BRANCH}" (${logMsg}).`;
  }
  return { file: { tree: { ...tree, branches }, log }, message, conflict };
}
