/**
 * The page's areas (keyboard first): the header, the view, its sidebar and details, the task
 * panel, each marked `data-area`. F6 / Shift+F6 (keymap: "Next area", "Previous area") move focus
 * between the visible ones in page order, back to where it was in each.
 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const lastIn = new WeakMap<Element, HTMLElement>();

const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** The visible areas, in page order. */
export const areas = () => [...document.querySelectorAll<HTMLElement>("[data-area]")].filter(visible);

/** The innermost area holding this element. */
export const areaOf = (el: Element | null) => (el?.closest("[data-area]") as HTMLElement | null) ?? null;

export function cycleArea(dir: 1 | -1) {
  const list = areas();
  if (!list.length) return;
  const here = areaOf(document.activeElement);
  if (here && document.activeElement instanceof HTMLElement) lastIn.set(here, document.activeElement);
  const i = here ? list.indexOf(here) : -1;
  const next = list[(i + dir + list.length) % list.length] ?? list[0];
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
