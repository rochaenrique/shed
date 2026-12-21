"use client";

import { useSyncExternalStore } from "react";

/**
 * The Calendar view's two modes: "week" (the routine's week grid: what repeats) and "dates" (every day as it
 * falls), and Dates' own two ways of showing them: "month" (days) and "week" (one week at clock times). Kept
 * per device (localStorage), as a store outside React so the palette's commands can set them.
 */
export type CalendarMode = "week" | "dates";
export type DatesShape = "month" | "week";

const MODE_KEY = "shed.calendar-mode";

let mode: CalendarMode | null = null;
let shape: DatesShape = "month";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const stored = () => (typeof window === "undefined" ? null : localStorage.getItem(MODE_KEY));

export const hasStoredCalendarMode = () => stored() !== null;
export const calendarMode = (): CalendarMode => (mode ??= stored() === "week" ? "week" : "dates");
export function setCalendarMode(m: CalendarMode) {
  if (calendarMode() === m && hasStoredCalendarMode()) return;
  mode = m;
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    // full or blocked: kept for this visit
  }
  emit();
}
export const useCalendarMode = () => useSyncExternalStore(subscribe, calendarMode, () => "dates" as const);

export const datesShape = () => shape;
export function setDatesShape(s: DatesShape) {
  if (shape === s) return;
  shape = s;
  emit();
}
export const useDatesShape = () => useSyncExternalStore(subscribe, datesShape, () => "month" as const);

/** For tests: forget what was read. */
export function resetCalendarModeForTest() {
  mode = null;
  shape = "month";
}
