import { projectColorOf } from "./colors";
import type { Bucket, Work } from "./schema";

/**
 * The work tree (DESIGN §3.6). Work is stored as a flat list with `parent`
 * links; sibling order is array order. The engine never sees the tree: it
 * schedules the leaves returned by `flattenWork`, with inherited settings
 * resolved. A parent with own time (a demand other than 0 fixed hours) also
 * becomes a leaf, under the parent's own id.
 */

export const childrenOf = (work: Work[], id: string | undefined) => work.filter((w) => w.parent === id);

/** Parent → its parts in array order (top level under `undefined`); built once so a walk is O(n). */
export function childIndex(work: Work[]): Map<string | undefined, Work[]> {
  const out = new Map<string | undefined, Work[]>();
  for (const w of work) {
    const l = out.get(w.parent);
    if (l) l.push(w);
    else out.set(w.parent, [w]);
  }
  return out;
}

/** Ids inside `id` (itself included), from a child index. */
function subtreeFrom(kids: Map<string | undefined, Work[]>, id: string): Set<string> {
  const out = new Set([id]);
  const stack = [id];
  while (stack.length)
    for (const c of kids.get(stack.pop()) ?? [])
      if (!out.has(c.id)) {
        out.add(c.id);
        stack.push(c.id);
      }
  return out;
}

export const hasChildren = (work: Work[], id: string) => work.some((w) => w.parent === id);

/** A parent's own time counts when it is anything but 0 fixed hours. */
export const hasOwnTime = (w: Work) => !(w.demand.kind === "fixed" && w.demand.hours === 0);

/** Ids of `id` and everything inside it. */
export function subtreeIds(work: Work[], id: string): Set<string> {
  return subtreeFrom(childIndex(work), id);
}

/** Ancestors from the parent up to the top. */
/** A new part inside `id`. The first part takes over the parent's time, so splitting a task keeps its total. */
export function addPart(work: Work[], id: string, partId: string): Work[] {
  const p = work.find((x) => x.id === id);
  if (!p) return work;
  const n = work.filter((x) => x.parent === id).length;
  const part: Work = { id: partId, name: `Part ${n + 1}`, color: p.color, parent: id, demand: n === 0 ? p.demand : { kind: "fixed", hours: 2 } };
  return orderTree([...work.map((x) => (x.id === id && n === 0 ? { ...x, demand: { kind: "fixed" as const, hours: 0 } } : x)), part]);
}

/** A new, unnamed 2h task right below `id`, in the same group (loose ones take the palette's next colour). */
export function addBelow(work: Work[], id: string, newId: string, palette: readonly string[]): Work[] {
  const at = work.findIndex((x) => x.id === id);
  if (at < 0) return work;
  const { parent } = work[at];
  const color = work.find((x) => x.id === parent)?.color ?? palette[work.filter((x) => x.parent === undefined).length % palette.length];
  const n: Work = { id: newId, name: "", color, demand: { kind: "fixed", hours: 2 }, ...(parent !== undefined && { parent }) };
  return orderTree([...work.slice(0, at + 1), n, ...work.slice(at + 1)]);
}

