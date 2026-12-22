import { useSyncExternalStore } from "react";

/**
 * "Show completed reminders" (Today's reminders list, and the palette): off by default, so a ticked reminder leaves the
 * list; on, the ones ticked that day stay at its end. A setting of this device, as marks-follow.ts.
 */
const KEY = "shed.completedReminders";
const listeners = new Set<() => void>();

export function completedRemindersOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function setCompletedReminders(on: boolean) {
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

export const useCompletedReminders = () => useSyncExternalStore(subscribe, completedRemindersOn, () => false);
