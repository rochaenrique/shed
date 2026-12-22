import { useSyncExternalStore } from "react";

/**
 * "Marked blocks follow the selection" (the marks' bar, and the palette): selecting another task shows its blocks
 * instead. Off by default: what was asked for stays while you select others. A setting of this device, as the graph's
 * (graph-follow.ts).
 */
const KEY = "shed.marksFollow";
const listeners = new Set<() => void>();

export function marksFollowOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function setMarksFollow(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    // no storage: the setting stays as it was
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};

export const useMarksFollow = () => useSyncExternalStore(subscribe, marksFollowOn, () => false);
