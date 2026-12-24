"use client";

import { useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import "@/lib/device";
import { collapsedIds, onTreeChange, saveCollapsed, showDoneIn } from "@/logic/tree";

/** Whether done items show in a plan's tree and graph; off until turned on (a view without a plan id has one setting of its own). */
export function useShowDone(planId: string | undefined): boolean {
  return useSyncExternalStore(
    onTreeChange,
    () => showDoneIn(planId ?? ""),
    () => false,
  );
}

/**
 * The folded groups of a tree, as state that is remembered for the plan: it comes back as it was left when the
 * view is left and returned to, and after a restart. Without a plan id it is plain state. A different plan
 * brings its own.
 */
export function usePersistedCollapsed(planId: string | undefined): [Set<string>, Dispatch<SetStateAction<Set<string>>>] {
  const [folded, setFolded] = useState(() => new Set(planId ? collapsedIds(planId) : []));
  const [seen, setSeen] = useState(planId);
  // another tree of the same plan (the palette's) folded something: follow it
  const stored = useSyncExternalStore(
    onTreeChange,
    () => (planId ? [...collapsedIds(planId)].sort().join("\n") : ""),
    () => "",
  );
  const [seenStored, setSeenStored] = useState(stored);
  if (planId !== seen) {
    setSeen(planId);
    setSeenStored(stored);
    setFolded(new Set(planId ? collapsedIds(planId) : []));
  } else if (stored !== seenStored) {
    setSeenStored(stored);
    if (planId && [...folded].sort().join("\n") !== stored) setFolded(new Set(collapsedIds(planId)));
  }
  useEffect(() => {
    if (planId && seen === planId) saveCollapsed(planId, folded);
  }, [planId, seen, folded]);
  return [folded, setFolded];
}
