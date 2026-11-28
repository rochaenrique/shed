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

export interface VersionTree {
  planId: string;
  nodes: Record<string, VersionNode>;
  head: string;
  branches: Record<string, string>;
  currentBranch: string | null;
  /** most recently visited child per node, for redo */
  lastChild: Record<string, string>;
}

export const COALESCE_MS = 1200;

const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

function node(parentId: string | null, inputs: PlanInput, now: number, extra: Partial<VersionNode> = {}): VersionNode {
  return { id: uid(), parentId, inputs, schemaVersion: SCHEMA_VERSION, solverVersion: SOLVER_VERSION, createdAt: now, ...extra };
}

export function createTree(inputs: PlanInput, now = Date.now()): VersionTree {
  const root = node(null, inputs, now, { label: "Start" });
  return { planId: uid(), nodes: { [root.id]: root }, head: root.id, branches: { main: root.id }, currentBranch: "main", lastChild: {} };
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
    return { ...t, nodes: { ...t.nodes, [head.id]: replaced } };
  }
  const n = node(head.id, inputs, now, { coalesceKey: opts.coalesceKey, label: opts.label });
  const branches = { ...t.branches };
  if (t.currentBranch && branches[t.currentBranch] === head.id) branches[t.currentBranch] = n.id;
  return {
    ...t,
    nodes: { ...t.nodes, [n.id]: n },
    head: n.id,
    branches,
    currentBranch: t.currentBranch && branches[t.currentBranch] === n.id ? t.currentBranch : null,
    lastChild: { ...t.lastChild, [head.id]: n.id },
  };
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

export function createBranch(t: VersionTree, name: string, at = t.head): VersionTree {
  if (t.branches[name]) throw new Error(`branch "${name}" exists`);
  return { ...t, branches: { ...t.branches, [name]: at }, currentBranch: at === t.head ? name : t.currentBranch };
}

export function deleteBranch(t: VersionTree, name: string): VersionTree {
  const branches = { ...t.branches };
  delete branches[name];
  return { ...t, branches, currentBranch: t.currentBranch === name ? null : t.currentBranch };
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
