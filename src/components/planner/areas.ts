/**
 * The page's panels (keyboard first): the dock's panels and a view's own details, each marked
 * `data-area`. F6 / Shift+F6 ("Next panel", "Previous panel") move focus between the visible ones
 * in page order, back to where it was in each. The top bar is a panel of its own kind
 * (`data-area-special`): only "Go to the top bar" (F10) reaches it, never the cycle; from it the
 * cycle goes to the first or last panel. The status bar is no panel.
 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const lastIn = new WeakMap<Element, HTMLElement>();

const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** The visible areas, in page order. */
export const areas = () => [...document.querySelectorAll<HTMLElement>("[data-area]:not([data-area-special])")].filter(visible);

/** The innermost area holding this element. */
export const areaOf = (el: Element | null) => (el?.closest("[data-area]") as HTMLElement | null) ?? null;

export function cycleArea(dir: 1 | -1) {
  const list = areas();
  if (!list.length) return;
  const here = areaOf(document.activeElement);
  if (here && document.activeElement instanceof HTMLElement) lastIn.set(here, document.activeElement);
  const i = here ? list.indexOf(here) : -1;
  const next = i < 0 ? (dir === 1 ? list[0] : list[list.length - 1]) : list[(i + dir + list.length) % list.length];
  focusArea(next);
}

/** The top bar (a special panel): focus goes to it; from it, back to the panel it came from (F10 again). */
let cameFrom: HTMLElement | null = null;
export function focusTopBar() {
  const bar = document.querySelector<HTMLElement>("[data-area-special]");
  if (!bar || !visible(bar)) return;
  const here = areaOf(document.activeElement);
  if (here === bar) {
    if (document.activeElement instanceof HTMLElement) lastIn.set(bar, document.activeElement);
    const back = cameFrom && cameFrom.isConnected && visible(cameFrom) ? cameFrom : areas()[0];
    if (back) focusArea(back);
    return;
  }
  cameFrom = here;
  if (here && document.activeElement instanceof HTMLElement) lastIn.set(here, document.activeElement);
  focusArea(bar);
}

function focusArea(next: HTMLElement) {
  const back = lastIn.get(next);
  const target =
    back && back.isConnected && next.contains(back) && visible(back)
      ? back
      : ([...next.querySelectorAll<HTMLElement>(FOCUSABLE)].find((el) => visible(el) && areaOf(el) === next) ?? null);
  if (target) target.focus();
  else {
    next.tabIndex = -1;
    next.focus();
  }
  // a short ring around the area, so it's clear where focus went
  next.dataset.areaFlash = "";
  setTimeout(() => delete next.dataset.areaFlash, 700);
}
