/**
 * The window as panels (the UI revamp, decided 12 Dec 2026; like raddbg): a tree of splits whose
 * leaves are panels. A panel holds tabs, each tab one of the set views; one tab shows. A layout is
 * such a tree plus the focused panel. Pure functions: every change returns a new layout.
 */

export const VIEWS = [
  { id: "today", title: "Today", group: "Today" },
  // only the task to do now (14 Dec 2026: a tab of its own, so a key or the palette reaches it, no longer a switch in Today)
  { id: "focus", title: "Focus", group: "Today" },
  // focus and rest through a block (pomodoro-view.tsx)
  { id: "pomodoro", title: "Pomodoro", group: "Today" },
  { id: "selection", title: "Selection", group: "Today" },
  // a range of a day and what to do with it (slot-bar.tsx): a tab beside Selection, there while a range is chosen
  { id: "range", title: "Time range", group: "Today" },
  { id: "tasks", title: "Tasks", group: "Plan" },
  { id: "week", title: "Week", group: "Plan" },
  { id: "timeline", title: "Timeline", group: "Plan" },
  { id: "graph", title: "Graph", group: "Plan" },
  // what repeats, painted on one week's grid (week-pattern.tsx); a view of its own again since 22 Dec 2026
  { id: "routine", title: "Weekly routine", group: "Setup" },
  // every date as it falls, as days or one week at clock times (schedule-view.tsx)
  { id: "calendar", title: "Calendar", group: "Setup" },
  { id: "events", title: "Events", group: "Setup" },
  { id: "markers", title: "Markers & changes", group: "Setup" },
  { id: "routines", title: "Routines", group: "Setup" },
  { id: "text", title: "Plan text", group: "Setup" },
  { id: "places", title: "Places", group: "Setup" },
  { id: "plan-settings", title: "Plan settings", group: "Setup" },
  { id: "review", title: "Review", group: "Review" },
  // finished long ago, out of every other view (archive-view.tsx); it opens from the palette or the + of a panel
  { id: "archived", title: "Archived", group: "Review" },
  // tools that open as tabs, in no layout of their own (13 Dec 2026: no side panels or dialogs for them)
  { id: "branches", title: "Branches", group: "Plan" },
  { id: "keys", title: "Keyboard shortcuts", group: "Setup" },
] as const;
export type SetViewId = (typeof VIEWS)[number]["id"];
/** A set view, or Selection pinned to one task (`pin:<its id>`; decision 2: keep it open while you click around). */
export type ViewId = SetViewId | `pin:${string}`;
export const isPin = (v: ViewId): v is `pin:${string}` => v.startsWith("pin:");
export const pinOf = (workId: string): ViewId => `pin:${workId}`;
export const isView = (v: unknown): v is ViewId => VIEWS.some((x) => x.id === v) || (typeof v === "string" && /^pin:.+/.test(v));
export const viewTitle = (v: ViewId) => (isPin(v) ? "Pinned" : VIEWS.find((x) => x.id === v)!.title);

export type Panel = { kind: "panel"; id: string; tabs: ViewId[]; active: ViewId | null };
/** row: side by side; col: one above the other. sizes are percentages, one per kid. */
export type Split = { kind: "split"; dir: "row" | "col"; sizes: number[]; kids: DockNode[] };
export type DockNode = Panel | Split;
export type Layout = { root: DockNode; focus: string };

export const panel = (id: string, tabs: ViewId[], active: ViewId | null = tabs[0] ?? null): Panel => ({ kind: "panel", id, tabs, active });
const row = (sizes: number[], kids: DockNode[]): Split => ({ kind: "split", dir: "row", sizes, kids });

/** The default layouts: today's pages as panels (Setup opens on the Calendar, as Schedule did). */
export const DEFAULT_LAYOUTS = {
  today: { root: row([64, 36], [panel("today", ["today", "focus"]), panel("side", ["selection", "pomodoro"])]), focus: "today" },
  plan: { root: row([24, 50, 26], [panel("tasks", ["tasks"]), panel("main", ["week", "timeline", "graph"]), panel("side", ["selection"])]), focus: "main" },
  setup: {
    root: row([70, 30], [panel("main", ["routine", "calendar", "events", "markers", "routines", "text", "places", "plan-settings"], "calendar"), panel("side", ["selection"])]),
    focus: "main",
  },
  review: { root: row([60, 40], [panel("main", ["review"]), panel("side", ["selection"])]), focus: "main" },
} satisfies Record<string, Layout>;
export type DefaultLayoutId = keyof typeof DEFAULT_LAYOUTS;
export const DEFAULT_IDS = Object.keys(DEFAULT_LAYOUTS) as DefaultLayoutId[];

