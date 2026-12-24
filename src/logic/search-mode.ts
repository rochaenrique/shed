import type { SearchMode } from "@/core/task-query";
import { createListeners, kept } from "./device";

/**
 * How task searches read their words, the same in every search: "words"
 * (any order, close spellings; the default) or "exact" (the text as typed).
 * Remembered in this browser.
 */
const KEY = "shed.searchMode";
const { subscribe, changed } = createListeners();
export const onSearchModeChange = subscribe;
export const searchMode = (): SearchMode => (kept.get(KEY) === "exact" ? "exact" : "words");

export function setSearchMode(m: SearchMode) {
  kept.set(KEY, m);
  changed();
}
