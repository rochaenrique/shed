"use client";

import { leftRisks, onLeftRisks } from "@/logic/behind";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ISODate } from "@/core/dates";
import "@/lib/device";
import { backlogLooked, onBacklogLooked, setBacklogLooked } from "@/logic/backlog-looked";
import { datesShape, onDatesShapeChange } from "@/logic/calendar-shape";
import { keymapNow, keymapVersion, onKeymapChange } from "@/logic/keymap";
import { listSort, onListSort } from "@/logic/list-day";
import { emptySections, onEmptySections } from "@/logic/review-empty";
import { foldedParts, onFoldedParts } from "@/logic/review-parts";
import { onReviewTogetherChange, reviewTogether } from "@/logic/review-together";
import { hiddenCategories, onHiddenCategoriesChange } from "@/logic/routine-filter";
import { onSearchModeChange, searchMode, setSearchMode } from "@/logic/search-mode";
import { onSelectionChange, pickedRow, selectedTask, selection, type Selection } from "@/logic/selection";
import { numberDay, numberLeft, SEE, smallWindowSee, type Switch } from "@/logic/switches";

/**
 * The logic's stores (src/logic) for React: each hook only listens and reads. The last argument is what the prerendered
 * page shows, before the device is known. Layouts, the tree and the marks have files of their own (use-layouts.ts,
 * use-tree-state.ts, block-marks.ts).
 */
const NONE: Selection = { current: null, ids: [], anchor: null };
const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

export const useSelectedTask = () => useSyncExternalStore(onSelectionChange, selectedTask, () => null);
/** The whole selection; a new object on every change. */
export const useSelection = () => useSyncExternalStore(onSelectionChange, selection, () => NONE);
export const usePickedRow = () => useSyncExternalStore(onSelectionChange, pickedRow, () => null);

/** A setting of this device, kept current (logic/switches.ts). */
export const useSwitch = (s: Switch) => useSyncExternalStore(s.subscribe, s.on, () => s.usual);
/** What the timer's large number is (logic/now-on.ts). */
export const useShown = () => ({ left: useSwitch(numberLeft), day: useSwitch(numberDay) });
/** How see-through the desktop's small window is (logic/switches.ts). */
export const useSmallWindowSee = () => useSyncExternalStore(smallWindowSee.subscribe, smallWindowSee.get, () => SEE.usual);
/** The deadlines at risk you left for today (logic/behind.ts). */
export const useLeftRisks = () => useSyncExternalStore(onLeftRisks, leftRisks, leftRisks);
/** How a List day is sorted (logic/list-day.ts). */
export const useListSort = () => useSyncExternalStore(onListSort, listSort, () => "best" as const);
export const useReviewTogether = () => useSyncExternalStore(onReviewTogetherChange, reviewTogether, () => false);
export const useEmptySections = () => useSyncExternalStore(onEmptySections, emptySections, emptySections);
/** Review's folded parts, as one text (logic/review-parts.ts). */
export const useFoldedParts = () => useSyncExternalStore(onFoldedParts, foldedParts, () => "");
export const useDatesShape = () => useSyncExternalStore(onDatesShapeChange, datesShape, () => "month" as const);
export const useHiddenCategories = () => useSyncExternalStore(onHiddenCategoriesChange, hiddenCategories, () => NOTHING_HIDDEN);
export const useSearchMode = () => [useSyncExternalStore(onSearchModeChange, searchMode, () => "words" as const), setSearchMode] as const;

export const useBacklogLooked = (planId?: string) => useSyncExternalStore(onBacklogLooked, () => backlogLooked(planId), () => undefined);
/** A list of the backlog is on screen (`showing`): it is looked at. */
export function useLooksAtBacklog(planId: string | undefined, showing: boolean, today: ISODate) {
  useEffect(() => {
    if (showing) setBacklogLooked(planId, today);
  }, [planId, showing, today]);
}

/** The keys for rendering: a new object on every change (logic/keymap.ts, keymapNow). */
export function useKeymap() {
  const v = useSyncExternalStore(onKeymapChange, keymapVersion, () => 0);
  return useMemo(() => keymapNow(v), [v]);
}
