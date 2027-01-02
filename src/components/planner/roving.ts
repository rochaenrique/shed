"use client";

import { areas } from "./areas";
import { listStep } from "@/logic/lister";
import { useEffect, type RefObject } from "react";
import { actionOf } from "@/logic/keymap";

/**
 * Button groups as one Tab stop each (keyboard first: "the task panel's buttons are many Tab
 * stops"): inside a radiogroup, a toolbar or an element marked `data-roving`, Tab reaches one
 * button (the checked one, else the one used last, else the first) and the arrows, Home and End
 * move between them. In a radiogroup an arrow also picks, as radio buttons do; elsewhere Space
 * or Enter presses the button.
 */

const GROUPS = '[role="radiogroup"],[role="toolbar"],[data-roving]';
const ITEMS = 'button:not([disabled]),[role="radio"]:not([aria-disabled="true"])';

function itemsOf(g: Element): HTMLElement[] {
  return [...g.querySelectorAll<HTMLElement>(ITEMS)].filter((el) => el.closest(GROUPS) === g);
}

function settle(root: HTMLElement) {
  for (const g of root.querySelectorAll(GROUPS)) {
    const items = itemsOf(g);
    if (!items.length) continue;
    const active =
      items.find((i) => i === document.activeElement) ??
      items.find((i) => i.getAttribute("aria-checked") === "true") ??
      items.find((i) => i.dataset.rovingLast === "1") ??
      items[0];
    for (const i of items) {
      i.tabIndex = i === active ? 0 : -1;
      if (i !== active) delete i.dataset.rovingLast;
    }
    active.dataset.rovingLast = "1";
  }
}

/** Keeps one Tab stop per group under `ref` after every render and whenever focus moves inside it. */
export function useRoving(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (ref.current) settle(ref.current);
  });
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const onFocus = () => settle(root);
    root.addEventListener("focusin", onFocus);
    return () => root.removeEventListener("focusin", onFocus);
  }, [ref]);
}

/**
 * A moving key in a group of buttons: left and right (first, last) go between its buttons; up and down too
 * when the next one is on another line (a column of options), else they leave the group, as anywhere else.
 * Moving onto a radio picks it, as radio buttons do. Whether it moved.
 */
function inGroup(e: KeyboardEvent, a: string, g: Element, t: HTMLElement): boolean {
  const items = itemsOf(g);
  const i = items.indexOf(t);
  if (i < 0) return false;
  let n: number;
  if (a === "list-first" || a === "list-last") n = a === "list-first" ? 0 : items.length - 1;
  else if (a === "list-collapse" || a === "list-expand") n = (i + (a === "list-collapse" ? -1 : 1) + items.length) % items.length;
  else if (a === "list-down" || a === "list-up") {
    const j = i + (a === "list-up" ? -1 : 1);
    const next = items[j];
    if (!next) return false;
    const r = next.getBoundingClientRect();
    const here = t.getBoundingClientRect();
    if (Math.abs(r.top - here.top) < Math.max(4, here.height / 2)) return false;
    n = j;
  } else return false;
  for (const x of items) {
    x.tabIndex = -1;
    delete x.dataset.rovingLast;
  }
  items[n].tabIndex = 0;
  items[n].dataset.rovingLast = "1";
  items[n].focus();
  if (g.getAttribute("role") === "radiogroup" && items[n].getAttribute("role") === "radio") items[n].click();
  e.preventDefault();
  return true;
}

/** The moving keys (keymap.ts: Next row, Left…) inside a group; put it on the element holding the groups. */
export function rovingKey(e: React.KeyboardEvent) {
  const a = actionOf(e.nativeEvent, "list");
  const t = e.target as HTMLElement;
  const g = t.closest(GROUPS);
  if (!a || !g || !e.currentTarget.contains(g)) return;
  if (inGroup(e.nativeEvent, a, g, t)) e.stopPropagation();
}

