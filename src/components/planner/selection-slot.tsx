"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createListeners } from "@/logic/device";
import { onSelectionOwner, placeOf, resetSelectionOwner, selectionOwner, type Owner, type Place } from "@/logic/selection-owner";

/**
 * Where the Selection view (dock.ts) draws what its owner shows (logic/selection-owner.ts): a view keeps its state and
 * renders its details into the Selection view through a portal (`InSelection`). With no Selection view open, details
 * show where they always did, in the view.
 */
type Targets = Record<Place, HTMLElement | null>;
const NOWHERE: Targets = { selection: null, range: null };
let targets = NOWHERE;
const { subscribe, changed } = createListeners();
const get = () => targets;
const put = (place: Place, el: HTMLElement | null) => {
  targets = { ...targets, [place]: el };
  changed();
};

export function useSelectionOwner(place: Place = "selection") {
  const get = () => selectionOwner(place);
  return useSyncExternalStore(onSelectionOwner, get, get);
}
/** Whether details go to a view of their own (one is open) rather than into the view they belong to. */
export function useInSelection(place: Place = "selection") {
  return !!useSyncExternalStore(subscribe, get, get)[place];
}

/** True in a view the dock keeps mounted but asleep (another layout is showing): dock.tsx. */
export const Asleep = createContext(false);

/** In the Selection and Time range views: where views' details land. */
export function SelectionTarget({ place = "selection" }: { place?: Place }) {
  return (
    <div
      ref={(el) => {
        if (el && targets[place] !== el) put(place, el);
        return () => {
          if (targets[place] === el) put(place, null);
        };
      }}
      data-selection-target={place}
      className="contents"
    />
  );
}

/** A view's details: in their own view when it owns it, inline when there's none. */
export function InSelection({ owner, children }: { owner: Owner; children: ReactNode }) {
  const place = placeOf(owner);
  const target = useSyncExternalStore(subscribe, get, get)[place];
  const has = useSelectionOwner(place);
  // a view of a layout that isn't showing keeps its details to itself (it's out of the page)
  if (useContext(Asleep)) return null;
  if (!target) return <>{children}</>;
  return has === owner ? createPortal(children, target) : null;
}

/** For tests. */
export const resetSelectionSlot = () => {
  targets = NOWHERE;
  resetSelectionOwner();
};
