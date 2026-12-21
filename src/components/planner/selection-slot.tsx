"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Who the Selection view (dock.ts) shows, and where. The planner's own things (a task, a day, the
 * issues) and views with details of their own (Dates, Routine, Today's time range) claim it; a view
 * keeps its state and renders its details into the Selection view through a portal (`InSelection`).
 * With no Selection view open, details show where they always did, in the view.
 */
export type Owner = "task" | "day" | "issues" | "dates" | "routine" | "time-range" | "week-range" | "events-list" | "markers-list" | "routines-list";
type State = { owner: Owner | null; target: HTMLElement | null };

let state: State = { owner: null, target: null };
const listeners = new Set<() => void>();
let shower: (() => void) | null = null;
const set = (s: State) => {
  state = s;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const get = () => state;

/** Something to show in Selection: it becomes the owner, and the Selection view comes into sight. */
export function claimSelection(owner: Owner) {
  if (state.owner !== owner) set({ ...state, owner });
  shower?.();
}
/** Selection shows nothing (Esc, closing what it showed): only if `owner` still has it. */
export function releaseSelection(owner?: Owner) {
  if (!owner || state.owner === owner) set({ ...state, owner: null });
}
/** The planner: how to bring the Selection view into sight. */
export const onClaimSelection = (fn: (() => void) | null) => void (shower = fn);
export const selectionOwner = () => state.owner;
export function useSelectionOwner() {
  return useSyncExternalStore(subscribe, get, get).owner;
}
/** Whether details go to the Selection view (one is open) rather than into their view. */
export function useInSelection() {
  return !!useSyncExternalStore(subscribe, get, get).target;
}

/** True in a view the dock keeps mounted but asleep (another layout is showing): dock.tsx. */
export const Asleep = createContext(false);

/** In the Selection view: where views' details land. */
export function SelectionTarget() {
  return (
    <div
      ref={(el) => {
        if (el && state.target !== el) set({ ...state, target: el });
        return () => {
          if (state.target === el) set({ ...state, target: null });
        };
      }}
      data-selection-target
      className="contents"
    />
  );
}

/** A view's details: in the Selection view when it owns it, inline when there's no Selection view. */
export function InSelection({ owner, children }: { owner: Owner; children: ReactNode }) {
  const s = useSyncExternalStore(subscribe, get, get);
  // a view of a layout that isn't showing keeps its details to itself (it's out of the page)
  if (useContext(Asleep)) return null;
  if (!s.target) return <>{children}</>;
  return s.owner === owner ? createPortal(children, s.target) : null;
}

/** For tests. */
export const resetSelectionSlot = () => {
  state = { owner: null, target: null };
  shower = null;
};
