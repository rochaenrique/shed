import type { Work } from "./schema";

/**
 * A task's colour is its project's (16 Dec 2026): the top-level item of its tree. Only that one has a colour of
 * its own (a project, or a loose task); whatever a part stored is left in the plan and not shown.
 */

/** Each item's colour: its top-level ancestor's. */
export function projectColorOf(work: Work[]): (id: string) => string | undefined {
  const byId = new Map(work.map((w) => [w.id, w]));
  return (id) => {
    let w = byId.get(id);
    const seen = new Set<string>();
    while (w?.parent !== undefined && !seen.has(w.id)) {
      seen.add(w.id);
      const up = byId.get(w.parent);
      if (!up) break;
      w = up;
    }
    return w?.color;
  };
}

const painted = new WeakMap<Work, Work>();
const lists = new WeakMap<Work[], Work[]>();

/** The list with every item in its project's colour: the same array, and the same items, where nothing differs. */
export function withProjectColors(work: Work[]): Work[] {
  const have = lists.get(work);
  if (have) return have;
  const color = projectColorOf(work);
  let changed = false;
  const out = work.map((w) => {
    const c = color(w.id)!;
    if (c === w.color) return w;
    changed = true;
    // the same copy again, so views that compare by identity don't redraw
    let p = painted.get(w);
    if (p?.color !== c) painted.set(w, (p = { ...w, color: c }));
    return p;
  });
  const result = changed ? out : work;
  lists.set(work, result);
  return result;
}