/** The panels, in reading order (left to right, top to bottom). */
export function panels(n: DockNode): Panel[] {
  return n.kind === "panel" ? [n] : n.kids.flatMap(panels);
}
export const panelOf = (l: Layout, v: ViewId) => panels(l.root).find((p) => p.tabs.includes(v));
export const focused = (l: Layout) => panels(l.root).find((p) => p.id === l.focus) ?? panels(l.root)[0];
/** The views showing (each panel's active tab). */
export const shown = (l: Layout) => panels(l.root).flatMap((p) => (p.active ? [p.active] : []));

function mapPanels(n: DockNode, fn: (p: Panel) => DockNode): DockNode {
  return n.kind === "panel" ? fn(n) : { ...n, kids: n.kids.map((k) => mapPanels(k, fn)) };
}
const withPanel = (l: Layout, id: string, fn: (p: Panel) => DockNode): Layout => ({ ...l, root: mapPanels(l.root, (p) => (p.id === id ? fn(p) : p)) });

/** Empty panels go (unless it's the last), a split of one is its kid, a split inside one the same way is flattened. */
export function normalize(l: Layout, keep?: string): Layout {
  const go = (n: DockNode, top: boolean): DockNode | null => {
    if (n.kind === "panel") return n.tabs.length || top || n.id === keep ? n : null;
    const kept: { k: DockNode; s: number }[] = [];
    n.kids.forEach((k, i) => {
      const k2 = go(k, false);
      if (!k2) return;
      // the same direction inside: its kids join, sharing its size
      if (k2.kind === "split" && k2.dir === n.dir) k2.kids.forEach((kk, j) => kept.push({ k: kk, s: (n.sizes[i] * k2.sizes[j]) / 100 }));
      else kept.push({ k: k2, s: n.sizes[i] ?? 100 / n.kids.length });
    });
    if (!kept.length) return null;
    if (kept.length === 1) return kept[0].k;
    const sum = kept.reduce((a, x) => a + x.s, 0) || 1;
    return { ...n, kids: kept.map((x) => x.k), sizes: kept.map((x) => (x.s * 100) / sum) };
  };
  const root = go(l.root, true) ?? panel(l.focus, []);
  const ps = panels(root);
  return { root, focus: ps.some((p) => p.id === l.focus) ? l.focus : ps[0].id };
}

/** Show a view: where it already is, else as a new tab of `where` (default: the focused panel). Focuses its panel. */
export function openView(l: Layout, v: ViewId, where?: string): Layout {
  const there = panelOf(l, v);
  if (there) return { ...withPanel(l, there.id, (p) => ({ ...p, active: v })), focus: there.id };
  const to = where && panels(l.root).some((p) => p.id === where) ? where : focused(l).id;
  return { ...withPanel(l, to, (p) => ({ ...p, tabs: [...p.tabs, v], active: v })), focus: to };
}

/** A panel closed (with its tabs); the last one stays. Focus goes to the one before it (or after). */
export function closePanel(l: Layout, panelId: string): Layout {
  const ps = panels(l.root);
  const j = ps.findIndex((p) => p.id === panelId);
  if (j < 0 || ps.length === 1) return l;
  const near = ps[j - 1] ?? ps[j + 1];
  const next = withPanel(l, panelId, (p) => ({ ...p, tabs: [], active: null }));
  return normalize({ ...next, focus: l.focus === panelId ? near.id : l.focus });
}

/** Every panel closed but the focused one: it fills the window, with its tabs. */
export function closeOtherPanels(l: Layout): Layout {
  const p = focused(l);
  return { root: p, focus: p.id };
}

export function activate(l: Layout, panelId: string, v: ViewId): Layout {
  return { ...withPanel(l, panelId, (p) => (p.tabs.includes(v) ? { ...p, active: v } : p)), focus: panelId };
}

export function closeTab(l: Layout, v: ViewId): Layout {
  const from = panelOf(l, v);
  if (!from) return l;
  const i = from.tabs.indexOf(v);
  const tabs = from.tabs.filter((t) => t !== v);
  const active = from.active === v ? (tabs[Math.min(i, tabs.length - 1)] ?? null) : from.active;
  const next = withPanel(l, from.id, (p) => ({ ...p, tabs, active }));
  if (tabs.length) return next;
  // the panel goes: focus the one before it (or after)
  const ps = panels(l.root);
  const j = ps.findIndex((p) => p.id === from.id);
  const near = ps[j - 1] ?? ps[j + 1];
  return normalize({ ...next, focus: near && next.focus === from.id ? near.id : next.focus });
}

/** The next or previous tab of the focused panel, round. */
export function cycleTab(l: Layout, dir: 1 | -1): Layout {
  const p = focused(l);
  if (!p.tabs.length) return l;
  const i = p.active ? p.tabs.indexOf(p.active) : -1;
  return activate(l, p.id, p.tabs[(i + dir + p.tabs.length) % p.tabs.length]);
}

