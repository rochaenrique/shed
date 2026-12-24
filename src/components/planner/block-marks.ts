"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Marks } from "@/core/block-marks";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { lastPicked, markFrom, markGo, marksIn, markTarget, onMarksChange, type MarkGo } from "@/logic/marks";

/** "Show every block of a task" (logic/marks.ts) as the views draw it: how a marked block looks, and going to one. */

/** How a marked block looks, everywhere: the one colour nothing else uses (sky is the selection and time ranges, violet reminders and markers). */
export const MARKED = "z-[1] outline-2 outline-offset-1 outline-solid outline-fuchsia-400";
/** the same inside a box that cuts what sticks out of it */
export const MARKED_INSIDE = "outline-2 -outline-offset-2 outline-solid outline-fuchsia-400";
/** What isn't marked, as Find fades what doesn't match; the selected one stays readable */
export const FADED = "opacity-15";
export const FADED_SELECTED = "opacity-50";

export const useMarkTarget = () => useSyncExternalStore(onMarksChange, markTarget, () => null);
export const useMarkFrom = () => useSyncExternalStore(onMarksChange, markFrom, () => null);
/** the block next / previous go on from, for the bar */
export const usePickedBlock = () => useSyncExternalStore(onMarksChange, lastPicked, () => null);

/** The marked blocks of the plan a view shows; null while nothing is marked (then nothing is worked out). */
export function useMarks(inputs: PlanInput, sched: Schedule | null): Marks | null {
  return marksIn(inputs, sched, useMarkTarget());
}

/** Runs once for each block next / previous go to; a view opened later goes to the last one. */
export function useMarkGo(on: (go: MarkGo) => void) {
  const go = useSyncExternalStore(onMarksChange, markGo, () => null);
  const latest = useRef(on);
  useEffect(() => {
    latest.current = on;
  });
  const done = useRef(0);
  useEffect(() => {
    if (!go || done.current === go.n) return;
    done.current = go.n;
    latest.current(go);
  }, [go]);
}

/**
 * Scrolls a block that is about to be drawn into sight, and gives it the keys when they are in this view or nowhere
 * (not when they are on the bar, in another panel or in a text box).
 */
export function showBlock(root: HTMLElement | null, find: () => HTMLElement | null | undefined, tries = 20) {
  const el = find();
  if (!el) {
    if (tries > 0) requestAnimationFrame(() => showBlock(root, find, tries - 1));
    return;
  }
  // a selected task's own scroll (use-show-selected.ts) comes first
  requestAnimationFrame(() => {
    const now = find() ?? el;
    now.scrollIntoView({ block: "nearest", inline: "nearest" });
    const active = document.activeElement;
    if (active === document.body || (active && (root?.contains(active) || active.matches("[data-panel]")) && !active.matches("input, textarea, [contenteditable]"))) {
      if (active !== document.body || !document.querySelector("[data-panel]") || root?.closest("[data-panel][data-focused]")) (now.matches("[tabindex]") ? now : now.querySelector<HTMLElement>("button:not([data-keylist-aside] button)"))?.focus({ preventScroll: true });
    }
  });
}
