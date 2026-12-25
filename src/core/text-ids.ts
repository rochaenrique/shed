/**
 * Ids for lines pasted back from the plan's text (TODO "Before more days" A3): a line keeps the id of
 * the item it describes, found by content, so inserting, deleting or reordering lines doesn't hand
 * the next items' ids around (event changes, logged time and painted days follow ids).
 *
 * In passes: each key, strictest first, matches lines to unused items in order; a line no key matches
 * gets a new id. No match by position: after a deletion and an insertion it would hand the deleted
 * item's id (and its changes and logged time) to the new line. Keys cover an edit in place instead
 * (a new time keeps the title, a new title keeps the time and days).
 */
export function keepIds<T extends { id: string }>(parsed: T[], existing: readonly T[], keys: ((x: T) => string)[], newId: () => string): T[] {
  const used = new Set<string>();
  const ids: (string | undefined)[] = parsed.map(() => undefined);
  for (const key of keys) {
    const free = new Map<string, T[]>();
    for (const e of existing) {
      if (used.has(e.id)) continue;
      const k = key(e);
      free.set(k, [...(free.get(k) ?? []), e]);
    }
    parsed.forEach((p, i) => {
      if (ids[i] !== undefined) return;
      const hit = free.get(key(p))?.find((e) => !used.has(e.id));
      if (!hit) return;
      ids[i] = hit.id;
      used.add(hit.id);
    });
  }
  return parsed.map((p, i) => ({ ...p, id: ids[i] ?? newId() }));
}

/** A key from some fields, stable whatever their order. */
export const keyOf = (...parts: unknown[]) => JSON.stringify(parts);

// ───────────── names that would read as something else ─────────────

const QUOTED = /^"(?:[^"\\]|\\.)*"$/;
/** A line that is a quoted name: `"# work"`, `""` (unnamed). */
export const isQuoted = (t: string) => QUOTED.test(t.trim());
/** A name as written on its line: itself, or quoted when `odd` says it would read as something else (or be empty). */
export const writeName = (name: string, odd: (name: string) => boolean): string => (!name || name !== name.trim() || /["\n\r\t]/.test(name[0]) || /[\n\r\t]/.test(name) || odd(name) ? JSON.stringify(name) : name);
/** The name on a line: what's inside the quotes when it is quoted. */
export function readName(t: string): string {
  if (!isQuoted(t)) return t;
  try {
    return JSON.parse(t) as string;
  } catch {
    return t;
  }
}

/** An id in a line, for things two of which have one name: "2026-12-12 exam: Midterm (id: m2)". */
export const idTag = (id: string) => ` (id: ${id})`;
export function splitIdTag(t: string): { text: string; id?: string } {
  const m = t.match(/^(.*\S)\s*\(id: ([^\s()]+)\)$/);
  return m ? { text: m[1], id: m[2] } : { text: t };
}
