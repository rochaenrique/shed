import { useEffect, useSyncExternalStore } from "react";
import type { ISODate } from "@/core/dates";

/**
 * The day each plan's backlog was last looked through, for Review's line about it: its list was opened (Review's, or
 * the palette's), or "Looked through it" was pressed. Kept on this device by plan, as the folded groups are
 * (use-tree-state.ts): looking changes nothing in the plan, so it is no edit, no step of Undo and nothing to sync.
 */
const KEY = "shed.backlogLooked";
const listeners = new Set<() => void>();

function read(): Record<string, ISODate> {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, ISODate>) : {};
  } catch {
    return {};
  }
}

export function backlogLooked(planId = ""): ISODate | undefined {
  const d = read()[planId];
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined;
}

export function setBacklogLooked(planId = "", date: ISODate) {
  if (backlogLooked(planId) === date) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [planId]: date }));
  } catch {
    // no storage: it stays as it was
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

export const useBacklogLooked = (planId?: string) => useSyncExternalStore(subscribe, () => backlogLooked(planId), () => undefined);

/** A list of the backlog is on screen (`showing`): it is looked at. */
export function useLooksAtBacklog(planId: string | undefined, showing: boolean, today: ISODate) {
  useEffect(() => {
    if (showing) setBacklogLooked(planId, today);
  }, [planId, showing, today]);
}
