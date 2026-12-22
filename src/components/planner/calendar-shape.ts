"use client";

import { useSyncExternalStore } from "react";

/**
 * How the Calendar shows the dates: "month" (days) or "week" (one week at clock times). A store outside React,
 * so the palette's commands can set it.
 */
export type DatesShape = "month" | "week";

let shape: DatesShape = "month";
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export const datesShape = () => shape;
export function setDatesShape(s: DatesShape) {
  if (shape === s) return;
  shape = s;
  listeners.forEach((f) => f());
}
export const useDatesShape = () => useSyncExternalStore(subscribe, datesShape, () => "month" as const);
