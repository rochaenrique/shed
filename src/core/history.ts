import { SCHEMA_VERSION, type PlanInput } from "./schema";
import { SOLVER_VERSION } from "./schedule";

/**
 * Version tree (DESIGN §5). Git-like: immutable snapshot nodes, named branches
 * as pointers, HEAD. Undo moves HEAD to the parent; editing from there creates
 * a sibling — futures are never deleted. All functions are pure.
 */
export interface VersionNode {
  id: string;
  parentId: string | null;
  inputs: PlanInput;
  schemaVersion: number;
  solverVersion: string;
  createdAt: number;
  label?: string;
  /** edits sharing a key within COALESCE_MS replace the head instead of adding a node */
  coalesceKey?: string;
}

/**
 * What a branch is apart from where it points. The id stays when the branch
 * is renamed, so things recorded per branch (accepted plans) follow it.
 */
export interface BranchInfo {
  id: string;
  createdAt: number;
  /** the branch it was made from (its id): it starts with that one's accepted plan */
  from?: string;
}

export interface VersionTree {
  planId: string;
  nodes: Record<string, VersionNode>;
  head: string;
  branches: Record<string, string>;
  /** per branch name; missing for branches made before ids existed (see `branchInfo`) */
  branchInfo?: Record<string, BranchInfo>;
  currentBranch: string | null;
  /** most recently visited child per node, for redo */
  lastChild: Record<string, string>;
}

export const COALESCE_MS = 1200;
export const MAIN = "main";
/** the branch an edit made with no branch checked out starts (see `commit`) */
export const UNTITLED = "untitled";

const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

function node(parentId: string | null, inputs: PlanInput, now: number, extra: Partial<VersionNode> = {}): VersionNode {
  return { id: uid(), parentId, inputs, schemaVersion: SCHEMA_VERSION, solverVersion: SOLVER_VERSION, createdAt: now, ...extra };
}

export function createTree(inputs: PlanInput, now = Date.now()): VersionTree {
  const root = node(null, inputs, now, { label: "Start" });
  return { planId: uid(), nodes: { [root.id]: root }, head: root.id, branches: { main: root.id }, branchInfo: { main: { id: MAIN, createdAt: now } }, currentBranch: "main", lastChild: {} };
}

export function headNode(t: VersionTree): VersionNode {
  return t.nodes[t.head];
}

