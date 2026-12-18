import { freeName, MAIN, type BranchInfo, type VersionNode, type VersionTree } from "./history";
import { LogEntrySchema, mergeLogs, type LogEntry } from "./log";
import type { PlanFile } from "./plan-file";
import { PlanInputSchema } from "./schema";
import { wireId } from "@/sync/ids";

/**
 * Sync between devices (TODO: hosting, accounts and sync). A plan is pieces
 * with ids: versions, log entries, and one "refs" piece per device (where
 * its branches point). Versions and log entries never change once made,
 * except a version rewritten by coalescing (`history.commit`), whose newer
 * `createdAt` wins; refs are replaced by each device's newer copy.
 *
 * The server only stores pieces (encrypted, see `lib/sync-crypto.ts`); this
 * file turns a plan into pieces and applies pieces that came in.
 */

/** Where one device's branches point. */
export interface DeviceRefs {
  device: string;
  /** shown in branch names ("main · Laptop") */
  deviceName: string;
  head: string;
  currentBranch: string | null;
  branches: Record<string, string>;
  branchInfo: Record<string, BranchInfo>;
  at: number;
}

export type Piece = { id: string; rev: number } & ({ kind: "node"; node: VersionNode } | { kind: "log"; entry: LogEntry } | { kind: "refs"; refs: DeviceRefs });

/** Piece ids are what the server takes, whatever the ids inside the plan are (`sync/ids.ts`). */
export const refsId = (device: string) => wireId("refs", device);
export const nodePieceId = (nodeId: string) => wireId("node", nodeId);
export const logPieceId = (entryId: string) => wireId("log", entryId);

/** A plan with nothing in it yet, for a device that pulls an existing plan for the first time. */
export const blankPlan = (planId: string): PlanFile => ({ tree: { planId, nodes: {}, head: "", branches: {}, branchInfo: {}, currentBranch: null, lastChild: {} }, log: [] });

/** A branch made by sync to hold what another device changed ("main · Phone"): its id is "<branch id>@<device>". */
export const isWaiting = (i: BranchInfo | undefined) => !!i?.id.includes("@");

/** What comes in either moves your plan along ("apply") or waits on a branch ("review"). */
export type SyncMode = "apply" | "review";

/** The plan as pieces, with this device's refs. */
export function toPieces(file: PlanFile, device: string, deviceName: string, now = Date.now()): Piece[] {
  const t = file.tree;
  const refs: DeviceRefs = {
    device,
    deviceName,
    head: t.head,
    currentBranch: t.currentBranch,
    branches: t.branches,
    branchInfo: Object.fromEntries(Object.keys(t.branches).map((n) => [n, t.branchInfo?.[n] ?? { id: n, createdAt: t.nodes[t.branches[n]]?.createdAt ?? 0 }])),
    at: now,
  };
  return [
    ...Object.values(t.nodes).map((node): Piece => ({ id: nodePieceId(node.id), rev: node.createdAt, kind: "node", node })),
    ...file.log.map((entry): Piece => ({ id: logPieceId(entry.id), rev: entry.at, kind: "log", entry })),
    { id: refsId(device), rev: now, kind: "refs", refs },
  ];
}

/** The pieces not yet sent (or changed since): `sent` is piece id → rev, kept by the device. */
export function unsent(pieces: Piece[], sent: Record<string, number>): Piece[] {
  return pieces.filter((p) => p.kind !== "refs" && (sent[p.id] ?? -1) < p.rev);
}

/** True when `a` is `b` or one of its ancestors. */
export function isAncestor(nodes: Record<string, VersionNode>, a: string, b: string): boolean {
  for (let id: string | null = b, i = 0; id && i < 1e6; i++) {
    if (id === a) return true;
    id = nodes[id]?.parentId ?? null;
  }
  return false;
}

export interface Incoming {
  /** versions added (or rewritten), log entries added */
  nodes: number;
  entries: number;
  /** what happened to branches, for the user */
  changes: string[];
  /** branches waiting to be looked at ("main · Phone"), with what they wait on */
  review: { name: string; of: string; ahead: boolean }[];
}

/** Checks a piece from the server (it decrypted, so it's ours; still checked like an import). */
function validNode(n: VersionNode): VersionNode | null {
  if (!n || typeof n.id !== "string" || typeof n.createdAt !== "number") return null;
  const r = PlanInputSchema.safeParse(n.inputs);
  return r.success ? { ...n, inputs: r.data } : null;
}

/**
 * Applies pieces that came in (other devices' versions, log entries and refs).
 * - Log entries: union (what happened is never a conflict).
 * - Versions: added; a rewritten one (coalesced) replaces ours when newer.
 * - Branches, from each other device's newest refs:
 *   - one we don't have is added (under a free name if the name is taken by another branch);
 *   - one only ahead there moves forward here, except, in review mode, the branch
 *     you're on: that waits on "<branch> · <device>";
 *   - one changed on both sides stays yours, and theirs waits on "<branch> · <device>";
 *   - a waiting branch that you've caught up with (or passed) goes away.
 * Branches deleted elsewhere aren't deleted here.
 */
