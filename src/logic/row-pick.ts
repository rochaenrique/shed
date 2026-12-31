import { createListeners } from "./device";

/**
 * Picking rows, the same wherever several can be: a click picks one, Shift+click and Shift+arrows a run from where it
 * started, Ctrl+click one more (or one less). `current` is the row the cursor is on, `ids` all picked, in the order they
 * were, `anchor` where a run starts. The selected tasks (selection.ts) are one of these; what a task waits for another.
 */
export interface Picked {
  current: string | null;
  ids: string[];
  anchor: string | null;
}
export const NONE_PICKED: Picked = { current: null, ids: [], anchor: null };

export const pickOne = (id: string | null): Picked => ({ current: id, ids: id ? [id] : [], anchor: id });
/** Only these stay; the cursor stays on its row when it is one of them. */
export function pickOnly(p: Picked, ids: string[]): Picked {
  const current = p.current && ids.includes(p.current) ? p.current : (ids[ids.length - 1] ?? null);
  return { current, ids, anchor: p.anchor && ids.includes(p.anchor) ? p.anchor : current };
}
/** Ctrl+arrows: the cursor goes to `id` and what is picked stays as it is (the cursor may be on a row outside it). */
export const pickCursor = (p: Picked, id: string): Picked => ({ current: id, ids: p.ids.length ? p.ids : [id], anchor: p.anchor ?? id });
/** Ctrl+click: `id` too, or not any more. */
export function pickToggle(p: Picked, id: string): Picked {
  if (!p.ids.includes(id)) return { current: id, ids: [...p.ids, id], anchor: id };
  const ids = p.ids.filter((x) => x !== id);
  const current = p.current === id ? (ids[ids.length - 1] ?? null) : p.current;
  return { current, ids, anchor: current };
}
/** Shift+click: the rows from where the run started to `to`, in the order shown (`rows`); null when `to` isn't one. */
export function pickRun(p: Picked, rows: string[], to: string): Picked | null {
  const anchor = p.anchor && rows.includes(p.anchor) ? p.anchor : p.current && rows.includes(p.current) ? p.current : to;
  const [i, j] = [rows.indexOf(anchor), rows.indexOf(to)];
  return j < 0 ? null : { current: to, ids: rows.slice(Math.min(i, j), Math.max(i, j) + 1), anchor };
}
/** Shift+Up / Shift+Down from `from`: the run grows or shrinks by one; null at the end. */
export function pickMore(p: Picked, rows: string[], from: string, dir: -1 | 1): Picked | null {
  const to = rows[rows.indexOf(from) + dir];
  return to ? pickRun(p.current === from ? p : pickOne(from), rows, to) : null;
}

// ---- the rows of what a task waits for (its panel): the palette's commands act on the ones picked there

let waits: { task: string; picked: Picked } | null = null;
const { subscribe, changed } = createListeners();
export const onWaitsPicked = subscribe;
export const waitsPicked = (task: string): Picked => (waits?.task === task ? waits.picked : NONE_PICKED);
export function pickWaits(task: string, picked: Picked) {
  waits = { task, picked };
  changed();
}
