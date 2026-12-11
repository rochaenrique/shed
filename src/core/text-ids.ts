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
