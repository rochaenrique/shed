import { branchInfo, freeName, MAIN, type VersionTree } from "./history";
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
 * - Either way the plan stays on a branch: the one checked out moves to the
 *   version kept.
 */
export interface HandoffResult {
  file: PlanFile;
  /** what happened, for the user */
  message: string;
  /** both sides changed the plan */
  conflict: boolean;
}

export const OTHER_BRANCH = "other device";

const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/** `otherName`: the branch the losing side is kept on when both changed (default "other device"). */
export function mergePlanFiles(local: PlanFile, remote: PlanFile, otherName = OTHER_BRANCH): HandoffResult {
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
  const info = Object.fromEntries(Object.keys(a.branches).map((n) => [n, branchInfo(a, n)]));
  for (const [name, id] of Object.entries(b.branches))
    if (!(name in branches)) {
      branches[name] = id;
      info[name] = branchInfo(b, name);
    }
  const lastChild = { ...b.lastChild, ...a.lastChild };
  let tree: VersionTree = { ...a, nodes, branches, lastChild };
  let message: string;
  let conflict = false;

  if (!remoteNew) message = localNew ? `This device's plan is newer; kept it (${logMsg}).` : `Plans were the same (${logMsg}).`;
  else if (!localNew) {
    // the other device only went further: the branch it was on (or ours) moves forward
    const name = b.currentBranch ?? a.currentBranch ?? MAIN;
    if (!info[name]) info[name] = branchInfo(b, name);
    branches[name] = b.head;
    tree = { ...tree, head: b.head, currentBranch: name };
    message = `Took the other device's newer plan (${logMsg}).`;
  } else {
    conflict = true;
    const remoteWins = b.nodes[b.head].createdAt > a.nodes[a.head].createdAt;
    const [win, lose] = remoteWins ? [b, a] : [a, b];
    // never over an earlier "other device": that line would be lost
    const other = freeName({ ...tree, branches }, otherName);
    const loseName = lose.currentBranch ?? MAIN;
    branches[other] = lose.head;
    info[other] = { id: uid(), createdAt: Date.now(), from: branchInfo(lose, loseName).id };
    let current = a.currentBranch;
    if (remoteWins) {
      current = b.currentBranch ?? a.currentBranch ?? MAIN;
      if (!info[current]) info[current] = branchInfo(b, current);
      branches[current] = b.head;
    }
    tree = { ...tree, head: win.head, currentBranch: current };
    message = `Both devices changed the plan. Kept the newer one (${remoteWins ? "the other device's" : "this device's"}); the other is the branch "${other}" (${logMsg}).`;
  }
  return { file: { tree: { ...tree, branches, branchInfo: info }, log }, message, conflict };
}