export function ancestors(work: Work[], id: string, byId: Map<string, Work> = new Map(work.map((w) => [w.id, w]))): Work[] {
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
export function orderTree(work: Work[], kids: Map<string | undefined, Work[]> = childIndex(work)): Work[] {
  const ids = new Set(work.map((w) => w.id));
  const top = (w: Work) => w.parent === undefined || !ids.has(w.parent);
  const out: Work[] = [];
  const seen = new Set<string>();
  const visit = (w: Work) => {
    if (seen.has(w.id)) return;
    seen.add(w.id);
    out.push(w);
    for (const c of kids.get(w.id) ?? []) visit(c);
  };
  for (const w of work) if (top(w)) visit(w);
  return out;
}

export type Inheritable = Pick<Bucket, "start" | "deadline" | "deadlineTime" | "finishEarly" | "essential" | "minSession" | "maxPerDay" | "spread" | "mixing" | "when" | "sitting" | "status" | "where"> & { priority?: number };

/**
 * Settings `id` gets from itself and its ancestors: the latest start, the
 * earliest deadline, and the nearest priority / finish-early / essential / session rules.
 * Pass `ancestorsOnly` to see what it would inherit if it set nothing itself.
 */
export function inherited(work: Work[], id: string, ancestorsOnly = false, byId: Map<string, Work> = new Map(work.map((w) => [w.id, w]))): Inheritable {
  const self = byId.get(id);
  const chain = [...(self && !ancestorsOnly ? [self] : []), ...ancestors(work, id, byId)];
  const nearest = <K extends "priority" | "finishEarly" | "essential" | "minSession" | "maxPerDay" | "spread" | "mixing" | "when" | "sitting" | "status" | "where">(k: K) => chain.find((x) => x[k] !== undefined)?.[k];
  const starts = chain.flatMap((x) => (x.start ? [x.start] : []));
  const deadlines = chain.flatMap((x) => (x.deadline ? [x.deadline] : []));
  // its time: the earliest on that day (a repeating task's deadline is where it stops, a day)
  const last = deadlines.length ? deadlines.reduce((a, c) => (c < a ? c : a)) : undefined;
  const times = chain.flatMap((x) => (x.deadlineTime && !x.repeat && x.deadline === last ? [x.deadlineTime] : [])).sort();
  const out: Inheritable = {};
  if (starts.length) out.start = starts.reduce((a, c) => (c > a ? c : a));
  if (last) out.deadline = last;
  if (times.length) out.deadlineTime = times[0];
  for (const k of ["priority", "finishEarly", "essential", "minSession", "maxPerDay", "spread", "mixing", "when", "sitting", "status", "where"] as const) {
    const v = nearest(k);
    if (v !== undefined) (out as Record<typeof k, unknown>)[k] = v;
  }
  return out;
}

/** Leaves (and parents' own time) in tree order, with window, priority and session rules inherited. */
export function flattenWork(work: Work[]): Bucket[] {
  const out: Bucket[] = [];
  const kids = childIndex(work);
  const byId = new Map(work.map((w) => [w.id, w]));
  const color = projectColorOf(work);
  for (const w of orderTree(work, kids)) {
    if (kids.has(w.id) && !hasOwnTime(w)) continue;
    const { priority, ...rest } = inherited(work, w.id, false, byId);
    out.push({ id: w.id, name: w.name, color: color(w.id)!, demand: w.demand, priority: priority ?? 1, ...rest, ...(w.today && { today: w.today }), ...(w.prefer && { prefer: w.prefer }), ...(w.notBefore && { notBefore: w.notBefore }), ...(w.places?.length && { places: w.places }), ...(w.commutes?.length && { commutes: w.commutes }) });
  }
  return out;
}

/** A copy that no longer waits for the ones `gone` says, nor for part of them. */
export function withoutWaits(w: Work, gone: (id: string) => boolean): Work {
  const next = { ...w, after: w.after?.filter((x) => !gone(x)) };
  if (next.afterPart) {
    next.afterPart = Object.fromEntries(Object.entries(next.afterPart).filter(([x]) => !gone(x)));
    if (!Object.keys(next.afterPart).length) delete next.afterPart;
  }
  return next;
}

/** Remove `id` and everything inside it; returns the new list and the removed ids. */
export function removeWork(work: Work[], id: string): { work: Work[]; removed: Set<string> } {
  const removed = subtreeIds(work, id);
  const rest = work
    .filter((w) => !removed.has(w.id))
    .map((w) => (w.after?.some((x) => removed.has(x)) ? withoutWaits(w, (x) => removed.has(x)) : w));
  return { work: rest, removed };
}

/** Sum a per-leaf figure (keyed by leaf id) over each piece of work's subtree. */
export function rollup(work: Work[], perLeaf: Map<string, number>): Map<string, number> {
  const kids = childIndex(work);
  const out = new Map<string, number>();
  const sum = (id: string, seen: Set<string>): number => {
    const done = out.get(id);
    if (done !== undefined) return done;
    if (seen.has(id)) return 0; // a cycle in parent links: count it once
    seen.add(id);
    let s = perLeaf.get(id) ?? 0;
    for (const c of kids.get(id) ?? []) s += sum(c.id, seen);
    out.set(id, s);
    return s;
  };
  for (const w of work) sum(w.id, new Set());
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

/**
 * Several tasks nested at once (Alt+Shift+→ on a selection): each run of siblings goes, in its
 * order, under the sibling just above its first one. Ones inside another of them go with it.
 */
export function indentWorkSet(work: Work[], ids: string[]): Work[] {
  const items = topMost(work, ids);
  const byParent = new Map<string | undefined, string[]>();
  for (const id of items) {
    const p = work.find((x) => x.id === id)!.parent;
    byParent.set(p, [...(byParent.get(p) ?? []), id]);
  }
  let out = work;
  for (const [parent, list] of byParent) {
    const siblings = childrenOf(out, parent);
    const first = siblings.findIndex((x) => list.includes(x.id));
    const prev = siblings[first - 1];
    if (!prev) continue;
    const sel = new Set(list);
    out = orderTree([...out.filter((x) => !sel.has(x.id)), ...list.map((id) => ({ ...out.find((x) => x.id === id)!, parent: prev.id }))]);
  }
  return out;
}

/**
 * A new group around tasks: an empty one (no time of its own: its tasks' time is its time) put where
 * the first of them was, with them inside in their order. Tasks from different places all go in.
 */
export function groupWorkSet(work: Work[], ids: string[], group: { id: string; name: string }): Work[] {
  const items = topMost(work, ids);
  const first = work.find((w) => w.id === items[0]);
  if (!first) return work;
  const g: Work = { id: group.id, name: group.name, color: first.color, demand: { kind: "fixed", hours: 0 } };
  if (first.parent !== undefined) g.parent = first.parent;
  const placed = placeWorkSet(orderTree([...work, g]), [g.id], first.parent, first.id);
  return placeWorkSet(placed, items, g.id, undefined);
}

/** Several tasks un-nested at once: each goes right after its parent, keeping their order. Top-level ones stay. */
export function outdentWorkSet(work: Work[], ids: string[]): Work[] {
  let out = work;
  for (const id of topMost(work, ids).reverse()) out = outdentWork(out, id);
  return out;
}

/**
 * Move `id` one place up or down: among its siblings, and past the first or last one into the
 * group above or below (moveTarget). Unchanged at the ends of the list.
 */
export function moveWork(work: Work[], id: string, dir: -1 | 1): Work[] {
  return moveWorkSet(work, [id], dir);
}

/** Several tasks moved one step together (moveTarget), landing one after another in their order. */
export function moveWorkSet(work: Work[], ids: string[], dir: -1 | 1, hidden?: ReadonlySet<string>): Work[] {
  const to = moveTarget(work, ids, dir, hidden);
  return to ? placeWorkSet(work, ids, to.parent, to.before) : work;
}

/** The ids that move as one: those present and not inside another of them, in tree order. */
export function topMost(work: Work[], ids: Iterable<string>): string[] {
  const set = new Set(ids);
  const byId = new Map(work.map((w) => [w.id, w]));
  return orderTree(work)
    .filter((w) => set.has(w.id) && !ancestors(work, w.id, byId).some((a) => set.has(a.id)))
    .map((w) => w.id);
}

/** A group a task can move into: one with parts, or an empty one (no time of its own); never a reminder. */
const isGroup = (w: Work, kids: Map<string | undefined, Work[]>) => !w.reminder && (kids.has(w.id) || (w.demand.kind === "fixed" && w.demand.hours === 0 && !w.demand.min && !w.demand.max));

/**
 * Where `ids` land when moved one step up (-1) or down (1): past the sibling above or below
 * (the set gathered, in its order); past the first or last sibling, into the group before or
 * after their parent at the same depth (the project above or below, for a project's task), at
 * its edge: last when going up, first when going down. null at the ends of the list, and for
 * top-level items at the ends of the top level.
 *
 * Loose tasks (top level, in no project) go past the next loose task and not past the projects between
 * them: Tasks lists them after the projects, so a step past a project would move nothing there. Nor do they
 * stop at one that's `hidden` (done, while done tasks don't show).
 */
export function moveTarget(work: Work[], ids: string[], dir: -1 | 1, hidden?: ReadonlySet<string>): { parent: string | undefined; before: string | undefined } | null {
  const items = topMost(work, ids);
  if (!items.length) return null;
  const kids = childIndex(work);
  const byId = new Map(work.map((w) => [w.id, w]));
  const edge = byId.get(dir < 0 ? items[0] : items[items.length - 1])!;
  const siblings = kids.get(edge.parent) ?? [];
  const i = siblings.indexOf(edge);
  if (edge.parent === undefined && !items.some((id) => byId.get(id)!.parent === undefined && isGroup(byId.get(id)!, kids))) {
    const past = (dir < 0 ? siblings.slice(0, i).reverse() : siblings.slice(i + 1)).find((x) => !isGroup(x, kids) && !hidden?.has(x.id));
    return past ? { parent: undefined, before: dir < 0 ? past.id : siblings[siblings.indexOf(past) + 1]?.id } : null;
  }
  // the set's edge is first (going up) or last (going down) in tree order: the siblings past it aren't in the set
  if (dir < 0 && i > 0) return { parent: edge.parent, before: siblings[i - 1].id };
  if (dir > 0 && i < siblings.length - 1) return { parent: edge.parent, before: siblings[i + 2]?.id };
  const parent = edge.parent !== undefined ? byId.get(edge.parent) : undefined;
  if (!parent) return null;
  const depth = (w: Work) => ancestors(work, w.id, byId).length;
  const level = depth(parent);
  const same = orderTree(work, kids).filter((w) => depth(w) === level);
  for (let j = same.indexOf(parent) + dir; j >= 0 && j < same.length; j += dir) {
    const g = same[j];
    if (!isGroup(g, kids) || !items.every((id) => canPlace(work, id, g.id))) continue;
    return { parent: g.id, before: dir < 0 ? undefined : kids.get(g.id)?.[0]?.id };
  }
  return null;
}

/**
 * Puts several tasks (with their parts) under `parent`, one after another in tree order,
 * before the sibling `before` (last when none). Ones inside another of them go with it.
 * Unchanged when any can't go there. A task (and its parts) that had its old project's
 * colour takes the new project's.
 */
export function placeWorkSet(work: Work[], ids: string[], parent: string | undefined, before?: string): Work[] {
  const items = topMost(work, ids);
  if (!items.length || (before !== undefined && items.includes(before)) || items.some((id) => !canPlace(work, id, parent))) return work;
  const byId = new Map(work.map((w) => [w.id, w]));
  const top = (id: string | undefined) => {
    let w = id !== undefined ? byId.get(id) : undefined;
    for (let n = 0; w?.parent !== undefined && byId.has(w.parent) && n <= work.length; n++) w = byId.get(w.parent);
    return w;
  };
  const to = top(parent);
  const recolor = new Map<string, string>();
  for (const id of items) {
    const from = top(byId.get(id)!.parent);
    if (!to || !from || from.id === to.id) continue;
    for (const x of subtreeIds(work, id)) if (byId.get(x)!.color === from.color) recolor.set(x, to.color);
  }
  const sel = new Set(items);
  const paint = (w: Work): Work => (recolor.has(w.id) ? { ...w, color: recolor.get(w.id)! } : w);
  const moved = items.map((id) => {
    const m: Work = { ...paint(byId.get(id)!), parent };
    if (parent === undefined) delete m.parent;
    return m;
  });
  const list = work.filter((x) => !sel.has(x.id)).map(paint);
  const at = before !== undefined ? list.findIndex((x) => x.id === before && x.parent === parent) : -1;
  if (at >= 0) list.splice(at, 0, ...moved);
  else list.push(...moved);
  return orderTree(list);
}

/** Whether `id` can go under `parent` (undefined: the top level): not under itself or one of its own parts. */
export function canPlace(work: Work[], id: string, parent: string | undefined): boolean {
  if (parent === undefined) return true;
  const byId = new Map(work.map((w) => [w.id, w]));
  if (!byId.has(parent)) return false;
  for (let p: string | undefined = parent, n = 0; p !== undefined && n <= work.length; p = byId.get(p)?.parent, n++) if (p === id) return false;
  return true;
}

/**
 * Puts `id` (with its parts) under `parent` (undefined: the top level), just before the
 * sibling `before`, or last when there is none. Unchanged when the place isn't allowed.
 */
export function placeWork(work: Work[], id: string, parent: string | undefined, before?: string): Work[] {
  return placeWorkSet(work, [id], parent, before);
}

/** Where a task sits: its parent, and its place among its siblings (0-based) of how many. */
export function placeOf(work: Work[], id: string): { parent: string | undefined; index: number; count: number } {
  const w = work.find((x) => x.id === id);
  const siblings = childrenOf(work, w?.parent);
  return { parent: w?.parent, index: w ? siblings.indexOf(w) : -1, count: siblings.length };
}

// ───────────────────────── dependencies (DESIGN §3.6) ─────────────────────────

/** Ids the engine schedules inside `id`: its leaves, plus any parent with own time. */
export function scheduledIn(work: Work[], id: string): string[] {
  return scheduledInFrom(childIndex(work), orderTree(work), id);
}

function scheduledInFrom(kids: Map<string | undefined, Work[]>, order: Work[], id: string): string[] {
  const sub = subtreeFrom(kids, id);
  return order.filter((w) => sub.has(w.id) && (!kids.has(w.id) || hasOwnTime(w))).map((w) => w.id);
}

export interface DepEdge {
  /** scheduled id that must be finished first */
  pred: string;
  /** scheduled id that waits */
  succ: string;
}

/** `succs` may start once `hours` of `preds` together are in (Work.afterPart). */
export interface PartialWait {
  preds: string[];
  succs: string[];
  hours: number;
  /** once open, `succs` go before the rest of `preds` */
  first: boolean;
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
export function flattenDeps(work: Work[]): { edges: DepEdge[]; partial: PartialWait[]; dropped: Dropped[] } {
  const ids = new Set(work.map((w) => w.id));
  const kids = childIndex(work);
  const order = orderTree(work, kids);
  const subs = new Map<string, Set<string>>();
  const sub = (id: string) => subs.get(id) ?? (subs.set(id, subtreeFrom(kids, id)), subs.get(id)!);
  const sched = new Map<string, string[]>();
  const inside = (id: string) => sched.get(id) ?? (sched.set(id, scheduledInFrom(kids, order, id)), sched.get(id)!);
  const dropped: Dropped[] = [];
  const authored: { pred: string; succ: string; a: string; b: string; part?: number }[] = [];
  const partial: PartialWait[] = [];
  const link = (y: string, x: string, part?: number) => {
    for (const p of inside(y)) for (const s of inside(x)) authored.push({ pred: p, succ: s, a: x, b: y, ...(part !== undefined && { part }) });
  };
  for (const w of order) {
    for (const y of w.after ?? []) {
      if (!ids.has(y)) continue;
      if (sub(y).has(w.id) || sub(w.id).has(y)) {
        dropped.push({ a: w.id, b: y, why: "nested" });
        continue;
      }
      const part = w.afterPart?.[y];
      if (part) partial.push({ preds: inside(y), succs: inside(w.id), hours: part.hours, first: !!part.first });
      link(y, w.id, part && partial.length - 1);
    }
    // a repeating group's occurrences are its parts too: with overlap, only each occurrence's own parts chain
    if (w.inOrder && !(w.repeat && w.overlap)) {
      const parts = order.filter((x) => x.parent === w.id);
      for (let i = 1; i < parts.length; i++) link(parts[i - 1].id, parts[i].id);
    }
  }

  // de-duplicate, then drop back edges (cycles)
  const seen = new Set<string>();
  const out = new Map<string, typeof authored>();
  for (const e of authored) {
    const k = `${e.pred}>${e.succ}${e.part === undefined ? "" : `#${e.part}`}`;
    if (seen.has(k) || e.pred === e.succ) continue;
    seen.add(k);
    const l = out.get(e.pred);
    if (l) l.push(e);
    else out.set(e.pred, [e]);
  }
  const state = new Map<string, 1 | 2>(); // 1 = on the stack, 2 = done
  const edges: DepEdge[] = [];
  const reported = new Set<string>();
  const loops = new Set<number>(); // waits for a part, left out because of a loop
  const visit = (n: string) => {
    state.set(n, 1);
    for (const e of out.get(n) ?? []) {
      const s = state.get(e.succ);
      if (s === 1) {
        const k = [e.a, e.b].sort().join("|");
        if (!reported.has(k)) dropped.push({ a: e.a, b: e.b, why: "cycle" });
        reported.add(k);
        if (e.part !== undefined) loops.add(e.part);
        continue;
      }
      if (e.part === undefined) edges.push({ pred: e.pred, succ: e.succ });
      if (s === undefined) visit(e.succ);
    }
    state.set(n, 2);
  };
  for (const w of order) if (!state.has(w.id) && out.has(w.id)) visit(w.id);
  return { edges, partial: partial.filter((p, i) => !loops.has(i) && p.preds.length && p.succs.length), dropped };
}

/**
 * What each item still waits for (id → ids): those not finished, and those only part of is waited for while
 * that much isn't logged yet.
 */
export function openWaits(work: Work[], finished: (id: string) => boolean, logged: (id: string) => number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (succ: string, pred: string) => {
    const l = out.get(succ);
    if (!l) out.set(succ, [pred]);
    else if (!l.includes(pred)) l.push(pred);
  };
  const { edges, partial } = flattenDeps(work);
  for (const e of edges) if (!finished(e.pred)) add(e.succ, e.pred);
  for (const p of partial) {
    if (p.preds.reduce((h, id) => h + logged(id), 0) >= p.hours - 1e-6) continue;
    for (const pred of p.preds) if (!finished(pred)) for (const succ of p.succs) add(succ, pred);
  }
  return out;
}

/** Whether making `id` wait for `target` would be dropped (nested or a cycle). */
export function badDependency(work: Work[], id: string, target: string): boolean {
  if (id === target) return true;
  const before = flattenDeps(work).dropped.length;
  const trial = work.map((w) => (w.id === id ? { ...w, after: [...(w.after ?? []), target] } : w));
  return flattenDeps(trial).dropped.length > before;
}

/**
 * Groups whose parts are all done (each marked done, or a group like this), with the day the last one was;
 * dropped parts don't hold a group back, but a group needs one part done. Built once for the whole tree.
 */
export function doneGroups(work: Work[], doneOn: (id: string) => string | null | undefined): Map<string, string> {
  const kids = new Map<string, Work[]>();
  for (const w of work) if (w.parent !== undefined) kids.set(w.parent, [...(kids.get(w.parent) ?? []), w]);
  const out = new Map<string, string>();
  const seen = new Set<string>();
  const visit = (id: string): string | null => {
    if (out.has(id)) return out.get(id)!;
    if (seen.has(id)) return null; // a loop: not done
    seen.add(id);
    const parts = (kids.get(id) ?? []).filter((k) => k.status !== "dropped");
    if (!parts.length) return null;
    let last = "";
    for (const k of parts) {
      const d = doneOn(k.id) || visit(k.id);
      if (!d) return null;
      if (d > last) last = d;
    }
    out.set(id, last);
    return last;
  };
  for (const id of kids.keys()) visit(id);
  return out;
}