export function applyPieces(file: PlanFile, pieces: Piece[], device: string, mode: SyncMode): { file: PlanFile; incoming: Incoming } {
  const t = file.tree;
  const nodes = { ...t.nodes };
  let nodeCount = 0;
  const newEntries: LogEntry[] = [];
  const refs = new Map<string, DeviceRefs>();
  for (const p of pieces) {
    if (p.kind === "node") {
      const have = nodes[p.node.id];
      if (have && have.createdAt >= p.node.createdAt) continue;
      const n = validNode(p.node);
      if (n) {
        nodes[n.id] = n;
        nodeCount++;
      }
    } else if (p.kind === "log") {
      const r = LogEntrySchema.safeParse(p.entry);
      if (r.success) newEntries.push(r.data);
    } else if (p.refs.device !== device && (refs.get(p.refs.device)?.at ?? -1) < p.refs.at) refs.set(p.refs.device, p.refs);
  }
  const log = mergeLogs(file.log, newEntries);

  const branches = { ...t.branches };
  const info: Record<string, BranchInfo> = Object.fromEntries(Object.keys(branches).map((n) => [n, t.branchInfo?.[n] ?? { id: n, createdAt: t.nodes[branches[n]]?.createdAt ?? 0 }]));
  let head = t.head;
  const changes: string[] = [];
  const has = (id: string) => !!nodes[id];
  const waitName = (name: string, r: DeviceRefs) => `${name} · ${r.deviceName}`;
  const setWaiting = (name: string, r: DeviceRefs, tip: string, from: string) => {
    const w = waitName(name, r);
    if (branches[w] === tip) return;
    if (!branches[w]) changes.push(`${r.deviceName} changed ${name}: waiting on "${w}"`);
    branches[w] = tip;
    info[w] = info[w] ?? { id: `${from}@${r.device}`, createdAt: Date.now(), from };
  };

  for (const r of refs.values()) {
    for (const [name, tip] of Object.entries(r.branches)) {
      if (!has(tip)) continue; // its versions haven't all arrived yet
      const theirInfo = r.branchInfo[name] ?? { id: name, createdAt: 0 };
      if (isWaiting(theirInfo)) continue; // what waits on that device is for that device
      // the same branch here, by id (names can differ after a rename)
      const mine = Object.keys(branches).find((n) => info[n].id === theirInfo.id);
      if (!mine) {
        const n = branches[name] ? freeName({ ...t, branches }, `${name} · ${r.deviceName}`) : name;
        branches[n] = tip;
        info[n] = theirInfo;
        changes.push(`New branch from ${r.deviceName}: ${n}`);
        continue;
      }
      const local = branches[mine];
      if (local === tip || isAncestor(nodes, tip, local)) continue; // same, or we're ahead
      const onIt = t.currentBranch === mine;
      if (isAncestor(nodes, local, tip) && !(onIt && mode === "review")) {
        branches[mine] = tip;
        if (onIt && head === local) head = tip;
        changes.push(`${mine} moved forward (${r.deviceName})`);
      } else setWaiting(mine, r, tip, theirInfo.id);
    }
  }

  // waiting branches we've caught up with
  const review: Incoming["review"] = [];
  for (const [name, tip] of Object.entries(branches)) {
    const m = / · [^·]+$/.exec(name);
    const of = m ? name.slice(0, m.index) : null;
    if (!of || !branches[of] || !isWaiting(info[name])) continue;
    if (isAncestor(nodes, tip, branches[of])) {
      delete branches[name];
      delete info[name];
      continue;
    }
    review.push({ name, of, ahead: isAncestor(nodes, branches[of], tip) });
  }
  // a device that had nothing: on what the newest other device is on
  let currentBranch = t.currentBranch;
  if (!nodes[head]) {
    const newest = [...refs.values()].sort((a, b) => b.at - a.at).find((r) => has(r.head));
    const name = newest?.currentBranch && Object.keys(branches).find((n) => info[n].id === newest.branchInfo[newest.currentBranch!]?.id);
    if (newest) {
      currentBranch = name ?? null;
      head = name ? branches[name] : newest.head;
    }
  }

  const tree: VersionTree = { ...t, nodes, head, currentBranch, branches, branchInfo: info };
  return { file: { ...file, tree, log }, incoming: { nodes: nodeCount, entries: log.length - file.log.length, changes, review } };
}

/**
 * "Use it": the branch you're on takes what waits on `waiting` when it's only
 * ahead of yours (otherwise compare and take parts, in the Branches panel).
 */
export function adoptWaiting(t: VersionTree, waiting: string): VersionTree | null {
  const m = / · [^·]+$/.exec(waiting);
  const of = m ? waiting.slice(0, m.index) : MAIN;
  const tip = t.branches[waiting];
  const mine = t.branches[of];
  if (!tip || !mine || !isAncestor(t.nodes, mine, tip)) return null;
  const branches = { ...t.branches, [of]: tip };
  delete branches[waiting];
  const branchInfo = { ...t.branchInfo };
  delete branchInfo[waiting];
  const onIt = t.currentBranch === of;
  return { ...t, branches, branchInfo, head: onIt ? tip : t.head };
}
