import type { Work } from "@/core/schema";
import { fold } from "@/core/task-query";
import { canPlace, childIndex, moveTarget, orderTree, topMost } from "@/core/work";

/** The whole task tree as rows (the palette's tree, Move to…): which show, which a search is on, and where a move takes them. */

/** Where a dragged task lands on a row: above it, inside it (last), or below it. */
export type DropZone = "before" | "inside" | "after";
/** A place in the tree: the group (undefined: the top level) and the sibling it goes before (undefined: last). */
export interface Place {
  parent: string | undefined;
  before: string | undefined;
}

/** A drop on `targetId`'s `zone` as a place: its parent and the sibling it goes before (none: last). */
export function placeFor(work: Work[], targetId: string, zone: DropZone): Place {
  const t = work.find((x) => x.id === targetId);
  if (!t) return { parent: undefined, before: undefined };
  if (zone === "inside") return { parent: t.id, before: undefined };
  if (zone === "before") return { parent: t.parent, before: t.id };
  const siblings = orderTree(work).filter((x) => x.parent === t.parent);
  return { parent: t.parent, before: siblings[siblings.indexOf(t) + 1]?.id };
}

export interface TaskTree {
  work: Work[];
  /** each group's parts, in order (the top level under undefined) */
  kids: Map<string | undefined, Work[]>;
  byId: Map<string, Work>;
  /** the search, as compared: a new one points at its first match */
  query: string;
  /** what the search is on, in order */
  matchIds: string[];
  isOpen: (id: string) => boolean;
  /** the rows that show, in order */
  rows: { w: Work; depth: number }[];
}

/** The tree with these groups folded and this search: searching hides nothing, it points at matches and opens their groups. */
export function taskTree(work: Work[], collapsed: ReadonlySet<string>, search: string): TaskTree {
  const kids = childIndex(work);
  const byId = new Map(work.map((w) => [w.id, w]));
  const query = fold(search.trim());
  const matches = query ? orderTree(work).filter((w) => fold(w.name).includes(query)) : [];
  // a match's parents open, so it's on screen
  const opened = new Set<string>();
  for (const m of matches) for (let p = m.parent, n = 0; p !== undefined && n <= work.length; p = byId.get(p)?.parent, n++) opened.add(p);
  const isOpen = (id: string) => opened.has(id) || !collapsed.has(id);

  // visible rows in order, with depth
  const rows: TaskTree["rows"] = [];
  const seen = new Set<string>();
  const walk = (parent: string | undefined, depth: number) => {
    for (const w of kids.get(parent) ?? []) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      rows.push({ w, depth });
      if (isOpen(w.id)) walk(w.id, depth + 1);
    }
  };
  walk(undefined, 0);
  // links to missing parents show at the top level
  for (const w of orderTree(work)) if (!seen.has(w.id) && (w.parent === undefined || !byId.has(w.parent))) {
    seen.add(w.id);
    rows.push({ w, depth: 0 });
  }
  return { work, kids, byId, query, matchIds: matches.map((m) => m.id), isOpen, rows };
}

/** Whether all these tasks can go under `parent` (undefined: the top level): not under themselves or their own parts. */
export const canGoUnder = (work: Work[], ids: string[], parent: string | undefined) => ids.every((x) => canPlace(work, x, parent));

/**
 * What tasks put at a place show of it: null when they can't go there. `open`: the groups to unfold for them to show;
 * `to`: what they went into, when one of them wasn't in it.
 */
export function moveIn({ work, byId }: TaskTree, ids: string[], { parent, before }: Place): { open: Set<string>; to: string | null } | null {
  if (ids.includes(before ?? "") || !canGoUnder(work, ids, parent)) return null;
  const open = new Set<string>();
  if (parent) for (let p: string | undefined = parent, n = 0; p !== undefined && n <= work.length + 1; p = byId.get(p)?.parent, n++) open.add(p);
  return { open, to: ids.some((x) => byId.get(x)?.parent !== parent) ? (parent !== undefined ? (byId.get(parent)?.name ?? "") : "the top level") : null };
}

/**
 * Where a move key takes a row: up/down (the selected set too, and on into the group above or below), nest under the one
 * above, out to its parent's level. `set`: the tasks that go with it, itself included. null when there is nowhere to go.
 */
export function keyMove({ work, kids, byId }: TaskTree, id: string, how: "up" | "down" | "nest" | "unnest", set: string[]): { ids: string[]; place: Place } | null {
  const w = byId.get(id);
  if (!w) return null;
  if (how === "up" || how === "down") {
    const place = moveTarget(work, set, how === "up" ? -1 : 1);
    return place && { ids: set, place };
  }
  const siblings = kids.get(w.parent) ?? [];
  // nest / un-nest: the selected set when it's siblings of this one, else this one
  const ids = set.every((x) => byId.get(x)?.parent === w.parent) ? topMost(work, set) : [id];
  const first = Math.min(...ids.map((x) => siblings.findIndex((s) => s.id === x)));
  if (how === "nest") return first > 0 ? { ids, place: { parent: siblings[first - 1].id, before: undefined } } : null;
  if (w.parent === undefined) return null;
  const p = byId.get(w.parent);
  const up = kids.get(p?.parent) ?? [];
  return { ids, place: { parent: p?.parent, before: up[up.findIndex((x) => x.id === w.parent) + 1]?.id } };
}