// ---- lists: the same arrows everywhere (Today's agenda, Review's sections, Schedule's lists)

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"]), input:not([disabled]), select, textarea';
function focusables(row: Element): HTMLElement[] {
  return [...(row.matches(FOCUSABLE) ? [row as HTMLElement] : []), ...row.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

/**
 * The moving keys (keymap.ts's "list" scope: Next row, Previous row, Left, Right, First, Last, a page) work the
 * same everywhere, so nothing needs Tab to get around (the user's rule, 14 Dec 2026):
 *
 * - In an element marked `data-keylist`, each child is a row: up and down (first, last, a page) move between
 *   rows, onto the same button when it has one (Plan it → Plan it), else its first; left and right move
 *   between the row's buttons.
 * - From elsewhere in a panel (a header's buttons, Focus's card, the panel itself after F6), next row and a page
 *   down enter the panel's next list below, at its row marked `data-keylist-start` (Today's agenda: what's on
 *   now), else its first; previous row and a page up enter the list above at its last.
 * - With no list that way, a move goes to the nearest thing to press in that direction (the button below, the
 *   one to the right), in the same panel.
 * - Inside an element marked `data-keylist-flow` (Review's tiles, in two columns) up and down go in the page's order
 *   instead, so the end of the first column leads to the top of the second.
 * - With nothing focused (a click on a panel's empty space), a move starts in the focused panel.
 *
 * Text boxes keep their keys; keys a view used first (calendar, grids, menus, the outline) aren't taken.
 */
export function useKeylists() {
  useEffect(() => {
    window.addEventListener("keydown", keylistKey);
    return () => window.removeEventListener("keydown", keylistKey);
  }, []);
}

/** One key of it. For a list in a dialog, on the list: the dialog keeps the arrows from reaching the window. */
export function keylistKey(e: KeyboardEvent) {
  if (e.defaultPrevented) return;
  const a = actionOf(e, "list");
  const dir = DIRS[a ?? ""];
  if (!dir) return;
  let t = e.target as HTMLElement | null;
  if (!t) return;
  // nothing focused: the focused panel, as if F6 had gone there
  if (t === document.body || t === document.documentElement) {
    const panel = document.querySelector<HTMLElement>("[data-panel][data-focused]") ?? areas()[0];
    if (!panel) return;
    t = panel;
  }
  if (t.closest("input, textarea, select, [contenteditable='true']")) return;
  // a widget with arrows of its own (a menu, a slider, a grid…); from tabs, only up and down leave
  if (t.closest(OWN_ARROWS) || (t.closest('[role="tablist"]') && (dir === "left" || dir === "right"))) return;
  const g = t.closest(GROUPS);
  if (g && inGroup(e, a!, g, t)) return;
  const list = t.closest<HTMLElement>("[data-keylist]");
  const done = list && t !== list ? inList(e, a!, list, t) : enter(e, a!, t);
  if (!done && dir !== "first" && dir !== "last" && !inFlow(e, t, dir)) nearest(e, t, dir);
}

type Dir = "down" | "up" | "left" | "right" | "first" | "last";
const DIRS: Record<string, Dir> = {
  "list-down": "down",
  "list-page-down": "down",
  "list-up": "up",
  "list-page-up": "up",
  "list-collapse": "left",
  "list-expand": "right",
  "list-first": "first",
  "list-last": "last",
};
const OWN_ARROWS = '[role="menu"], [role="menubar"], [role="listbox"], [role="slider"], [role="grid"], [role="tree"], [role="separator"], [data-own-arrows]';

/** A list's rows: its children with something to press besides margin controls (an aside alone isn't a row). */
const rowsOf = (list: Element) => [...list.children].filter((r) => focusables(r).some((x) => !isAside(x)));
const shown = (el: HTMLElement) => el.getClientRects().length > 0;

function go(e: KeyboardEvent, el: HTMLElement) {
  e.preventDefault();
  el.focus();
  el.scrollIntoView({ block: "nearest" });
}

/** A move inside a list: rows up and down, the row's buttons left and right. */
function inList(e: KeyboardEvent, a: string, list: HTMLElement, t: HTMLElement): boolean {
  const rows = rowsOf(list);
  const row = rows.find((r) => r.contains(t));
  if (!row) return false;
  const here = focusables(row).filter(shown);
  const col = here.indexOf(t);
  if (a === "list-collapse" || a === "list-expand") {
    const next = here[col + (a === "list-collapse" ? -1 : 1)];
    if (col < 0 || !next) return false;
    go(e, next);
    return true;
  }
  const to = listStep(a, rows.indexOf(row), rows.length);
  if (to === null) return false;
  // past the first or last row: leave the list (below it, above it)
  if (to === rows.indexOf(row) && (a === "list-down" || a === "list-up")) return false;
  const there = focusables(rows[to]).filter(shown);
  // the same column (Plan it → Plan it); from a row's aside (a select box in the margin) the next row's aside
  let el: HTMLElement | undefined;
  if (isAside(t)) el = there.find(isAside) ?? main(there);
  else {
    const cols = there.filter((x) => !isAside(x));
    el = cols[Math.max(0, Math.min(here.filter((x) => !isAside(x)).indexOf(t), cols.length - 1))];
  }
  el ??= there[0];
  if (!el) return false;
  go(e, el);
  return true;
}

/** A row's controls in its margin (shown on hover): reached with Left, never landed on by a move from elsewhere. */
const isAside = (el: HTMLElement) => !!el.closest("[data-keylist-aside]");
const main = (els: HTMLElement[]) => els.find((x) => !isAside(x));

/** Into a list of the panel from outside it (see useKeylists). */
function enter(e: KeyboardEvent, a: string, t: HTMLElement): boolean {
  const down = a === "list-down" || a === "list-page-down";
  if (!down && a !== "list-up" && a !== "list-page-up") return false;
  const area = t.closest<HTMLElement>("[data-area]");
  if (!area) return false;
  const lists = [...area.querySelectorAll<HTMLElement>("[data-keylist]")].filter((l) => l.closest("[data-area]") === area && shown(l) && rowsOf(l).length > 0 && !l.contains(t));
  // the panel itself (F6 found nothing to focus in it) holds every list: they're all below
  const below = (l: HTMLElement) => t === area || !!(t.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING);
  const list = down ? lists.find(below) : lists.filter((l) => !below(l)).pop();
  if (!list) return false;
  // a nearer button on the way (Focus's Done above its list) comes first
  const rows = rowsOf(list);
  const row = down ? (rows.find((r) => r.matches("[data-keylist-start]") || r.querySelector("[data-keylist-start]")) ?? rows[0]) : rows[rows.length - 1];
  const el = main(focusables(row).filter(shown)) ?? focusables(row)[0];
  if (!el) return false;
  const between = t !== area && candidates(area, t).some((c) => (down ? after(t, c) && after(c, list) : after(list, c) && after(c, t)) && !list.contains(c));
  if (between) return false;
  go(e, el);
  return true;
}

/** Up or down in the page's order, past what is on the same line of the same box and past text boxes, which would keep the keys; from the first or the last, out of it (`nearest`). */
function inFlow(e: KeyboardEvent, t: HTMLElement, dir: Dir): boolean {
  const flow = t.closest("[data-keylist-flow]");
  if (!flow || (dir !== "down" && dir !== "up")) return false;
  const box = (el: Element) => el.closest("section, header");
  const rowOf = (el: Element) => {
    const list = el.closest("[data-keylist]");
    return list && rowsOf(list).find((r) => r.contains(el));
  };
  // a list's row is left whole, also when its buttons are on a second line
  const mine = rowOf(t);
  const from = t.getBoundingClientRect();
  const beside = (c: HTMLElement) => {
    const r = c.getBoundingClientRect();
    return box(c) === box(t) && r.height > 0 && Math.abs(r.top + r.height / 2 - from.top - from.height / 2) < Math.max(from.height, r.height) / 2;
  };
  const all = candidates(t.closest<HTMLElement>("[data-area]"), t).filter((c) => flow.contains(c) && !mine?.contains(c) && !c.matches("input, textarea, select") && !beside(c));
  const next = dir === "down" ? all.find((c) => after(t, c)) : all.filter((c) => after(c, t)).pop();
  if (!next) return false;
  // up, into a list's last row: its first button, as anywhere else
  const row = rowOf(next);
  go(e, (row && main(focusables(row).filter(shown))) ?? next);
  return true;
}

/** `b` comes after `a` in the page. */
const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/** Everything to press in the panel (or the page, outside panels), shown and reachable. */
function candidates(area: HTMLElement | null, t: HTMLElement): HTMLElement[] {
  const root = area ?? document.body;
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el !== t && shown(el) && !isAside(el) && !el.closest("[inert], [aria-hidden='true']") && (!area || el.closest("[data-area]") === area));
}

/**
 * The nearest thing to press in a direction, on the page as it's laid out: down, the closest line below
 * (and on it, the one most in line); right, the closest on the same line to the right. Without a layout
 * (nothing measured) the order of the page: the next or the one before.
 */
function nearest(e: KeyboardEvent, t: HTMLElement, dir: "down" | "up" | "left" | "right") {
  const area = t.closest<HTMLElement>("[data-area]");
  const all = candidates(area, t);
  if (!all.length) return;
  const from = t === area ? null : t.getBoundingClientRect();
  if (!from || (from.width === 0 && from.height === 0)) {
    // the panel itself (its content first, not its tabs), or nothing laid out: page order
    const next = t === area ? (all.find((c) => !c.closest("[data-strip]")) ?? all[0]) : dir === "down" || dir === "right" ? all.find((c) => after(t, c)) : all.filter((c) => after(c, t)).pop();
    if (next) go(e, next);
    return;
  }
  const cy = (r: DOMRect) => r.top + r.height / 2;
  let best: HTMLElement | null = null;
  let score = Infinity;
  for (const c of all) {
    const r = c.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    let s: number;
    if (dir === "down" || dir === "up") {
      const gap = dir === "down" ? r.top - from.bottom : from.top - r.bottom;
      // on a line below (or above): its distance first, then how far to the side (none where they overlap: a
      // wide row reaches every button over it), then the leftmost, as one reads
      if (gap < -Math.min(from.height, r.height) / 2) continue;
      const side = Math.max(0, r.left - from.right, from.left - r.right);
      s = Math.max(0, gap) * 1e6 + side * 1e3 + r.left;
    } else {
      const gap = dir === "right" ? r.left - from.right : from.left - r.right;
      // on the same line only
      if (gap < -2 || Math.abs(cy(r) - cy(from)) > Math.max(from.height, r.height) / 2) continue;
      s = gap;
    }
    if (s < score) {
      score = s;
      best = c;
    }
  }
  if (best) go(e, best);
}
