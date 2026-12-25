import { activate, focused, isPin, openView, panelOf, pinOf, shown, split, type ViewId } from "./dock";
import { changeLayout, chooseLayout, currentLayout, hasLayout, layoutWith } from "./layouts";
import type { Place } from "./selection-owner";

/** Bringing a view into sight, in the layout showing or the one it's from (dock.ts, layouts.ts). */

/** Show a view: where it is in this layout, else in the layout it's from. Selection, when missing, opens beside the focused panel. */
export function showView(v: ViewId) {
  if (!panelOf(currentLayout(), v)) {
    if (v === "selection") return changeLayout((l) => split(l, focused(l).id, "right", "selection"));
    const home = isPin(v) ? null : layoutWith(v);
    if (home) chooseLayout(home);
  }
  changeLayout((l) => openView(l, v));
}

/** the old modes: the starting layout of that name while you have it, else the mode's main view wherever it is */
const MODE_VIEW = { today: "today", plan: "tasks", schedule: "calendar", review: "review" } as const;
export type Mode = keyof typeof MODE_VIEW;
export function showMode(m: Mode) {
  const id = m === "schedule" ? "setup" : m;
  if (hasLayout(id)) chooseLayout(id);
  else showView(MODE_VIEW[m]);
}

/** Pomodoro where it is in this layout, else as a tab beside Selection: starting one doesn't leave the layout */
export const showPomodoro = () => changeLayout((l) => openView(l, "pomodoro", panelOf(l, "selection")?.id));

/** Selection showing: its tab picked where it is (focus stays put), or opened beside the focused panel. `narrow`: one panel at a time, so it takes the focus */
export function ensureSelection(place: Place, narrow: boolean) {
  if (place === "range") {
    // beside Selection, reused when it's already there
    const sel = panelOf(currentLayout(), "selection");
    if (!panelOf(currentLayout(), "range") && !sel) return changeLayout((l) => split(l, focused(l).id, "right", "range"));
    return changeLayout((l) => {
      const there = panelOf(l, "range");
      if (there) return there.active === "range" ? l : { ...activate(l, there.id, "range"), focus: narrow ? there.id : l.focus };
      const at = panelOf(l, "selection")!;
      return { ...openView(l, "range", at.id), focus: narrow ? at.id : l.focus };
    });
  }
  if (!panelOf(currentLayout(), "selection")) return showView("selection");
  changeLayout((l) => {
    const p = panelOf(l, "selection")!;
    return p.active === "selection" ? l : { ...activate(l, p.id, "selection"), focus: narrow ? p.id : l.focus };
  });
}

/** A pinned copy of Selection on a task: below Selection, until its tab closes. */
export function showPin(workId: string) {
  const v = pinOf(workId);
  changeLayout((l) => {
    if (panelOf(l, v)) return openView(l, v);
    const sel = panelOf(l, "selection");
    return sel ? split(l, sel.id, "down", v) : openView(l, v);
  });
}

/** The views showing, the focused panel's first. */
export function showing(): ViewId[] {
  const l = currentLayout();
  const first = focused(l).active;
  return first ? [first, ...shown(l)] : shown(l);
}
/** Whether any of these shows. */
export const shows = (...views: ViewId[]) => shown(currentLayout()).some((v) => views.includes(v));
