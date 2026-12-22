import { useSyncExternalStore } from "react";

/**
 * Review "by area": whether hours on repeating tasks and on what events make are counted in their area, or said
 * apart (the default). Kept on this device; the switch in Review and the palette's command are the same setting.
 */
const KEY = "shed-review-together";
const listeners = new Set<() => void>();
const read = () => typeof window !== "undefined" && localStorage.getItem(KEY) === "1";

export function toggleReviewTogether() {
  if (read()) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, "1");
  listeners.forEach((f) => f());
}

export const useReviewTogether = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    read,
    () => false,
  );
