"use client";

import { useSyncExternalStore } from "react";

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
export interface Selection {
  current: string | null;
  ids: string[];
  anchor: string | null;
}

let state: Selection = { current: null, ids: [], anchor: null };
const listeners = new Set<() => void>();
const set = (next: Selection) => {
  state = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Select one task (or none): the set becomes just it. */
export function selectTask(id: string | null) {
  if (id === state.current && state.ids.length === (id ? 1 : 0)) return;
  set({ current: id, ids: id ? [id] : [], anchor: id });
}

export const selectedTask = () => state.current;

/** Every selected task (the current one alone when one is selected). */
export const selectedTasks = () => state.ids;

/** The cursor on another row of the set (focus came to it); the set stays. */
export function focusSelected(id: string) {
  if (state.ids.includes(id) && state.current !== id) set({ ...state, current: id });
}

/** Ctrl+arrows: the cursor goes to `id` and the set stays as it is (the cursor may be on a row outside it). */
export function moveCursor(id: string) {
  if (state.current !== id) set({ ...state, current: id, ids: state.ids.length ? state.ids : [id], anchor: state.anchor ?? id });
}

/** Ctrl+click: add `id` to the set, or take it out. */
export function toggleSelected(id: string) {
  if (state.ids.includes(id)) {
    const ids = state.ids.filter((x) => x !== id);
    const current = state.current === id ? (ids[ids.length - 1] ?? null) : state.current;
    set({ current, ids, anchor: current });
  } else set({ current: id, ids: [...state.ids, id], anchor: id });
}

/**
 * Shift+click or Shift+arrows: the rows from the anchor (where the range started) to `to`, in
 * the order the view shows them (`rows`); `to` becomes the current one.
 */
export function selectRange(rows: string[], to: string) {
  const anchor = state.anchor && rows.includes(state.anchor) ? state.anchor : state.current && rows.includes(state.current) ? state.current : to;
  const [i, j] = [rows.indexOf(anchor), rows.indexOf(to)];
  if (j < 0) return;
  set({ current: to, ids: rows.slice(Math.min(i, j), Math.max(i, j) + 1), anchor });
}

/** Shift+Up / Shift+Down from the current row (`from` when it isn't on one of `rows`): the range grows or shrinks by one. */
export function extendSelection(rows: string[], from: string, dir: -1 | 1) {
  if (state.current !== from) set({ current: from, ids: [from], anchor: from });
  const to = rows[rows.indexOf(from) + dir];
  if (to) selectRange(rows, to);
}

export function useSelectedTask() {
  return useSyncExternalStore(
    subscribe,
    () => state.current,
    () => null,
  );
}

const EMPTY: Selection = { current: null, ids: [], anchor: null };
/** The whole selection; a new object on every change. */
export function useSelection() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
}

// ---- the row picked last in Tasks or the graph: what commands fall back to when nothing is selected

let picked: string | null = null;
/** Kept outside the planner's state on purpose: going down Tasks changes it on every row, and the planner renders every view. */
export function pickRow(id: string) {
  if (id === picked) return;
  picked = id;
  for (const l of listeners) l();
}
export const pickedRow = () => picked;
export const usePickedRow = () => useSyncExternalStore(subscribe, pickedRow, () => null);
