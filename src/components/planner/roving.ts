"use client";

import { listStep } from "./lister";
import { useEffect, type RefObject } from "react";
import { actionOf } from "./keymap";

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

/** The arrows inside a group; put it on the element holding the groups. */
export function rovingKey(e: React.KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const k = e.key;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(k)) return;
  const t = e.target as HTMLElement;
  const g = t.closest(GROUPS);
  if (!g || !e.currentTarget.contains(g)) return;
  const items = itemsOf(g);
  const i = items.indexOf(t);
  if (i < 0) return;
  const n = k === "Home" ? 0 : k === "End" ? items.length - 1 : (i + (k === "ArrowLeft" || k === "ArrowUp" ? -1 : 1) + items.length) % items.length;
  for (const x of items) {
    x.tabIndex = -1;
    delete x.dataset.rovingLast;
  }
  items[n].tabIndex = 0;
  items[n].dataset.rovingLast = "1";
  items[n].focus();
  if (g.getAttribute("role") === "radiogroup" && items[n].getAttribute("role") === "radio") items[n].click();
  e.preventDefault();
  e.stopPropagation();
}

// ---- lists: the same arrows everywhere (Today's agenda, Review's sections, Schedule's lists)

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"]), input:not([disabled]), select, textarea';
function focusables(row: Element): HTMLElement[] {
  return [...(row.matches(FOCUSABLE) ? [row as HTMLElement] : []), ...row.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

/**
 * In an element marked `data-keylist`, each child is a row, and the list keys (lister.ts, the same
 * in every list: next, previous, first, last, a page) move focus between rows, onto the same button
 * when it has one (Plan it → Plan it), else its first. Enter does what the focused button does. Text
 * boxes keep their keys; keys a view used first (calendar, grids) aren't taken.
 */
export function useKeylists() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (!t || t.closest("input, textarea, select, [contenteditable='true']")) return;
      const list = t.closest<HTMLElement>("[data-keylist]");
      if (!list) return;
      const rows = [...list.children].filter((r) => focusables(r).length > 0);
      const row = rows.find((r) => r.contains(t));
      if (!row) return;
      const to = listStep(actionOf(e, "list"), rows.indexOf(row), rows.length);
      if (to === null) return;
      e.preventDefault();
      const next = rows[to];
      const col = focusables(row).indexOf(t);
      const there = focusables(next);
      const el = there[Math.max(0, Math.min(col, there.length - 1))] ?? there[0];
      el.focus();
      el.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
