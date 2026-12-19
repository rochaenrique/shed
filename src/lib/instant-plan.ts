import { useSyncExternalStore } from "react";

/**
 * "Instant plan" (Plan settings → Horizon, and the palette): on a change, show the heuristic's plan at once and
 * let the solver refine it in the background (planning/speed/README.md §6). On by default. A setting of this
 * device, not of the plan: it changes how fast a plan appears, not what the plan asks for.
 */
const KEY = "shed.instantPlan";
const listeners = new Set<() => void>();

export function instantPlanOn(): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(KEY) !== "off";
}

export function setInstantPlan(on: boolean) {
  if (typeof localStorage === "undefined") return;
  if (on) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, "off");
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
};

/** The setting, kept current. */
export const useInstantPlan = () => useSyncExternalStore(subscribe, instantPlanOn, () => true);
