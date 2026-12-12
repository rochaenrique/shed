"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_IDS, DEFAULT_LAYOUTS, parseLayout, type DefaultLayoutId, type Layout } from "@/lib/dock";

/**
 * The layouts (dock.ts): the four defaults, your edits to each, and layouts you saved, kept per
 * device (localStorage, decided 12 Dec 2026). A store outside React, so commands can change it.
 */
type Saved = { id: string; name: string; layout: Layout };
type State = { current: string; edits: Record<string, Layout>; saved: Saved[] };

const KEY = "shed.layouts";
const OLD_MODE_KEY = "shed.mode";
export const DEFAULT_NAMES: Record<DefaultLayoutId, string> = { today: "Today", plan: "Plan", setup: "Setup", review: "Review" };

function load(): State {
  const empty: State = { current: "plan", edits: {}, saved: [] };
  if (typeof window === "undefined") return empty;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<State> | null;
    if (raw && typeof raw === "object") {
      const edits: Record<string, Layout> = {};
      for (const [k, v] of Object.entries(raw.edits ?? {})) {
        const l = parseLayout(v);
        if (l) edits[k] = l;
      }
      const saved = (Array.isArray(raw.saved) ? raw.saved : []).flatMap((s) => {
        const l = parseLayout(s?.layout);
        return l && typeof s.id === "string" && typeof s.name === "string" ? [{ id: s.id, name: s.name, layout: l }] : [];
      });
      const current = typeof raw.current === "string" && (DEFAULT_IDS.includes(raw.current as DefaultLayoutId) || saved.some((s) => s.id === raw.current)) ? raw.current : "plan";
      return { current, edits, saved };
    }
  } catch {
    // unreadable: the defaults
  }
  // first time: where the old modes left off ("schedule" is Setup now); phones start on Today
  const mode = localStorage.getItem(OLD_MODE_KEY);
  const current = mode === "schedule" ? "setup" : mode && DEFAULT_IDS.includes(mode as DefaultLayoutId) ? mode : window.innerWidth < 768 ? "today" : "plan";
  return { ...empty, current };
}

let state: State | null = null;
const listeners = new Set<() => void>();
const get = () => (state ??= load());
function set(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // full or blocked: kept for this visit
  }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

const isDefault = (id: string): id is DefaultLayoutId => (DEFAULT_IDS as string[]).includes(id);
// a layout in a given state: your edits, else its default (or the saved one). From the state itself, so a
// memoizing compiler sees every change it depends on (reading the store inside would look like a pure call on the id).
const baseOf = (s: State, id: string): Layout => s.saved.find((x) => x.id === id)?.layout ?? (isDefault(id) ? DEFAULT_LAYOUTS[id] : DEFAULT_LAYOUTS.plan);
/** A layout's shape: its panels, their tabs and sizes; not which tab is showing or which panel has focus. */
const shapeOf = (n: Layout["root"]): unknown => (n.kind === "panel" ? n.tabs : { d: n.dir, s: n.sizes.map((x) => Math.round(x)), k: n.kids.map(shapeOf) });
/** Changed from how it was made: a tab switched or a panel focused doesn't count. */
const editedIn = (s: State, id: string) => !!s.edits[id] && JSON.stringify(shapeOf(s.edits[id].root)) !== JSON.stringify(shapeOf(baseOf(s, id).root));
const layoutIn = (s: State, id: string): Layout => s.edits[id] ?? s.saved.find((x) => x.id === id)?.layout ?? (isDefault(id) ? DEFAULT_LAYOUTS[id] : DEFAULT_LAYOUTS.plan);
/** A layout as it is now. */
export const layoutOf = (id: string): Layout => layoutIn(get(), id);
export const currentLayoutId = () => get().current;
export const currentLayout = () => layoutOf(get().current);
const listIn = (st: State) => [...DEFAULT_IDS.map((id) => ({ id, name: DEFAULT_NAMES[id], own: false })), ...st.saved.map((s) => ({ id: s.id, name: s.name, own: true }))];
export const layoutList = () => listIn(get());

export function chooseLayout(id: string) {
  const s = get();
  if (s.current !== id && (isDefault(id) || s.saved.some((x) => x.id === id))) set({ ...s, current: id });
}
/** Change the current layout (a dock.ts function). */
export function changeLayout(fn: (l: Layout) => Layout) {
  const s = get();
  const before = layoutOf(s.current);
  const after = fn(before);
  if (after === before) return;
  set({ ...s, edits: { ...s.edits, [s.current]: after } });
}
/** Back to how the layout was made (a default) or saved. */
export function resetLayout(id = get().current) {
  const s = get();
  const { [id]: _drop, ...edits } = s.edits;
  void _drop;
  set({ ...s, edits });
}
/** The current arrangement as a new layout of your own, chosen. */
export function saveLayoutAs(name: string) {
  const s = get();
  const id = `own-${Date.now().toString(36)}`;
  set({ ...s, current: id, saved: [...s.saved, { id, name: name.trim() || "My layout", layout: layoutOf(s.current) }] });
  return id;
}
export function removeLayout(id: string) {
  const s = get();
  if (isDefault(id)) return;
  const { [id]: _drop, ...edits } = s.edits;
  void _drop;
  set({ current: s.current === id ? "plan" : s.current, edits, saved: s.saved.filter((x) => x.id !== id) });
}

/** For tests: forget the cached state (storage is read again). */
export const resetLayoutsForTest = () => void (state = null);

export function useLayouts() {
  const s = useSyncExternalStore(subscribe, get, get);
  return { id: s.current, layout: layoutIn(s, s.current), list: listIn(s), edited: editedIn(s, s.current) };
}
