"use client";

import { useSyncExternalStore } from "react";
import "@/lib/device";
import type { Layout } from "@/logic/dock";
import { chosenIn, currentLayout, currentLayoutId, layoutsNow, layoutsShown, onLayoutsChange, warmViews } from "@/logic/layouts";

/** The window layouts (logic/layouts.ts) for React. */
export function useLayouts() {
  return layoutsShown(useSyncExternalStore(onLayoutsChange, layoutsNow, layoutsNow));
}

/**
 * One fact about the layouts (which is chosen, what the focused panel shows...) for a component that needs that
 * alone: it renders again only when the fact changes, not on every switch. `pick` returns a string, number,
 * boolean or null (compared as such).
 */
export function useLayoutFact<T extends string | number | boolean | null>(pick: (id: string, layout: Layout) => T): T {
  const read = () => pick(currentLayoutId(), currentLayout());
  return useSyncExternalStore(onLayoutsChange, read, read);
}

/** The window's panels for the current layout (dock.tsx), subscribed here so the planner itself needn't render again on a switch. */
export function useCurrentLayout() {
  return chosenIn(useSyncExternalStore(onLayoutsChange, layoutsNow, layoutsNow));
}

/** The views to have ready asleep, as a key (dock.tsx's `warm`). */
export const useWarmViews = () => useSyncExternalStore(onLayoutsChange, warmViews, warmViews);
