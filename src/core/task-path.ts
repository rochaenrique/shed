import { splitGenName } from "./gen-name";
import type { Work } from "./schema";

/** Between the names of a path: `SO › Section 5 › Problems`. */
export const PATH_SEP = " › ";

/** The names of the groups a task is in, outermost first (the task itself is not in it). */
export function groupPath(work: Work[], id: string, byId: Map<string, Work> = new Map(work.map((w) => [w.id, w]))): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  for (let x = byId.get(id)?.parent ? byId.get(byId.get(id)!.parent!) : undefined; x && !seen.has(x.id); x = x.parent ? byId.get(x.parent) : undefined) {
    seen.add(x.id);
    out.unshift(x.name);
  }
  return out;
}

/**
 * What a task's tag says about where it is: its project, then the groups under it, down to the one it
 * sits in (`["SO", "Section 5", "Problems"]`). Empty for a top-level item and for work an event makes
 * (its own group, `gen:…`). A group made again each time ("Prep ↻ W50") is left out: the task's name already
 * carries it (task-name.tsx).
 */
export function projectPath(work: Work[], id: string, byId: Map<string, Work> = new Map(work.map((w) => [w.id, w]))): string[] {
  // the top-level group it is in (projectOf, without building the index again)
  let p = byId.get(id);
  for (let n = 0; p?.parent && byId.get(p.parent) && n <= work.length; n++) p = byId.get(p.parent);
  if (!p || p.id === id || p.id.startsWith("gen:")) return [];
  const out: string[] = [];
  const seen = new Set<string>([id]);
  for (let x = byId.get(id)?.parent ? byId.get(byId.get(id)!.parent!) : undefined; x && !seen.has(x.id); x = x.parent ? byId.get(x.parent) : undefined) {
    seen.add(x.id);
    if (x.id === p.id || !splitGenName(x.name)) out.unshift(x.name);
  }
  return out;
}

/** `text` cut to `max` characters in the middle: `Section…roblems` keeps both ends. */
export function truncateMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return "…".slice(0, max);
  const head = Math.ceil((max - 1) / 2);
  const tail = Math.floor((max - 1) / 2);
  return `${text.slice(0, head)}…${tail ? text.slice(-tail) : ""}`;
}

/**
 * A path as one line: all of it when it fits in `max` characters, else the groups in the middle become "…"
 * (`SO › … › Problems`), and when even that is too long the project's and the last group's names are cut in the
 * middle, each keeping both its ends (the shorter one keeps all it can).
 */
export function pathText(path: string[], max = 40): string {
  const full = path.join(PATH_SEP);
  if (full.length <= max || path.length === 0) return full;
  if (path.length === 1) return truncateMiddle(full, max);
  const inner = path.length > 2 ? `${PATH_SEP}…${PATH_SEP}` : PATH_SEP;
  const [first, last] = [path[0], path[path.length - 1]];
  const shortened = `${first}${inner}${last}`;
  if (shortened.length <= max) return shortened;
  const budget = max - inner.length;
  if (budget < 6) return truncateMiddle(shortened, max);
  const half = Math.floor(budget / 2);
  const lastRoom = Math.min(last.length, Math.max(half, budget - first.length));
  const firstRoom = budget - lastRoom;
  return `${truncateMiddle(first, firstRoom)}${inner}${truncateMiddle(last, lastRoom)}`;
}
