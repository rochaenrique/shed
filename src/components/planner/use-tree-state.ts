"use client";

import { useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { collapsedOf, parseTreeStates, showDoneOf, withPlanState, type TreeStates } from "@/core/tree-state";

/**
 * How each plan's tree was left (core/tree-state.ts): the folded groups, and whether done items show. Kept per
 * device (localStorage), like the layouts (use-layouts.ts), so it is not in the plan's history or its file. A
 * store outside React, so commands ("Show done: on") can change it.
 */
const KEY = "shed.tree";

let state: TreeStates | null = null;
const listeners = new Set<() => void>();
function get(): TreeStates {
  if (state) return state;
  try {
    state = typeof window === "undefined" ? {} : parseTreeStates(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    state = {};
  }
  return state;
}
function set(next: TreeStates) {
  if (next === state) return;
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // full or blocked: kept for this visit
  }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** The groups folded in a plan. */
export const collapsedIds = (planId: string) => collapsedOf(get(), planId);
export const saveCollapsed = (planId: string, ids: Iterable<string>) => set(withPlanState(get(), planId, { collapsed: [...ids] }));
export const showDoneIn = (planId: string) => showDoneOf(get(), planId);
export const setShowDone = (planId: string, on: boolean) => set(withPlanState(get(), planId, { showDone: on }));

/** Tests: read it again from what was saved, as after a restart. */
export function reloadTreeState() {
  state = null;
  listeners.forEach((f) => f());
}

/** Tests: forget everything (and what was saved). */
export function resetTreeState() {
  state = {};
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to remove
  }
  listeners.forEach((f) => f());
}

/** Whether done items show in a plan's tree and graph; off until turned on (a view without a plan id has one setting of its own). */
export function useShowDone(planId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => showDoneIn(planId ?? ""),
    () => false,
  );
}

/**
 * The folded groups of a tree, as state that is remembered for the plan: it comes back as it was left when the
 * view is left and returned to, and after a restart. Without a plan id it is plain state. A different plan
 * brings its own.
 */
export function usePersistedCollapsed(planId: string | undefined): [Set<string>, Dispatch<SetStateAction<Set<string>>>] {
  const [folded, setFolded] = useState(() => new Set(planId ? collapsedIds(planId) : []));
  const [seen, setSeen] = useState(planId);
  // another tree of the same plan (the palette's) folded something: follow it
  const stored = useSyncExternalStore(
    subscribe,
    () => (planId ? [...collapsedIds(planId)].sort().join("\n") : ""),
    () => "",
  );
  const [seenStored, setSeenStored] = useState(stored);
  if (planId !== seen) {
    setSeen(planId);
    setSeenStored(stored);
    setFolded(new Set(planId ? collapsedIds(planId) : []));
  } else if (stored !== seenStored) {
    setSeenStored(stored);
    if (planId && [...folded].sort().join("\n") !== stored) setFolded(new Set(collapsedIds(planId)));
  }
  useEffect(() => {
    if (planId && seen === planId) saveCollapsed(planId, folded);
  }, [planId, seen, folded]);
  return [folded, setFolded];
}
