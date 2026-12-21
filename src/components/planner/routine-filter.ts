"use client";

import { useSyncExternalStore } from "react";
import { eventProject } from "@/core/project-link";
import type { CalendarEvent, Work } from "@/core/schema";

/**
 * What the Routine calendar shows: the event categories left out of it (hide lunch, shower, dinner; keep
 * bike and classes). A view of the week, not part of the plan: remembered in this browser, outside the plan's
 * versions and undo. Nothing is hidden until you choose.
 */
const KEY = "shed.routineHidden";
const subs = new Set<() => void>();
let cache: { raw: string | null; set: ReadonlySet<string> } = { raw: null, set: new Set() };
const EMPTY: ReadonlySet<string> = new Set();

/** The filter's name for an event's category ("" is "no category"). */
export const categoryKey = (e: Pick<CalendarEvent, "category">) => e.category.trim().toLowerCase() || "(none)";

function read(): ReadonlySet<string> {
  if (typeof window === "undefined") return EMPTY;
  const raw = localStorage.getItem(KEY);
  if (raw === cache.raw) return cache.set;
  let set: ReadonlySet<string> = EMPTY;
  try {
    const v = JSON.parse(raw ?? "[]");
    if (Array.isArray(v)) set = new Set(v.filter((x): x is string => typeof x === "string"));
  } catch {
    /* an unreadable value shows everything */
  }
  cache = { raw, set };
  return set;
}

function write(next: Iterable<string>) {
  const list = [...new Set(next)].sort();
  if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
  else localStorage.removeItem(KEY);
  for (const f of subs) f();
}

export const hiddenCategories = read;
export const hideCategory = (c: string) => write([...read(), c]);
export const showCategory = (c: string) => write([...read()].filter((x) => x !== c));
export const toggleCategory = (c: string) => (read().has(c) ? showCategory(c) : hideCategory(c));
export const showAllCategories = () => write([]);

export function useHiddenCategories(): ReadonlySet<string> {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    read,
    () => EMPTY,
  );
}

/** The categories of the weekly events, with how many each has (the filter's choices). */
export function routineCategories(events: CalendarEvent[]): { key: string; count: number }[] {
  const n = new Map<string, number>();
  for (const e of events) if (e.date === undefined) n.set(categoryKey(e), (n.get(categoryKey(e)) ?? 0) + 1);
  return [...n].map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key));
}

/** The filter's name for a project (kept with the categories, so the same "hidden" list holds both). */
export const projectKey = (id: string) => `project:${id}`;

/** Is the event drawn: neither its category nor its project is hidden? */
export const eventShown = (hidden: ReadonlySet<string>, e: CalendarEvent, work: Work[]) => {
  if (hidden.has(categoryKey(e))) return false;
  const p = hidden.size && (e.projectId || e.project) ? eventProject({ work }, e) : undefined;
  return !(p && hidden.has(projectKey(p.id)));
};

/** The projects the weekly events belong to, with how many each has (the filter's second set of choices). */
export function routineProjects(events: CalendarEvent[], work: Work[]): { key: string; name: string; count: number }[] {
  const n = new Map<string, { name: string; count: number }>();
  for (const e of events) {
    const p = e.date === undefined && (e.projectId || e.project) ? eventProject({ work }, e) : undefined;
    if (p) n.set(p.id, { name: p.name, count: (n.get(p.id)?.count ?? 0) + 1 });
  }
  return [...n].map(([id, v]) => ({ key: projectKey(id), ...v })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Command ids the Routine calendar carries out (commands.ts). */
export const ROUTINE_SHOW_ALL = "routine-show-all";
export const ROUTINE_MARKER = "routine-marker";
