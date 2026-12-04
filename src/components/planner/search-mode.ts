"use client";

import { useSyncExternalStore } from "react";
import type { SearchMode } from "@/core/task-query";

/**
 * How task searches read their words, the same in every search: "words"
 * (any order, close spellings; the default) or "exact" (the text as typed).
 * Remembered in this browser.
 */
const KEY = "shed.searchMode";
const subs = new Set<() => void>();
const read = (): SearchMode => (typeof window !== "undefined" && localStorage.getItem(KEY) === "exact" ? "exact" : "words");

export function setSearchMode(m: SearchMode) {
  localStorage.setItem(KEY, m);
  for (const f of subs) f();
}

export function useSearchMode(): [SearchMode, (m: SearchMode) => void] {
  const mode = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    read,
    () => "words" as SearchMode,
  );
  return [mode, setSearchMode];
}
