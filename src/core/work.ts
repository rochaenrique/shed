import type { Bucket, Work } from "./schema";

/**
 * The work tree (DESIGN §3.6). Work is stored as a flat list with `parent`
 * links; sibling order is array order. The engine never sees the tree: it
 * schedules the leaves returned by `flattenWork`, with inherited settings
 * resolved. A parent with own time (a demand other than 0 fixed hours) also
 * becomes a leaf, under the parent's own id.
 */

export const childrenOf = (work: Work[], id: string | undefined) => work.filter((w) => w.parent === id);

export const hasChildren = (work: Work[], id: string) => work.some((w) => w.parent === id);

/** A parent's own time counts when it is anything but 0 fixed hours. */
export const hasOwnTime = (w: Work) => !(w.demand.kind === "fixed" && w.demand.hours === 0);

/** Ids of `id` and everything inside it. */
export function subtreeIds(work: Work[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const w of work)
      if (w.parent !== undefined && out.has(w.parent) && !out.has(w.id)) {
        out.add(w.id);
        grew = true;
      }
  }
  return out;
}

/** Ancestors from the parent up to the top. */
export function ancestors(work: Work[], id: string): Work[] {
  const byId = new Map(work.map((w) => [w.id, w]));
  const out: Work[] = [];
  for (let at = byId.get(id)?.parent; at !== undefined && out.length <= work.length; at = byId.get(at)?.parent) {
    const w = byId.get(at);
    if (!w) break;
    out.push(w);
  }
  return out;
}

export const depthOf = (work: Work[], id: string) => ancestors(work, id).length;

/** Depth-first order (parents before their parts, siblings in array order). Links to missing parents count as top level. */
export function orderTree(work: Work[]): Work[] {
  const ids = new Set(work.map((w) => w.id));
  const top = (w: Work) => w.parent === undefined || !ids.has(w.parent);
  const out: Work[] = [];
  const seen = new Set<string>();
  const visit = (w: Work) => {
    if (seen.has(w.id)) return;
    seen.add(w.id);
    out.push(w);
    for (const c of work) if (c.parent === w.id) visit(c);
  };
  for (const w of work) if (top(w)) visit(w);
  return out;
}

export type Inheritable = Pick<Bucket, "start" | "deadline" | "finishEarly" | "essential" | "minSession" | "maxPerDay" | "mixing" | "when" | "sitting" | "status"> & { priority?: number };

/**
 * Settings `id` gets from itself and its ancestors: the latest start, the
 * earliest deadline, and the nearest priority / finish-early / essential / session rules.
 * Pass `ancestorsOnly` to see what it would inherit if it set nothing itself.
 */
export function inherited(work: Work[], id: string, ancestorsOnly = false): Inheritable {
  const self = work.find((x) => x.id === id);
  const chain = [...(self && !ancestorsOnly ? [self] : []), ...ancestors(work, id)];
  const nearest = <K extends "priority" | "finishEarly" | "essential" | "minSession" | "maxPerDay" | "mixing" | "when" | "sitting" | "status">(k: K) => chain.find((x) => x[k] !== undefined)?.[k];
  const starts = chain.flatMap((x) => (x.start ? [x.start] : []));
  const deadlines = chain.flatMap((x) => (x.deadline ? [x.deadline] : []));
  const out: Inheritable = {};
  if (starts.length) out.start = starts.reduce((a, c) => (c > a ? c : a));
  if (deadlines.length) out.deadline = deadlines.reduce((a, c) => (c < a ? c : a));
  for (const k of ["priority", "finishEarly", "essential", "minSession", "maxPerDay", "mixing", "when", "sitting", "status"] as const) {
    const v = nearest(k);
    if (v !== undefined) (out as Record<typeof k, unknown>)[k] = v;
  }
  return out;
}

/** Leaves (and parents' own time) in tree order, with window, priority and session rules inherited. */
export function flattenWork(work: Work[]): Bucket[] {
  const out: Bucket[] = [];
  for (const w of orderTree(work)) {
    if (hasChildren(work, w.id) && !hasOwnTime(w)) continue;
    const { priority, ...rest } = inherited(work, w.id);
    out.push({ id: w.id, name: w.name, color: w.color, demand: w.demand, priority: priority ?? 1, ...rest, ...(w.today && { today: w.today }), ...(w.prefer && { prefer: w.prefer }), ...(w.notBefore && { notBefore: w.notBefore }) });
  }
  return out;
}

/** Remove `id` and everything inside it; returns the new list and the removed ids. */
export function removeWork(work: Work[], id: string): { work: Work[]; removed: Set<string> } {
  const removed = subtreeIds(work, id);
  const rest = work
    .filter((w) => !removed.has(w.id))
    .map((w) => (w.after?.some((x) => removed.has(x)) ? { ...w, after: w.after.filter((x) => !removed.has(x)) } : w));
  return { work: rest, removed };
}

/** Sum a per-leaf figure (keyed by leaf id) over each piece of work's subtree. */
export function rollup(work: Work[], perLeaf: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of work) {
    let s = 0;
    for (const id of subtreeIds(work, w.id)) s += perLeaf.get(id) ?? 0;
    out.set(w.id, s);
  }
  return out;
}

// ───────────────────────── edits (return a new list) ─────────────────────────

