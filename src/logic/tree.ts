import { collapsedOf, parseTreeStates, showDoneOf, withPlanState, type TreeStates } from "@/core/tree-state";
import { createListeners, kept } from "./device";

/**
 * How each plan's tree was left (core/tree-state.ts): the folded groups, and whether done items show. Kept per
 * device, like the layouts (layouts.ts), so it is not in the plan's history or its file. A
 * store outside React, so commands ("Show done: on") can change it.
 */
const KEY = "shed.tree";

let state: TreeStates | null = null;
const { subscribe, changed } = createListeners();
export const onTreeChange = subscribe;
function get(): TreeStates {
  if (state) return state;
  try {
    state = parseTreeStates(JSON.parse(kept.get(KEY) ?? "null"));
  } catch {
    state = {};
  }
  return state;
}
function set(next: TreeStates) {
  if (next === state) return;
  state = next;
  try {
    kept.set(KEY, JSON.stringify(next));
  } catch {
    // full or blocked: kept for this visit
  }
  changed();
}

/** The groups folded in a plan. */
export const collapsedIds = (planId: string) => collapsedOf(get(), planId);
export const saveCollapsed = (planId: string, ids: Iterable<string>) => set(withPlanState(get(), planId, { collapsed: [...ids] }));
export const showDoneIn = (planId: string) => showDoneOf(get(), planId);
export const setShowDone = (planId: string, on: boolean) => set(withPlanState(get(), planId, { showDone: on }));

/** Tests: read it again from what was saved, as after a restart. */
export function reloadTreeState() {
  state = null;
  changed();
}

/** Tests: forget everything (and what was saved). */
export function resetTreeState() {
  state = {};
  try {
    kept.remove(KEY);
  } catch {
    // nothing to remove
  }
  changed();
}