/** Move a tab to another panel, at `index` (default: last). The tab stays active there, and focused. */
export function moveTab(l: Layout, v: ViewId, toPanel: string, index?: number): Layout {
  const from = panelOf(l, v);
  if (!from || !panels(l.root).some((p) => p.id === toPanel)) return l;
  if (from.id === toPanel) {
    const tabs = from.tabs.filter((t) => t !== v);
    tabs.splice(Math.max(0, Math.min(index ?? tabs.length, tabs.length)), 0, v);
    return { ...withPanel(l, from.id, (p) => ({ ...p, tabs, active: v })), focus: from.id };
  }
  const i = from.tabs.indexOf(v);
  let next = withPanel(l, from.id, (p) => {
    const tabs = p.tabs.filter((t) => t !== v);
    return { ...p, tabs, active: p.active === v ? (tabs[Math.min(i, tabs.length - 1)] ?? null) : p.active };
  });
  next = withPanel(next, toPanel, (p) => {
    const tabs = [...p.tabs];
    tabs.splice(Math.max(0, Math.min(index ?? tabs.length, tabs.length)), 0, v);
    return { ...p, tabs, active: v };
  });
  return normalize({ ...next, focus: toPanel });
}

/** The focused panel's tab to the next or previous panel (reading order). */
export function moveTabBy(l: Layout, dir: 1 | -1): Layout {
  const p = focused(l);
  const ps = panels(l.root);
  const to = ps[ps.indexOf(p) + dir];
  return p.active && to ? moveTab(l, p.active, to.id) : l;
}

const newId = (l: Layout) => {
  const ids = new Set(panels(l.root).map((p) => p.id));
  let n = ids.size + 1;
  while (ids.has(`p${n}`)) n++;
  return `p${n}`;
};

export type Side = "left" | "right" | "up" | "down";
/**
 * Split a panel: a new panel on that side, holding `v` (moved from wherever it is), else empty
 * (the split command: a new tab is what it's for, so its menu opens there). The new panel takes focus.
 */
export function split(l: Layout, panelId: string, side: Side, v?: ViewId): Layout {
  const target = panels(l.root).find((p) => p.id === panelId);
  if (!target) return l;
  const id = newId(l);
  const moving = v;
  const dir = side === "left" || side === "right" ? "row" : "col";
  const first = side === "left" || side === "up";
  const fresh = panel(id, []);
  let next: Layout = withPanel(l, panelId, (p) => row([50, 50], first ? [fresh, p] : [p, fresh]));
  next = { ...next, root: setDir(next.root, id, dir) };
  // a view not open anywhere yet (a pinned task) opens in the new panel
  if (moving && !panelOf(l, moving)) return openView({ ...next, focus: id }, moving, id);
  return moving ? moveTab(next, moving, id) : normalize({ ...next, focus: id }, id);
}
/**
 * Dock a view at an edge of the whole window (Visual Studio's outer guides): a new panel there,
 * a quarter of the window wide (or tall), holding `v` (moved from wherever it is).
 */
export function dockEdge(l: Layout, side: Side, v: ViewId): Layout {
  const id = newId(l);
  const fresh = panel(id, []);
  const dir = side === "left" || side === "right" ? "row" : "col";
  const first = side === "left" || side === "up";
  const root: Split = { kind: "split", dir, sizes: first ? [25, 75] : [75, 25], kids: first ? [fresh, l.root] : [l.root, fresh] };
  const next: Layout = { ...l, root };
  if (!panelOf(l, v)) return normalize(openView({ ...next, focus: id }, v, id));
  return moveTab(next, v, id);
}

// the split just made around `id` takes the direction asked for
function setDir(n: DockNode, id: string, dir: "row" | "col"): DockNode {
  if (n.kind === "panel") return n;
  if (n.kids.some((k) => k.kind === "panel" && k.id === id)) return { ...n, dir };
  return { ...n, kids: n.kids.map((k) => setDir(k, id, dir)) };
}

/** Set the sizes of the split at `path` (indices from the root); each kid keeps at least `min`%. */
export function resize(l: Layout, path: number[], sizes: number[], min = 8): Layout {
  const go = (n: DockNode, d: number): DockNode => {
    if (n.kind !== "split") return n;
    if (d === path.length) {
      if (sizes.length !== n.kids.length || sizes.some((s) => s < min)) return n;
      const sum = sizes.reduce((a, b) => a + b, 0);
      return { ...n, sizes: sizes.map((s) => (s * 100) / sum) };
    }
    return { ...n, kids: n.kids.map((k, i) => (i === path[d] ? go(k, d + 1) : k)) };
  };
  return { ...l, root: go(l.root, 0) };
}

