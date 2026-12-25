import { createListeners } from "./device";

/**
 * Who the Selection view (dock.ts) shows, and in which of its two places. The planner's own things (a task, a day, the
 * issues) and views with details of their own (Dates, Routine, Today's time range) claim it; the view that has it
 * draws there (selection-slot.tsx).
 */
export type Owner = "task" | "day" | "issues" | "dates" | "routine" | "time-range" | "week-range" | "events-list" | "markers-list" | "routines-list" | "archived-list" | "event";
/** Two places details can land: Selection, and the Time range tab (a range stays while you open a task from it). */
export type Place = "selection" | "range";
export const placeOf = (owner: Owner): Place => (owner === "time-range" || owner === "week-range" ? "range" : "selection");

const NOBODY: Record<Place, Owner | null> = { selection: null, range: null };
let owners = NOBODY;
const { subscribe, changed } = createListeners();
export const onSelectionOwner = subscribe;
let shower: ((place: Place) => void) | null = null;
let hider: ((place: Place) => void) | null = null;
const own = (place: Place, owner: Owner | null) => {
  owners = { ...owners, [place]: owner };
  changed();
};

/** Something to show: it becomes the owner of its place, and that view comes into sight. */
export function claimSelection(owner: Owner) {
  const place = placeOf(owner);
  if (owners[place] !== owner) own(place, owner);
  shower?.(place);
}
/** A place shows nothing (Esc, closing what it showed): only if `owner` still has it. */
export function releaseSelection(owner?: Owner) {
  const place = owner ? placeOf(owner) : "selection";
  if (owner && owners[place] !== owner) return;
  if (owners[place] === null) return;
  own(place, null);
  hider?.(place);
}
/** The planner: how to bring a place's view into sight, and what to do when it empties. */
export const onClaimSelection = (show: ((place: Place) => void) | null, hide: ((place: Place) => void) | null = null) => {
  shower = show;
  hider = hide;
};
export const selectionOwner = (place: Place = "selection") => owners[place];

/** For tests. */
export const resetSelectionOwner = () => {
  owners = NOBODY;
  shower = null;
  hider = null;
};