/** Make `id` the last part of its previous sibling. No-op for a first sibling. */
export function indentWork(work: Work[], id: string): Work[] {
  const w = work.find((x) => x.id === id);
  if (!w) return work;
  const siblings = childrenOf(work, w.parent);
  const prev = siblings[siblings.indexOf(w) - 1];
  if (!prev) return work;
  return orderTree([...work.filter((x) => x.id !== id), { ...w, parent: prev.id }]);
}

/** Move `id` out of its parent, right after it. No-op at top level. */
export function outdentWork(work: Work[], id: string): Work[] {
  const w = work.find((x) => x.id === id);
  const parent = w?.parent !== undefined ? work.find((x) => x.id === w.parent) : undefined;
  if (!w || !parent) return work;
  const rest = work.filter((x) => x.id !== id);
  const at = rest.indexOf(parent) + 1;
  const moved: Work = { ...w, parent: parent.parent };
  if (moved.parent === undefined) delete moved.parent;
  return orderTree([...rest.slice(0, at), moved, ...rest.slice(at)]);
}

/** Move `id` one place up or down among its siblings. */
export function moveWork(work: Work[], id: string, dir: -1 | 1): Work[] {
  const w = work.find((x) => x.id === id);
  if (!w) return work;
  const siblings = childrenOf(work, w.parent);
  const other = siblings[siblings.indexOf(w) + dir];
  if (!other) return work;
  const list = [...work];
  const [i, j] = [list.indexOf(w), list.indexOf(other)];
  [list[i], list[j]] = [list[j], list[i]];
  return orderTree(list);
}

// ───────────────────────── dependencies (DESIGN §3.6) ─────────────────────────

/** Ids the engine schedules inside `id`: its leaves, plus any parent with own time. */
export function scheduledIn(work: Work[], id: string): string[] {
  const sub = subtreeIds(work, id);
  return orderTree(work)
    .filter((w) => sub.has(w.id) && (!hasChildren(work, w.id) || hasOwnTime(w)))
    .map((w) => w.id);
}

export interface DepEdge {
  /** scheduled id that must be finished first */
  pred: string;
  /** scheduled id that waits */
  succ: string;
}

export interface Dropped {
  /** the authored items involved, for messages */
  a: string;
  b: string;
  why: "nested" | "cycle";
}

/**
 * Turn authored links into scheduled-id → scheduled-id edges:
 *   X after Y → every scheduled id in Y precedes every scheduled id in X;
 *   P in order → each part's scheduled ids precede the next part's.
 * Links between an item and its own ancestor or descendant are dropped, and so
 * is any edge that would close a cycle (found depth-first in tree order).
 */
export function flattenDeps(work: Work[]): { edges: DepEdge[]; dropped: Dropped[] } {
  const ids = new Set(work.map((w) => w.id));
  const dropped: Dropped[] = [];
  const authored: { pred: string; succ: string; a: string; b: string }[] = [];
  const link = (y: string, x: string) => {
    for (const p of scheduledIn(work, y)) for (const s of scheduledIn(work, x)) authored.push({ pred: p, succ: s, a: x, b: y });
  };
  for (const w of orderTree(work)) {
    for (const y of w.after ?? []) {
      if (!ids.has(y)) continue;
      if (subtreeIds(work, y).has(w.id) || subtreeIds(work, w.id).has(y)) {
        dropped.push({ a: w.id, b: y, why: "nested" });
        continue;
      }
      link(y, w.id);
    }
    if (w.inOrder) {
      const parts = childrenOf(orderTree(work), w.id);
      for (let i = 1; i < parts.length; i++) link(parts[i - 1].id, parts[i].id);
    }
  }

  // de-duplicate, then drop back edges (cycles)
  const seen = new Set<string>();
  const out = new Map<string, typeof authored>();
  for (const e of authored) {
    const k = `${e.pred}>${e.succ}`;
    if (seen.has(k) || e.pred === e.succ) continue;
    seen.add(k);
    out.set(e.pred, [...(out.get(e.pred) ?? []), e]);
  }
  const state = new Map<string, 1 | 2>(); // 1 = on the stack, 2 = done
  const edges: DepEdge[] = [];
  const reported = new Set<string>();
  const visit = (n: string) => {
    state.set(n, 1);
    for (const e of out.get(n) ?? []) {
      const s = state.get(e.succ);
      if (s === 1) {
        const k = [e.a, e.b].sort().join("|");
        if (!reported.has(k)) dropped.push({ a: e.a, b: e.b, why: "cycle" });
        reported.add(k);
        continue;
      }
      edges.push({ pred: e.pred, succ: e.succ });
      if (s === undefined) visit(e.succ);
    }
    state.set(n, 2);
  };
  for (const w of orderTree(work)) if (!state.has(w.id) && out.has(w.id)) visit(w.id);
  return { edges, dropped };
}

/** Whether making `id` wait for `target` would be dropped (nested or a cycle). */
export function badDependency(work: Work[], id: string, target: string): boolean {
  if (id === target) return true;
  const before = flattenDeps(work).dropped.length;
  const trial = work.map((w) => (w.id === id ? { ...w, after: [...(w.after ?? []), target] } : w));
  return flattenDeps(trial).dropped.length > before;
}