/** Views that were merged: a stored layout that names one gets the view that holds it now. */
const RETIRED: Record<string, ViewId> = { dates: "calendar" };
const current = (t: unknown) => (typeof t === "string" && Object.hasOwn(RETIRED, t) ? RETIRED[t] : t);
/** The views the old Routine and Dates pages' lists and text moved to. */
const MOVED_FROM: Record<string, SetViewId[]> = { dates: ["markers", "text"], routine: ["events", "routines", "text"] };

/**
 * A layout stored before the pages were split (store version 1): a panel that held Routine or Dates gets the
 * Weekly routine or the Calendar there, and next to it the views their lists and text moved to (unless the layout
 * has them already), so nothing that was on those pages is gone. Takes and returns the stored shape; parseLayout checks it.
 */
export function upgradeLayout(x: unknown): unknown {
  const has = new Set<unknown>();
  const collect = (n: unknown) => {
    const o = n as { tabs?: unknown; kids?: unknown } | null;
    if (Array.isArray(o?.tabs)) for (const t of o.tabs) has.add(t);
    if (Array.isArray(o?.kids)) o.kids.forEach(collect);
  };
  const root = (x as { root?: unknown } | null)?.root;
  collect(root);
  const node = (n: unknown): unknown => {
    const o = n as { kind?: unknown; tabs?: unknown; kids?: unknown; active?: unknown } | null;
    if (Array.isArray(o?.kids)) return { ...o, kids: o.kids.map(node) };
    if (!o || !Array.isArray(o.tabs)) return n;
    const old = o.tabs.filter((t): t is string => t === "routine" || t === "dates");
    if (!old.length) return n;
    const order = VIEWS.map((v) => v.id as string);
    const add = [...new Set(old.flatMap((t) => MOVED_FROM[t]))].filter((v) => !has.has(v)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    add.forEach((v) => has.add(v));
    const at = o.tabs.findIndex((t) => t === "routine" || t === "dates");
    const tabs = [...o.tabs.slice(0, at), ...new Set(old.map(current)), ...add, ...o.tabs.slice(at + 1).filter((t) => t !== "routine" && t !== "dates")];
    return { ...o, tabs, active: current(o.active) };
  };
  return root ? { ...(x as object), root: node(root) } : x;
}

/**
 * A layout stored while the Calendar held the routine's week too (store version 2): the Weekly routine opens
 * beside each Calendar. `onWeek`: the Calendar was on that week, so where it was in front, the Weekly routine is.
 */
export function splitCalendar(x: unknown, onWeek: boolean): unknown {
  const node = (n: unknown): unknown => {
    const o = n as { tabs?: unknown; kids?: unknown; active?: unknown } | null;
    if (Array.isArray(o?.kids)) return { ...o, kids: o.kids.map(node) };
    if (!o || !Array.isArray(o.tabs) || !o.tabs.includes("calendar")) return n;
    return { ...o, tabs: o.tabs.flatMap((t) => (t === "calendar" ? ["routine", t] : [t])), active: onWeek && o.active === "calendar" ? "routine" : o.active };
  };
  const root = (x as { root?: unknown } | null)?.root;
  return root ? { ...(x as object), root: node(root) } : x;
}

/** A stored layout read back: unknown views and repeats dropped, broken shapes rejected (null). */
export function parseLayout(x: unknown): Layout | null {
  const seen = new Set<string>();
  const ids = new Set<string>();
  const node = (n: unknown): DockNode | null => {
    if (!n || typeof n !== "object") return null;
    const o = n as Record<string, unknown>;
    if (o.kind === "panel" && typeof o.id === "string" && Array.isArray(o.tabs) && !ids.has(o.id)) {
      ids.add(o.id);
      const tabs = o.tabs.map(current).filter((t): t is ViewId => isView(t) && !seen.has(t) && !!seen.add(t));
      const active = current(o.active);
      return panel(o.id, tabs, isView(active) && tabs.includes(active) ? active : (tabs[0] ?? null));
    }
    if (o.kind === "split" && (o.dir === "row" || o.dir === "col") && Array.isArray(o.kids) && Array.isArray(o.sizes) && o.kids.length === o.sizes.length) {
      const kids = o.kids.map(node);
      if (kids.some((k) => !k) || o.sizes.some((s) => typeof s !== "number" || !(s > 0))) return null;
      return { kind: "split", dir: o.dir, sizes: o.sizes as number[], kids: kids as DockNode[] };
    }
    return null;
  };
  const o = x as { root?: unknown; focus?: unknown } | null;
  const root = o ? node(o.root) : null;
  return root ? normalize({ root, focus: typeof o?.focus === "string" ? o.focus : "" }) : null;
}

