import { createListeners } from "./device";
import { NONE_PICKED, pickCursor, type Picked, pickMore, pickOne, pickOnly, pickRun, pickToggle } from "./row-pick";

/**
 * The selected task, one for the whole app (keyboard first, TODO): the row picked in
 * Tasks, the task whose panel opened (in Today, Plan or the calendar), or the row
 * a palette command ran on. Commands on "the task" (Rename, Done, moves… in
 * commands.ts, with keys in keymap.ts) act on it.
 *
 * Several can be selected (Shift+arrows or Shift+click a range, Ctrl+click one more, in the
 * outline and the palette's tree): `current` is the one the cursor is on (`selectedTask`),
 * `ids` all of them in the order they were picked, `anchor` where a range starts.
 */
export type Selection = Picked;

let state: Selection = NONE_PICKED;
const { subscribe, changed } = createListeners();
/** The selection or the row picked changed. */
export const onSelectionChange = subscribe;
const set = (next: Selection) => {
  state = next;
  changed();
};

/** Select one task (or none): the set becomes just it. */
export function selectTask(id: string | null) {
  if (id === state.current && state.ids.length === (id ? 1 : 0)) return;
  set(pickOne(id));
}

/** The whole selection; a new object on every change. */
export const selection = () => state;

export const selectedTask = () => state.current;

/** Every selected task (the current one alone when one is selected). */
export const selectedTasks = () => state.ids;

/** Only these stay selected; the cursor stays on its row when it is one of them. */
export const keepSelected = (ids: string[]) => set(pickOnly(state, ids));

/** The cursor on another row of the set (focus came to it); the set stays. */
export function focusSelected(id: string) {
  if (state.ids.includes(id) && state.current !== id) set({ ...state, current: id });
}

/** Ctrl+arrows: the cursor goes to `id` and the set stays as it is (the cursor may be on a row outside it). */
export function moveCursor(id: string) {
  if (state.current !== id) set(pickCursor(state, id));
}

/** Ctrl+click: add `id` to the set, or take it out. */
export const toggleSelected = (id: string) => set(pickToggle(state, id));

/**
 * Shift+click or Shift+arrows: the rows from the anchor (where the range started) to `to`, in
 * the order the view shows them (`rows`); `to` becomes the current one.
 */
export function selectRange(rows: string[], to: string) {
  const next = pickRun(state, rows, to);
  if (next) set(next);
}

/** Shift+Up / Shift+Down from the current row (`from` when it isn't on one of `rows`): the range grows or shrinks by one. */
export function extendSelection(rows: string[], from: string, dir: -1 | 1) {
  const next = pickMore(state, rows, from, dir);
  if (next) set(next);
}

// ---- the row picked last in Tasks or the graph: what commands fall back to when nothing is selected

let picked: string | null = null;
/** Kept outside the planner's state on purpose: going down Tasks changes it on every row, and the planner renders every view. */
export function pickRow(id: string) {
  if (id === picked) return;
  picked = id;
  changed();
}
export const pickedRow = () => picked;
