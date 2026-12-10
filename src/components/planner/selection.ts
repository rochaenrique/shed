"use client";

import { useSyncExternalStore } from "react";

/**
 * The selected task, one for the whole app (keyboard first, TODO): the row picked in
 * Plan → Projects, the task whose panel opened (in Today, Plan or the calendar), or the row
 * a palette command ran on. Commands on "the task" (Rename, Done, Big 3, moves… in
 * commands.ts, with keys in keymap.ts) act on it.
 */
let selected: string | null = null;
const listeners = new Set<() => void>();

export function selectTask(id: string | null) {
  if (id === selected) return;
  selected = id;
  for (const l of listeners) l();
}

export const selectedTask = () => selected;

export function useSelectedTask() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => selected,
    () => null,
  );
}
