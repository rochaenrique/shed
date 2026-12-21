import type { Work } from "./schema";

/**
 * What the Plan tab and the graph leave out while "show done" is off: a task that is done, and everything inside
 * a done group. `isDone` says for one item (a group is done when all its parts are: doneGroups in work.ts), so a
 * group with a part still to do stays, and only its done parts go.
 */
export function doneHidden(work: Work[], isDone: (id: string) => boolean): Set<string> {
  const byId = new Map(work.map((w) => [w.id, w]));
  const memo = new Map<string, boolean>();
  const hidden = (w: Work, seen: Set<string>): boolean => {
    const known = memo.get(w.id);
    if (known !== undefined) return known;
    if (seen.has(w.id)) return false; // a loop
    seen.add(w.id);
    const up = w.parent !== undefined ? byId.get(w.parent) : undefined;
    const r = isDone(w.id) || (!!up && hidden(up, seen));
    memo.set(w.id, r);
    return r;
  };
  return new Set(work.filter((w) => hidden(w, new Set())).map((w) => w.id));
}
