"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Who the Selection view (dock.ts) shows, and where. The planner's own things (a task, a day, the
 * issues) and views with details of their own (Dates, Routine, Today's time range) claim it; a view
 * keeps its state and renders its details into the Selection view through a portal (`InSelection`).
 * With no Selection view open, details show where they always did, in the view.
 */
export type Owner = "task" | "day" | "issues" | "dates" | "routine" | "time-range" | "week-range" | "events-list" | "markers-list" | "routines-list" | "archived-list" | "event";
/** Two places details can land: Selection, and the Time range tab (a range stays while you open a task from it). */
export type Place = "selection" | "range";
export const placeOf = (owner: Owner): Place => (owner === "time-range" || owner === "week-range" ? "range" : "selection");
type State = { owner: Record<Place, Owner | null>; target: Record<Place, HTMLElement | null> };

const EMPTY: State = { owner: { selection: null, range: null }, target: { selection: null, range: null } };
let state: State = EMPTY;
const listeners = new Set<() => void>();
let shower: ((place: Place) => void) | null = null;
let hider: ((place: Place) => void) | null = null;
const set = (s: State) => {
  state = s;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const get = () => state;
const own = (place: Place, owner: Owner | null) => set({ ...state, owner: { ...state.owner, [place]: owner } });

/** Something to show: it becomes the owner of its place, and that view comes into sight. */
export function claimSelection(owner: Owner) {
  const place = placeOf(owner);
  if (state.owner[place] !== owner) own(place, owner);
  shower?.(place);
}
/** A place shows nothing (Esc, closing what it showed): only if `owner` still has it. */
export function releaseSelection(owner?: Owner) {
  const place = owner ? placeOf(owner) : "selection";
  if (owner && state.owner[place] !== owner) return;
  if (state.owner[place] === null) return;
  own(place, null);
  hider?.(place);
}
/** The planner: how to bring a place's view into sight, and what to do when it empties. */
export const onClaimSelection = (show: ((place: Place) => void) | null, hide: ((place: Place) => void) | null = null) => {
  shower = show;
  hider = hide;
};
export const selectionOwner = (place: Place = "selection") => state.owner[place];
export function useSelectionOwner(place: Place = "selection") {
  return useSyncExternalStore(subscribe, get, get).owner[place];
}
/** Whether details go to a view of their own (one is open) rather than into the view they belong to. */
export function useInSelection(place: Place = "selection") {
  return !!useSyncExternalStore(subscribe, get, get).target[place];
}

/** True in a view the dock keeps mounted but asleep (another layout is showing): dock.tsx. */
export const Asleep = createContext(false);

/** In the Selection and Time range views: where views' details land. */
export function SelectionTarget({ place = "selection" }: { place?: Place }) {
  return (
    <div
      ref={(el) => {
        if (el && state.target[place] !== el) set({ ...state, target: { ...state.target, [place]: el } });
        return () => {
          if (state.target[place] === el) set({ ...state, target: { ...state.target, [place]: null } });
        };
      }}
      data-selection-target={place}
      className="contents"
    />
  );
}

/** A view's details: in their own view when it owns it, inline when there's none. */
export function InSelection({ owner, children }: { owner: Owner; children: ReactNode }) {
  const s = useSyncExternalStore(subscribe, get, get);
  // a view of a layout that isn't showing keeps its details to itself (it's out of the page)
  if (useContext(Asleep)) return null;
  const place = placeOf(owner);
  const target = s.target[place];
  if (!target) return <>{children}</>;
  return s.owner[place] === owner ? createPortal(children, target) : null;
}

/** For tests. */
export const resetSelectionSlot = () => {
  state = EMPTY;
  shower = null;
  hider = null;
};
