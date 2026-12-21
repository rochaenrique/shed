"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_IDS, DEFAULT_LAYOUTS, panel, panelOf, parseLayout, shown, upgradeLayout, type DefaultLayoutId, type Layout, type ViewId } from "@/lib/dock";
import { hasStoredCalendarMode, setCalendarMode } from "./calendar-mode";

/**
 * The window layouts (dock.ts), kept per device (localStorage, decided 12 Dec 2026). Each is a named group
 * of panels and tabs, yours to add, rename and remove (13 Dec 2026); Today, Plan, Setup and Review are only
 * the ones you start with. A layout changes as you use it; Save keeps how it is now, Restore goes back to
 * what was saved. A store outside React, so commands can change it.
 */
type Entry = { id: string; name: string; layout: Layout; saved: Layout };
type State = { current: string; layouts: Entry[] };

const KEY = "shed.layouts";
const OLD_MODE_KEY = "shed.mode";
/** 2: Routine and Dates became the Calendar, and their lists views of their own (dock.ts upgradeLayout). */
const VERSION = 2;
export const DEFAULT_NAMES: Record<DefaultLayoutId, string> = { today: "Today", plan: "Plan", setup: "Setup", review: "Review" };
const defaultEntry = (id: DefaultLayoutId): Entry => ({ id, name: DEFAULT_NAMES[id], layout: DEFAULT_LAYOUTS[id], saved: DEFAULT_LAYOUTS[id] });
const defaults = () => DEFAULT_IDS.map(defaultEntry);

function load(): State {
  if (typeof window === "undefined") return { current: "plan", layouts: defaults() };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (raw && typeof raw === "object") {
      // an older store: Routine and Dates upgraded (dock.ts)
      const older = !((raw.v as number) >= VERSION);
      const read = (x: unknown) => parseLayout(older ? upgradeLayout(x) : x);
      let layouts: Entry[];
      if (Array.isArray(raw.layouts)) {
        layouts = (raw.layouts as (Partial<Entry> | null)[]).flatMap((e) => {
          const layout = read(e?.layout);
          return e && layout && typeof e.id === "string" && typeof e.name === "string" ? [{ id: e.id, name: e.name, layout, saved: read(e.saved) ?? layout }] : [];
        });
      } else {
        // the store before 13 Dec 2026: the four defaults with your edits, then layouts you saved
        const edits = (raw.edits ?? {}) as Record<string, unknown>;
        const own = (Array.isArray(raw.saved) ? raw.saved : []) as { id?: unknown; name?: unknown; layout?: unknown }[];
        layouts = [
          ...DEFAULT_IDS.map((id) => ({ ...defaultEntry(id), layout: read(edits[id]) ?? DEFAULT_LAYOUTS[id] })),
          ...own.flatMap((s) => {
            const saved = read(s?.layout);
            return saved && typeof s.id === "string" && typeof s.name === "string" ? [{ id: s.id, name: s.name, layout: read(edits[s.id]) ?? saved, saved }] : [];
          }),
        ];
      }
      if (layouts.length) {
        const current = layouts.some((l) => l.id === raw.current) ? (raw.current as string) : layouts[0].id;
        if (older && !hasStoredCalendarMode() && showedRoutine(raw, current)) setCalendarMode("week");
        return { current, layouts };
      }
    }
  } catch {
    // unreadable: the defaults
  }
  // first time: where the old modes left off ("schedule" is Setup now); phones start on Today
  const mode = localStorage.getItem(OLD_MODE_KEY);
  const current = mode === "schedule" ? "setup" : mode && DEFAULT_IDS.includes(mode as DefaultLayoutId) ? mode : window.innerWidth < 768 ? "today" : "plan";
  return { current, layouts: defaults() };
}

/** Whether the old store's chosen layout had the Routine page in front (the Calendar then opens on Week). */
function showedRoutine(raw: Record<string, unknown>, current: string): boolean {
  const list = Array.isArray(raw.layouts) ? (raw.layouts as ({ id?: unknown; layout?: unknown } | null)[]) : [];
  const layout = list.find((e) => e?.id === current)?.layout ?? (raw.edits as Record<string, unknown> | undefined)?.[current];
  const active: unknown[] = [];
  const collect = (n: unknown) => {
    const o = n as { kind?: unknown; id?: unknown; active?: unknown; kids?: unknown } | null;
    if (Array.isArray(o?.kids)) o.kids.forEach(collect);
    else if (o?.id === (layout as { focus?: unknown })?.focus) active.push(o?.active);
  };
  collect((layout as { root?: unknown } | undefined)?.root);
  return active.includes("routine");
}

let state: State | null = null;
const listeners = new Set<() => void>();
const get = () => (state ??= load());
function set(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...next }));
  } catch {
    // full or blocked: kept for this visit
  }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

