"use client";

import { useSyncExternalStore } from "react";
import { todayISO, type ISODate } from "@/core/dates";

/**
 * The clock as a store: read again on every render, every minute, and when a hidden view shows again (its timer
 * stopped meanwhile, so a value kept in state would be the one from when it was hidden).
 */
const everyMinute = (tick: () => void) => {
  const h = setInterval(tick, 60_000);
  return () => clearInterval(h);
};
const minute = () => {
  const t = new Date();
  return t.getHours() * 60 + t.getMinutes();
};
const today = () => todayISO();

/** minutes since midnight, updated every minute */
export function useNow(): number {
  return useSyncExternalStore(everyMinute, minute, minute);
}

/**
 * Today's date, right in a view that stays open for days. `todayISO()` called while rendering isn't: it takes no
 * arguments, so the React Compiler keeps its first answer.
 */
export function useToday(): ISODate {
  return useSyncExternalStore(everyMinute, today, today);
}