export function children(t: VersionTree, id: string): VersionNode[] {
  return Object.values(t.nodes)
    .filter((n) => n.parentId === id)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function commit(t: VersionTree, inputs: PlanInput, opts: { coalesceKey?: string; label?: string; now?: number } = {}): VersionTree {
  const now = opts.now ?? Date.now();
  const head = t.nodes[t.head];
  const isLeaf = children(t, head.id).length === 0;
  // never rewrite a node another branch points at
  const pinnedByOther = Object.entries(t.branches).some(([name, id]) => id === head.id && name !== t.currentBranch);
  if (opts.coalesceKey && head.coalesceKey === opts.coalesceKey && isLeaf && !pinnedByOther && now - head.createdAt < COALESCE_MS && head.parentId !== null) {
    const replaced = { ...head, inputs, createdAt: now };
    return onABranch({ ...t, nodes: { ...t.nodes, [head.id]: replaced } }, now);
  }
  const n = node(head.id, inputs, now, { coalesceKey: opts.coalesceKey, label: opts.label });
  const branches = { ...t.branches };
  if (t.currentBranch && branches[t.currentBranch] === head.id) branches[t.currentBranch] = n.id;
  return onABranch(
    {
      ...t,
      nodes: { ...t.nodes, [n.id]: n },
      head: n.id,
      branches,
      currentBranch: t.currentBranch && branches[t.currentBranch] === n.id ? t.currentBranch : null,
      lastChild: { ...t.lastChild, [head.id]: n.id },
    },
    now,
  );
}

/**
 * Edits always land on a branch, so no line of work is reachable only by
 * redo: an edit with none checked out starts one ("untitled"), made from main.
 */
function onABranch(t: VersionTree, now: number): VersionTree {
  if (t.currentBranch) return t;
  const name = freeName(t, UNTITLED);
  return { ...t, branches: { ...t.branches, [name]: t.head }, branchInfo: { ...infos(t), [name]: { id: uid(), createdAt: now, from: t.branches[MAIN] ? branchInfo(t, MAIN).id : undefined } }, currentBranch: name };
}

export function canUndo(t: VersionTree) {
  return t.nodes[t.head].parentId !== null;
}

export function canRedo(t: VersionTree) {
  return children(t, t.head).length > 0;
}

/**
 * Move HEAD. A checked-out branch acts as the user's cursor: it follows HEAD on
 * undo/redo, so "main" is always "what I'm working on". Undone versions stay in
 * the tree (reachable by redo / the history view); named branches elsewhere never move.
 */
function moveHead(t: VersionTree, to: string): VersionTree {
  if (t.currentBranch && t.branches[t.currentBranch] === t.head) return { ...t, head: to, branches: { ...t.branches, [t.currentBranch]: to } };
  return { ...t, head: to, currentBranch: branchAt(t, to) };
}

export function undo(t: VersionTree): VersionTree {
  const parent = t.nodes[t.head].parentId;
  if (!parent) return t;
  return { ...moveHead(t, parent), lastChild: { ...t.lastChild, [parent]: t.head } };
}

export function redo(t: VersionTree): VersionTree {
  const kids = children(t, t.head);
  if (kids.length === 0) return t;
  const next = t.lastChild[t.head] && t.nodes[t.lastChild[t.head]] ? t.lastChild[t.head] : kids[kids.length - 1].id;
  return moveHead(t, next);
}

export function checkout(t: VersionTree, idOrBranch: string): VersionTree {
  const id = t.branches[idOrBranch] ?? idOrBranch;
  if (!t.nodes[id]) return t;
  return { ...t, head: id, currentBranch: t.branches[idOrBranch] ? idOrBranch : branchAt(t, id) };
}

/**
 * A new branch at `at` (HEAD by default; then it's checked out). It starts
 * with the accepted plan of the branch it was made from: the one checked
 * out, or the one whose tip is `at`.
 */
export function createBranch(t: VersionTree, name: string, at = t.head, now = Date.now(), opts: { from?: string; checkout?: boolean } = {}): VersionTree {
  if (t.branches[name]) throw new Error(`branch "${name}" exists`);
  const source = opts.from ?? (at === t.head && t.currentBranch ? t.currentBranch : branchAt(t, at));
  const info: BranchInfo = { id: uid(), createdAt: now, ...(source && t.branches[source] && { from: branchInfo(t, source).id }) };
  const go = (opts.checkout ?? true) && at === t.head;
  return { ...t, branches: { ...t.branches, [name]: at }, branchInfo: { ...infos(t), [name]: info }, currentBranch: go ? name : t.currentBranch };
}

/** Removes the name only: its versions stay in the tree. */
export function deleteBranch(t: VersionTree, name: string): VersionTree {
  const branches = { ...t.branches };
  delete branches[name];
  const info = infos(t);
  delete info[name];
  return { ...t, branches, branchInfo: info, currentBranch: t.currentBranch === name ? null : t.currentBranch };
}

/** Puts a deleted branch back (the undo of `deleteBranch`). */
export function restoreBranch(t: VersionTree, name: string, at: string, info: BranchInfo): VersionTree {
  if (t.branches[name] || !t.nodes[at]) return t;
  return { ...t, branches: { ...t.branches, [name]: at }, branchInfo: { ...infos(t), [name]: info }, currentBranch: t.currentBranch ?? (at === t.head ? name : null) };
}

/** A new name; the branch keeps its id, so what belongs to it stays with it. */
export function renameBranch(t: VersionTree, from: string, to: string): VersionTree {
  if (!t.branches[from] || from === to) return t;
  if (t.branches[to]) throw new Error(`branch "${to}" exists`);
  const branches: Record<string, string> = {};
  const info: Record<string, BranchInfo> = {};
  // keep the order (the panel lists them as they were made)
  for (const [n, id] of Object.entries(t.branches)) {
    const k = n === from ? to : n;
    branches[k] = id;
    info[k] = branchInfo(t, n);
  }
  return { ...t, branches, branchInfo: info, currentBranch: t.currentBranch === from ? to : t.currentBranch };
}

/** "Make this main": the two swap names (each keeps its versions and accepted plan). */
export function makeMain(t: VersionTree, name: string): VersionTree {
  if (name === MAIN || !t.branches[name]) return t;
  if (!t.branches[MAIN]) return renameBranch(t, name, MAIN);
  const swap = (n: string) => (n === name ? MAIN : n === MAIN ? name : n);
  const branches: Record<string, string> = {};
  const info: Record<string, BranchInfo> = {};
  for (const [n, id] of Object.entries(t.branches)) {
    branches[swap(n)] = id;
    info[swap(n)] = branchInfo(t, n);
  }
  return { ...t, branches, branchInfo: info, currentBranch: t.currentBranch ? swap(t.currentBranch) : null };
}

/** Points a branch at another version (e.g. "move main here"); there, it's checked out. */
export function moveBranch(t: VersionTree, name: string, to = t.head): VersionTree {
  if (!t.branches[name] || !t.nodes[to]) return t;
  return { ...t, branches: { ...t.branches, [name]: to }, branchInfo: infos(t), currentBranch: to === t.head ? name : t.currentBranch === name ? null : t.currentBranch };
}

/**
 * A branch's id and origin. Branches saved before ids existed get their
 * name as id (so "main" is "main") and count as made from main when their
 * tip was made: accepts were plan-wide then.
 */
export function branchInfo(t: VersionTree, name: string): BranchInfo {
  const known = t.branchInfo?.[name];
  if (known) return known;
  return { id: name, createdAt: t.nodes[t.branches[name]]?.createdAt ?? 0, ...(name !== MAIN && { from: MAIN }) };
}

function infos(t: VersionTree): Record<string, BranchInfo> {
  return Object.fromEntries(Object.keys(t.branches).map((n) => [n, branchInfo(t, n)]));
}

/** The id of the branch whose plan is shown: the checked-out one, or main's while on no branch. */
export function viewBranchId(t: VersionTree): string {
  return branchInfo(t, t.currentBranch ?? MAIN).id;
}

/** `base`, or `base 2`, `base 3`… whichever is free. */
export function freeName(t: VersionTree, base: string): string {
  if (!t.branches[base]) return base;
  for (let i = 2; ; i++) if (!t.branches[`${base} ${i}`]) return `${base} ${i}`;
}

function branchAt(t: VersionTree, id: string): string | null {
  if (t.currentBranch && t.branches[t.currentBranch] === id) return t.currentBranch;
  return Object.entries(t.branches).find(([, v]) => v === id)?.[0] ?? null;
}

/** Root → id path. */
export function ancestry(t: VersionTree, id: string): VersionNode[] {
  const out: VersionNode[] = [];
  let cur: VersionNode | undefined = t.nodes[id];
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? t.nodes[cur.parentId] : undefined;
  }
  return out;
}
