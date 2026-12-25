import type { ISODate } from "@/core/dates";
import { createListeners, kept, onChangedOutside } from "./device";

/**
 * The day each plan's backlog was last looked through, for Review's line about it: its list was opened (Review's, or
 * the palette's), or "Looked through it" was pressed. Kept on this device by plan, as the folded groups are
 * (tree.ts): looking changes nothing in the plan, so it is no edit, no step of Undo and nothing to sync.
 */
const KEY = "shed.backlogLooked";
const { subscribe, changed } = createListeners();

function read(): Record<string, ISODate> {
  try {
    const x: unknown = JSON.parse(kept.get(KEY) ?? "null");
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
    kept.set(KEY, JSON.stringify({ ...read(), [planId]: date }));
  } catch {
    // no storage: it stays as it was
  }
  changed();
}

/** Looked through here or in another tab. */
export const onBacklogLooked = (l: () => void) => {
  const stop = subscribe(l);
  const stopOutside = onChangedOutside((k) => k === KEY && l());
  return () => {
    stop();
    stopOutside();
  };
};