const entryIn = (s: State, id: string) => s.layouts.find((l) => l.id === id) ?? s.layouts[0];
const withEntry = (s: State, id: string, fn: (e: Entry) => Entry): State => ({ ...s, layouts: s.layouts.map((e) => (e.id === id ? fn(e) : e)) });
/** A layout's shape: its panels, their tabs and sizes; not which tab is showing or which panel has focus. */
const shapeOf = (n: Layout["root"]): unknown => (n.kind === "panel" ? n.tabs : { d: n.dir, s: n.sizes.map((x) => Math.round(x)), k: n.kids.map(shapeOf) });
/** Changed since it was saved: a tab switched or a panel focused doesn't count. */
const editedIn = (s: State, id: string) => {
  const e = entryIn(s, id);
  return JSON.stringify(shapeOf(e.layout.root)) !== JSON.stringify(shapeOf(e.saved.root));
};
const listIn = (s: State) => s.layouts.map((l) => ({ id: l.id, name: l.name }));
const newId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/** A name not taken yet: the one asked for, with a number after it if it is. */
const freeName = (s: State, base: string) => {
  const taken = new Set(s.layouts.map((l) => l.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
};

/** A layout as it is now. */
export const layoutOf = (id: string): Layout => entryIn(get(), id).layout;
export const currentLayoutId = () => get().current;
export const currentLayout = () => layoutOf(get().current);
export const layoutList = () => listIn(get());
/** The n-th layout (from 0), for Alt+1… */
export const layoutAt = (i: number) => get().layouts[i]?.id ?? null;
/** The layout to go to for a view: this one if it's here, else the first that has it, else none. */
export function layoutWith(v: ViewId): string | null {
  const s = get();
  if (panelOf(entryIn(s, s.current).layout, v)) return s.current;
  return s.layouts.find((l) => panelOf(l.layout, v))?.id ?? null;
}
export const hasLayout = (id: string) => get().layouts.some((l) => l.id === id);

export function chooseLayout(id: string) {
  const s = get();
  if (s.current !== id && s.layouts.some((x) => x.id === id)) set({ ...s, current: id });
}
/** The next or previous layout, round. */
export function cycleLayout(d: 1 | -1) {
  const s = get();
  const i = s.layouts.findIndex((l) => l.id === s.current);
  chooseLayout(s.layouts[(i + d + s.layouts.length) % s.layouts.length].id);
}
/** Change the current layout (a dock.ts function). */
export function changeLayout(fn: (l: Layout) => Layout) {
  const s = get();
  const before = entryIn(s, s.current).layout;
  const after = fn(before);
  if (after === before) return;
  set(withEntry(s, s.current, (e) => ({ ...e, layout: after })));
}
/** Back to how the layout was saved. */
export function resetLayout(id = get().current) {
  set(withEntry(get(), id, (e) => ({ ...e, layout: e.saved })));
}
/** Keep the layout as it is now: Restore comes back here. */
export function saveLayout(id = get().current) {
  set(withEntry(get(), id, (e) => ({ ...e, saved: e.layout })));
}
/** A new layout after the current one, chosen: one empty panel, or a copy of the current one. */
export function addLayout(opts: { name?: string; copy?: boolean } = {}) {
  const s = get();
  const from = entryIn(s, s.current);
  const id = newId();
  const layout: Layout = opts.copy ? from.layout : { root: panel("p1", []), focus: "p1" };
  const name = freeName(s, opts.name?.trim() || (opts.copy ? `${from.name} copy` : `Layout ${s.layouts.length + 1}`));
  const at = s.layouts.indexOf(from) + 1;
  set({ current: id, layouts: [...s.layouts.slice(0, at), { id, name, layout, saved: layout }, ...s.layouts.slice(at)] });
  return id;
}
export function renameLayout(id: string, name: string) {
  const n = name.trim();
  if (n) set(withEntry(get(), id, (e) => ({ ...e, name: n })));
}
/** Any layout but the last one left; the one before it is chosen if it was. */
export function removeLayout(id = get().current) {
  const s = get();
  const i = s.layouts.findIndex((l) => l.id === id);
  if (i < 0 || s.layouts.length < 2) return;
  const layouts = s.layouts.filter((l) => l.id !== id);
  set({ current: s.current === id ? layouts[Math.max(0, i - 1)].id : s.current, layouts });
}
/** Move a layout along the list (drag in the top bar). */
export function moveLayout(id: string, to: number) {
  const s = get();
  const e = s.layouts.find((l) => l.id === id);
  if (!e) return;
  const rest = s.layouts.filter((l) => l !== e);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, e);
  set({ ...s, layouts: rest });
}
/** The starting layouts you removed, back at the end. */
export function restoreDefaultLayouts() {
  const s = get();
  const missing = DEFAULT_IDS.filter((id) => !s.layouts.some((l) => l.id === id));
  if (missing.length) set({ ...s, layouts: [...s.layouts, ...missing.map(defaultEntry)] });
}

/** For tests: forget the cached state (storage is read again). */
export const resetLayoutsForTest = () => void (state = null);

export function useLayouts() {
  const s = useSyncExternalStore(subscribe, get, get);
  return { id: s.current, layout: entryIn(s, s.current).layout, list: listIn(s), edited: editedIn(s, s.current), missing: DEFAULT_IDS.some((id) => !s.layouts.some((l) => l.id === id)) };
}

/**
 * One fact about the layouts (which is chosen, what the focused panel shows...) for a component that needs that
 * alone: it renders again only when the fact changes, not on every switch. `pick` returns a string, number,
 * boolean or null (compared as such).
 */
export function useLayoutFact<T extends string | number | boolean | null>(pick: (id: string, layout: Layout) => T): T {
  const read = () => {
    const s = get();
    return pick(s.current, entryIn(s, s.current).layout);
  };
  return useSyncExternalStore(subscribe, read, read);
}

/** The window's panels for the current layout (dock.tsx), subscribed here so the planner itself needn't render again on a switch. */
export function useCurrentLayout() {
  const s = useSyncExternalStore(subscribe, get, get);
  return { id: s.current, layout: entryIn(s, s.current).layout };
}

/** The view each layout shows, the one chosen first, as a key: the views to have ready asleep (dock.tsx's `warm`). */
export function useWarmViews(): string {
  const read = () => {
    const s = get();
    const cur = entryIn(s, s.current);
    return [cur, ...s.layouts.filter((l) => l !== cur)].flatMap((l) => shown(l.layout)).join("|");
  };
  return useSyncExternalStore(subscribe, read, read);
}
