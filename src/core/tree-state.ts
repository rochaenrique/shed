/**
 * How the Plan tab's tree and the graph were left on this device, per plan: the groups folded and whether done
 * items show. A view setting like the layouts (logic/layouts.ts), not part of the plan: it stays out of the version
 * history and off other devices. Pure, so it can be tested; the store that keeps it is use-tree-state.ts.
 */
export interface PlanTreeState {
  /** the folded groups' ids */
  collapsed: string[];
  /** done items shown (off unless set) */
  showDone?: boolean;
}
export type TreeStates = Record<string, PlanTreeState>;

/** Plans remembered at most; the one set longest ago goes first. */
export const MAX_PLANS = 40;

/** What was saved, as far as it can be read; anything else is dropped. */
export function parseTreeStates(raw: unknown): TreeStates {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: TreeStates = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const { collapsed, showDone } = v as { collapsed?: unknown; showDone?: unknown };
    const ids = Array.isArray(collapsed) ? collapsed.filter((x): x is string => typeof x === "string") : [];
    const state: PlanTreeState = { collapsed: ids };
    if (showDone === true) state.showDone = true;
    if (ids.length || state.showDone) out[id] = state;
  }
  return out;
}

export const collapsedOf = (s: TreeStates, planId: string): string[] => s[planId]?.collapsed ?? [];
export const showDoneOf = (s: TreeStates, planId: string): boolean => s[planId]?.showDone === true;

/** `s` with one plan's state changed; a plan left at the defaults is forgotten. The same object when nothing changed. */
export function withPlanState(s: TreeStates, planId: string, change: Partial<PlanTreeState>): TreeStates {
  const old = s[planId] ?? { collapsed: [] };
  const next: PlanTreeState = { collapsed: change.collapsed ? [...new Set(change.collapsed)].sort() : old.collapsed };
  const showDone = "showDone" in change ? change.showDone : old.showDone;
  if (showDone) next.showDone = true;
  if (JSON.stringify(next) === JSON.stringify(s[planId] ?? { collapsed: [] })) return s;
  const { [planId]: _gone, ...rest } = s;
  void _gone;
  if (!next.collapsed.length && !next.showDone) return rest;
  // the plan just set goes last: when there are too many, the first go
  const entries = Object.entries({ ...rest, [planId]: next });
  return Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_PLANS)));
}
