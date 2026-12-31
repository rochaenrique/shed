"use client";

import { listAction, listStep } from "@/logic/lister";
import { actionOf } from "@/logic/keymap";
import { Asleep } from "./selection-slot";
import { changeLayout, currentLayoutId, layoutOf } from "@/logic/layouts";
import { useCurrentLayout, useWarmViews } from "./use-layouts";
import { Plus, X } from "lucide-react";
import { Activity, createContext, Fragment, memo, startTransition, useContext, useDeferredValue, useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { activate, closePanel, closeTab, dockEdge, type DockNode, focused, type Layout, moveTab, openView, type Panel, panels, resize, shown, type Side, split, type ViewId, VIEWS, viewTitle } from "@/logic/dock";
import { cn } from "@/lib/utils";

/**
 * The window as panels (dock.ts): splits with lines to drag, panels with a strip of tabs. + opens any
 * view. Each panel is an area (F6). A view mounts the first time its tab shows and stays mounted, hidden, after.
 *
 * A layout switch must be instant (TODO: layout lag): the views are not the panels' children. Each view is
 * rendered once, into a host element of its own (a portal), and the panel that shows it takes the host in when
 * it appears. Switching layouts moves the hosts; no view is built again, and one the new layout doesn't show
 * sleeps (React's Activity: no effects, rendered when idle) with its state kept, out of the page, so nothing
 * searching the page finds it twice.
 *
 * Dragging a tab docks it as Visual Studio does (13 Dec 2026): along a strip to reorder it or move it into
 * that panel; over a panel, onto its guides (or just its middle or an edge) to join it or split it; onto the
 * guides at the window's edges to dock it beside everything. Pointer events, not HTML drag and drop, which
 * the desktop app's webview keeps for dropping files.
 *
 * Tabs in a strip are all as wide as the widest, as Chrome's: closing one keeps that width for a moment, so
 * the next tab's × slides under the mouse; then they tighten.
 */

/** The views kept (those shown before, up to MAX_KEPT); the panels take their hosts in. */
const MAX_KEPT = 12;
const hostEls = new Map<ViewId, HTMLElement>();
function hostOf(v: ViewId) {
  let el = hostEls.get(v);
  if (!el) {
    el = document.createElement("div");
    // no box of its own: the view lays out as if it were the panel's child
    el.style.display = "contents";
    hostEls.set(v, el);
  }
  return el;
}
/** The views a layout shows now (a phone shows the focused panel's only). */
const activeViews = (l: Layout, narrow?: boolean): ViewId[] => (narrow ? [focused(l).active].filter((v): v is ViewId => !!v) : shown(l));
const KeptViews = createContext<ViewId[]>([]);

/** The "New tab" command: the focused panel opens its + menu, as if + were clicked. */
const NEW_TAB_EVENT = "shed:new-tab";
export const openNewTabMenu = () => window.dispatchEvent(new Event(NEW_TAB_EVENT));

/** A tab's name: the set view's title, or for a pinned Selection its task's name (the planner knows it). */
const TitleOf = createContext<(v: ViewId) => string>(viewTitle);

type Rect = { left: number; top: number; width: number; height: number };
type Target = { kind: "strip"; panel: string; index: number } | { kind: "panel"; panel: string; side: Side | "center" } | { kind: "edge"; side: Side };
type Drag = { v: ViewId; x: number; y: number; target: Target | null; preview: Rect | null; compass: Rect | null; root: Rect };
/** Starts a tab's drag (from its pointerdown); null on a phone, where there's one panel. */
const StartDrag = createContext<((v: ViewId, from: string, e: React.PointerEvent) => void) | null>(null);

const SIDES: Side[] = ["left", "right", "up", "down"];
const GUIDE = 28;
const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height;
/** Part of a rect: a side's half (or, for the window's edges, a quarter), or all of it. */
function part(r: Rect, side: Side | "center", f = 0.5): Rect {
  if (side === "left") return { ...r, width: r.width * f };
  if (side === "right") return { ...r, left: r.left + r.width * (1 - f), width: r.width * f };
  if (side === "up") return { ...r, height: r.height * f };
  if (side === "down") return { ...r, top: r.top + r.height * (1 - f), height: r.height * f };
  return r;
}
/** The five guides in a panel's middle (center and four sides), as Visual Studio's. */
function compassGuide(body: Rect, side: Side | "center"): Rect {
  const cx = body.left + body.width / 2 - GUIDE / 2;
  const cy = body.top + body.height / 2 - GUIDE / 2;
  const d = GUIDE + 4;
  const [dx, dy] = { center: [0, 0], left: [-d, 0], right: [d, 0], up: [0, -d], down: [0, d] }[side];
  return { left: cx + dx, top: cy + dy, width: GUIDE, height: GUIDE };
}
/** The four guides at the window's edges. */
function edgeGuide(root: Rect, side: Side): Rect {
  const m = 6;
  if (side === "left") return { left: root.left + m, top: root.top + root.height / 2 - GUIDE / 2, width: GUIDE, height: GUIDE };
  if (side === "right") return { left: root.left + root.width - m - GUIDE, top: root.top + root.height / 2 - GUIDE / 2, width: GUIDE, height: GUIDE };
  if (side === "up") return { left: root.left + root.width / 2 - GUIDE / 2, top: root.top + m, width: GUIDE, height: GUIDE };
  return { left: root.left + root.width / 2 - GUIDE / 2, top: root.top + root.height - m - GUIDE, width: GUIDE, height: GUIDE };
}

/** Where a tab dragged to (x, y) would go, and the area to show for it. */
function targetAt(rootEl: HTMLElement, layout: Layout, v: ViewId, from: string, x: number, y: number): Pick<Drag, "target" | "preview" | "compass"> {
  const root = rectOf(rootEl);
  const none = { target: null, preview: null, compass: null };
  for (const side of SIDES) if (inside(edgeGuide(root, side), x, y)) return { target: { kind: "edge", side }, preview: part(root, side, 0.25), compass: null };
  const fromPanel = panels(layout.root).find((p) => p.id === from);
  const alone = !!fromPanel && fromPanel.tabs.length === 1 && fromPanel.tabs[0] === v;
  for (const sec of rootEl.querySelectorAll<HTMLElement>("[data-panel]")) {
    const pr = rectOf(sec);
    if (!inside(pr, x, y)) continue;
    const id = sec.dataset.panel!;
    const strip = sec.querySelector<HTMLElement>("[data-strip]");
    const body = sec.querySelector<HTMLElement>("[data-body]");
    if (strip && y < rectOf(strip).top + rectOf(strip).height) {
      // along the strip: before the first tab whose middle is past the pointer (the dragged one left out)
      const tabs = [...strip.querySelectorAll<HTMLElement>("[data-tab]")].filter((t) => t.dataset.tab !== v).map(rectOf);
      const index = tabs.filter((t) => t.left + t.width / 2 < x).length;
      const sr = rectOf(strip);
      const at = tabs[index] ? tabs[index].left : tabs.length ? tabs[tabs.length - 1].left + tabs[tabs.length - 1].width : sr.left;
      return { target: { kind: "strip", panel: id, index }, preview: { left: at - 1, top: sr.top, width: 2, height: sr.height }, compass: null };
    }
    if (!body) return none;
    const br = rectOf(body);
    // a panel's own only tab: splitting it or dropping it there changes nothing
    if (alone && id === from) return { ...none, compass: br };
    let side: Side | "center" | null = null;
    for (const s of ["center", ...SIDES] as const) if (inside(compassGuide(br, s), x, y)) side = s;
    if (!side) {
      // anywhere else in the panel: its edges split, its middle joins
      const fx = (x - br.left) / br.width;
      const fy = (y - br.top) / br.height;
      const m = Math.min(fx, 1 - fx, fy, 1 - fy);
      side = m > 0.25 ? "center" : m === fx ? "left" : m === 1 - fx ? "right" : m === fy ? "up" : "down";
    }
    return { target: { kind: "panel", panel: id, side }, preview: part(br, side), compass: br };
  }
  return none;
}

export function Dock({
  layout,
  onChange,
  render,
  narrow,
  titleOf = viewTitle,
  layoutId,
  warm = [],
}: {
  /** views to have ready, asleep, when the browser is idle (the other layouts': their first switch is as quick as the next) */
  warm?: ViewId[];
  /** Which layout this is: a view you close in it is unmounted, one that only another layout shows is kept. */
  layoutId?: string;
  layout: Layout;
  onChange: (fn: (l: Layout) => Layout) => void;
  render: (v: ViewId) => ReactNode;
  narrow?: boolean;
  titleOf?: (v: ViewId) => string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const latest = useRef(layout);
  useEffect(() => {
    latest.current = layout;
  });
  // the panel you click or focus in is the focused one. A view is rendered into its host from here, not inside its
  // panel, so React never tells the panel what happens in it: the page's own events do
  useEffect(() => {
    const el = rootRef.current;
    if (!el || narrow) return;
    const on = (e: Event) => {
      const id = (e.target as Element | null)?.closest?.<HTMLElement>("[data-panel]")?.dataset.panel;
      // a layout on its way out (a switch): its panels aren't the current one's
      if (!id || (layoutId !== undefined && layoutId !== currentLayoutId())) return;
      if (latest.current.focus !== id) onChange((l) => (l.focus !== id && panels(l.root).some((p) => p.id === id) ? { ...l, focus: id } : l));
    };
    el.addEventListener("focusin", on);
    el.addEventListener("pointerdown", on, true);
    return () => {
      el.removeEventListener("focusin", on);
      el.removeEventListener("pointerdown", on, true);
    };
  }, [layoutId, narrow, onChange]);
  // the views mounted: those shown before. One closed in the layout it was in is gone; one only another layout shows is kept, asleep
  const tabsHere = panels(layout.root).flatMap((p) => p.tabs);
  const [kept, setKept] = useState<{ id: string | undefined; tabs: ViewId[]; views: ViewId[] }>({ id: layoutId, tabs: tabsHere, views: [] });
  const closed = kept.id === layoutId ? kept.tabs.filter((v) => !tabsHere.includes(v)) : [];
  const base = closed.length ? kept.views.filter((v) => !closed.includes(v)) : kept.views;
  const added = activeViews(layout, narrow).filter((v) => !base.includes(v));
  let views = added.length ? [...base, ...added] : base;
  // too many: the oldest the layout doesn't show go
  for (let i = 0; views.length > MAX_KEPT && i < views.length; ) views = tabsHere.includes(views[i]) ? (i++, views) : views.filter((_, j) => j !== i);
  if (kept.id !== layoutId || kept.tabs.length !== tabsHere.length || kept.tabs.some((v, i) => v !== tabsHere[i]) || views.length !== kept.views.length || views.some((v, i) => v !== kept.views[i])) setKept({ id: layoutId, tabs: tabsHere, views });
  // the other layouts' views: mounted asleep one at a time when idle, as a transition (it never gets in a key's way)
  const warmKey = warm.join("|");
  useEffect(() => {
    const todo = warmKey ? (warmKey.split("|") as ViewId[]) : [];
    let stopped = false;
    let handle: number | undefined;
    const idle = (f: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 2000 }) : window.setTimeout(f, 300));
    const next = () => {
      handle = undefined;
      const v = todo.shift();
      if (stopped || !v) return;
      startTransition(() => setKept((k) => (k.views.includes(v) || k.views.length >= MAX_KEPT - 2 ? k : { ...k, views: [...k.views, v] })));
      handle = idle(next);
    };
    handle = idle(next);
    return () => {
      stopped = true;
      if (handle === undefined) return;
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [warmKey]);
  const startDrag = (v: ViewId, from: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let current: Drag | null = null;
    const move = (ev: PointerEvent) => {
      const el = rootRef.current;
      if (!el) return;
      // a click stays a click: the drag starts after a few pixels
      if (!current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      ev.preventDefault();
      current = { v, x: ev.clientX, y: ev.clientY, root: rectOf(el), ...targetAt(el, latest.current, v, from, ev.clientX, ev.clientY) };
      setDrag(current);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", esc, true);
      document.body.style.removeProperty("user-select");
      setDrag(null);
    };
    const up = () => {
      const t = current?.target;
      stop();
      if (!t) return;
      onChange((l) =>
        t.kind === "strip" ? moveTab(l, v, t.panel, t.index) : t.kind === "edge" ? dockEdge(l, t.side, v) : t.side === "center" ? moveTab(l, v, t.panel) : split(l, t.panel, t.side, v),
      );
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !current) return;
      ev.preventDefault();
      ev.stopPropagation();
      current = null;
      stop();
    };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", esc, true);
  };
  return (
    <TitleOf.Provider value={titleOf}>
      <StartDrag.Provider value={narrow ? null : startDrag}>
        <KeptViews.Provider value={views}>
          <div ref={rootRef} data-dock data-layout={layoutId} className="flex min-h-0 flex-1">
            <DockTree layout={layout} onChange={onChange} narrow={narrow} />
          </div>
          {/* each kept view, in its host: the panel showing it takes the host in; the others sleep */}
          {typeof document !== "undefined" &&
            views.map((v) => (
              <Activity key={v} mode={tabsHere.includes(v) ? "visible" : "hidden"}>
                <ViewSlot v={v} render={render} asleep={!tabsHere.includes(v)} />
              </Activity>
            ))}
        </KeptViews.Provider>
        {drag && <DragOverlay drag={drag} title={titleOf(drag.v)} />}
      </StartDrag.Provider>
    </TitleOf.Provider>
  );
}

/**
 * A view in its host. It renders again only when the planner does (`render` is new then) or when it falls asleep or
 * wakes: a layout switch alone leaves every view as it is.
 */
const ViewSlot = memo(function ViewSlot({ v, render, asleep }: { v: ViewId; render: (v: ViewId) => ReactNode; asleep: boolean }) {
  // the view's element is made again only when the planner's `render` is new: falling asleep or waking changes only what asks (Asleep)
  const view = useMemo(() => render(v), [render, v]);
  return <Asleep.Provider value={asleep}>{createPortal(view, hostOf(v))}</Asleep.Provider>;
});

/** The dock of the current layout: the layouts' store is read here, so a switch renders this and not the whole planner. */
export function LiveDock(props: Omit<Parameters<typeof Dock>[0], "layout" | "layoutId" | "onChange">) {
  const current = useCurrentLayout();
  // the tabs (read from the store) show the choice at once; the panels follow in the next frame, as a transition: a
  // switch is not held up by mounting and unmounting effects, and a key pressed meanwhile is not either
  const id = useDeferredValue(current.id);
  const layout = id === current.id ? current.layout : layoutOf(id);
  const warm = useWarmViews();
  return <Dock {...props} layoutId={id} layout={layout} onChange={changeLayout} warm={warm && !props.narrow ? (warm.split("|") as ViewId[]) : []} />;
}

/** While a tab is dragged: its name at the pointer, the guides, and where it would land. */
function DragOverlay({ drag, title }: { drag: Drag; title: string }) {
  const t = drag.target;
  const box = (r: Rect) => ({ left: r.left, top: r.top, width: r.width, height: r.height });
  const guide = (r: Rect, on: boolean, side: Side | "center", key: string) => (
    <div key={key} className={cn("absolute flex items-center justify-center rounded-sm border", on ? "border-sky-300 bg-sky-500/70" : "border-sky-500/70 bg-background/90")} style={box(r)}>
      <div className={cn("bg-sky-400/80", side === "center" ? "size-3" : side === "left" || side === "right" ? "h-3.5 w-1.5" : "h-1.5 w-3.5", { left: "mr-2", right: "ml-2", up: "mb-2", down: "mt-2", center: "" }[side])} />
    </div>
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-50 cursor-grabbing" aria-hidden>
      {drag.preview && <div className={cn("absolute", t?.kind === "strip" ? "bg-sky-400" : "rounded-sm border-2 border-sky-400/70 bg-sky-500/15")} style={box(drag.preview)} />}
      {drag.compass && (["center", ...SIDES] as const).map((s) => guide(compassGuide(drag.compass!, s), t?.kind === "panel" && t.side === s, s, `c-${s}`))}
      {SIDES.map((s) => guide(edgeGuide(drag.root, s), t?.kind === "edge" && t.side === s, s, `e-${s}`))}
      <div className="absolute rounded-sm border border-sky-500/60 bg-popover px-2 py-0.5 text-xs shadow-none" style={{ left: drag.x + 12, top: drag.y + 10 }}>
        {title}
      </div>
    </div>
  );
}

function DockTree({ layout, onChange, narrow }: { layout: Layout; onChange: (fn: (l: Layout) => Layout) => void; narrow?: boolean }) {
  // on a phone: no splits, one panel with every tab of the layout (decided 12 Dec 2026)
  if (narrow) {
    const all = panels(layout.root);
    const tabs = all.flatMap((p) => p.tabs);
    const focusedPanel = all.find((p) => p.id === layout.focus) ?? all[0];
    const flat: Panel = { kind: "panel", id: "narrow", tabs, active: focusedPanel.active ?? tabs[0] ?? null };
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PanelBox p={flat} focused onChange={(fn) => onChange((l) => fn(l))} flatten />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 p-1">
      <NodeBox n={layout.root} path={[]} layout={layout} onChange={onChange} />
    </div>
  );
}

function NodeBox({ n, path, layout, onChange }: { n: DockNode; path: number[]; layout: Layout; onChange: (fn: (l: Layout) => Layout) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  if (n.kind === "panel") return <PanelBox p={n} focused={layout.focus === n.id} onChange={onChange} />;
  const row = n.dir === "row";
  // drag the line between kid i and i+1: the two share their sizes
  const drag = (i: number) => (e: React.PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const start = row ? e.clientX : e.clientY;
    const total = row ? box.width : box.height;
    const s0 = n.sizes;
    const move = (ev: PointerEvent) => {
      const d = (((row ? ev.clientX : ev.clientY) - start) / total) * 100;
      const sizes = [...s0];
      sizes[i] = s0[i] + d;
      sizes[i + 1] = s0[i + 1] - d;
      onChange((l) => resize(l, path, sizes));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // the keyboard: a line is a separator; arrows move it 2%
  const key = (i: number) => (e: React.KeyboardEvent) => {
    // the moving keys (keymap.ts): left or up shrinks the panel before, right or down grows it
    const a = actionOf(e.nativeEvent, "list");
    const d = a === "list-collapse" || a === "list-up" ? -2 : a === "list-expand" || a === "list-down" ? 2 : 0;
    if (!d) return;
    e.preventDefault();
    const sizes = [...n.sizes];
    sizes[i] += d;
    sizes[i + 1] -= d;
    onChange((l) => resize(l, path, sizes));
  };
  return (
    <div ref={ref} className={cn("flex min-h-0 min-w-0 flex-1", row ? "flex-row" : "flex-col")}>
      {n.kids.map((k, i) => (
        <Fragment key={k.kind === "panel" ? k.id : `s${i}`}>
          {i > 0 && (
            <div
              role="separator"
              aria-orientation={row ? "vertical" : "horizontal"}
              aria-valuenow={Math.round(n.sizes.slice(0, i).reduce((a, b) => a + b, 0))}
              aria-label="Resize panels"
              tabIndex={0}
              onPointerDown={drag(i - 1)}
              onKeyDown={key(i - 1)}
              className={cn("shrink-0 bg-transparent outline-none hover:bg-sky-500/40 focus-visible:bg-sky-500/60", row ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize")}
            />
          )}
          <div className="flex min-h-0 min-w-0" style={{ flex: `${n.sizes[i]} 1 0` }}>
            <NodeBox n={k} path={[...path, i]} layout={layout} onChange={onChange} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function PanelBox({ p, focused, onChange, flatten }: { p: Panel; focused: boolean; onChange: (fn: (l: Layout) => Layout) => void; flatten?: boolean }) {
  const title = useContext(TitleOf);
  const startDrag = useContext(StartDrag);
  // views shown once stay mounted (their scroll, folds and fields survive a tab switch): the Dock's, in hosts
  const mounted = useContext(KeptViews);
  const [adding, setAdding] = useState<{ left: number; top: number } | null>(null);
  // Chrome's tabs: after a close, the width stays (px) until the pointer leaves the strip or a moment passes
  const [frozen, setFrozen] = useState<number | null>(null);
  const thaw = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(thaw.current), []);
  const strip = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const openAdd = (b: HTMLElement) => {
    const r = b.getBoundingClientRect();
    setAdding({ left: Math.min(r.left, window.innerWidth - 230), top: r.bottom + 2 });
  };
  // a new empty panel (a split): its menu of views opens at once, as a split is for a new tab
  const empty = p.tabs.length === 0;
  useEffect(() => {
    if (!empty || !focused || flatten) return;
    const r = requestAnimationFrame(() => plusRef.current && openAdd(plusRef.current));
    return () => cancelAnimationFrame(r);
    // only when it becomes empty and focused, not on every render
  }, [empty, focused, flatten]);
  useEffect(() => {
    if (!focused || flatten) return;
    // after the palette that ran the command has closed and given focus back
    const onNew = () => requestAnimationFrame(() => plusRef.current && openAdd(plusRef.current));
    window.addEventListener(NEW_TAB_EVENT, onNew);
    return () => window.removeEventListener(NEW_TAB_EVENT, onNew);
  }, [focused, flatten]);
  // on a phone the panel is all panels: act on the view itself
  const act = (v: ViewId) => onChange((l) => (flatten ? openView(l, v) : activate(l, p.id, v)));
  const close = (v: ViewId) => {
    const w = strip.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(v)}"]`)?.getBoundingClientRect().width;
    if (w !== undefined) setFrozen(w);
    window.clearTimeout(thaw.current);
    thaw.current = window.setTimeout(() => setFrozen(null), 1200);
    onChange((l) => closeTab(l, v));
  };

  return (
    <section
      data-area={p.active ? title(p.active) : "Empty panel"}
      data-panel={p.id}
      data-focused={focused || undefined}
      aria-label={`${p.active ? title(p.active) : "Empty"} panel`}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-sm border bg-background", // the focused panel: its border a touch thicker (half a pixel more, inside, so nothing moves)
        focused && !flatten ? "border-sky-500/50 shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--color-sky-500)_50%,transparent)]" : "border-border/70")}
    >
      <div data-strip className="flex shrink-0 items-stretch overflow-x-auto border-b border-border/70 bg-muted/30 text-xs select-none">
        <div
          ref={strip}
          role="tablist"
          aria-label="Views in this panel"
          onPointerLeave={() => {
            if (frozen === null) return;
            window.clearTimeout(thaw.current);
            setFrozen(null);
          }}
          // every tab as wide as the widest (1fr columns in a max-content grid), or the frozen width after a close
          className="grid w-max"
          style={{ gridAutoFlow: "column", gridAutoColumns: frozen !== null ? `${frozen}px` : "minmax(0, 1fr)" }}
          onKeyDown={(e) => {
            // the strip is one Tab stop: arrows go along it and show the tab (as other tab rows)
            const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            const i = p.active ? p.tabs.indexOf(p.active) : -1;
            const to = e.key === "Home" ? p.tabs[0] : e.key === "End" ? p.tabs.at(-1) : d ? p.tabs[(i + d + p.tabs.length) % p.tabs.length] : undefined;
            if (!to) return;
            e.preventDefault();
            act(to);
            requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(to)}"] [role=tab]`)?.focus());
          }}
        >
          {p.tabs.map((v) => {
            const on = v === p.active;
            return (
              <div key={v} data-tab={v} className={cn("group flex min-w-0 items-center justify-between border-r border-border/60", on ? "bg-background text-foreground shadow-[inset_0_2px_0_var(--color-sky-500)]" : "text-muted-foreground hover:text-foreground")}>
                <button
                  type="button"
                  role="tab"
                  id={`tab-${p.id}-${v}`}
                  aria-selected={on}
                  aria-controls={`view-${p.id}-${v}`}
                  tabIndex={on ? 0 : -1}
                  onPointerDown={(e) => startDrag?.(v, p.id, e)}
                  onClick={() => act(v)}
                  onAuxClick={(e) => e.button === 1 && !flatten && close(v)}
                  className="max-w-48 min-w-0 flex-1 truncate py-1.5 pr-1 pl-3 text-left outline-none focus-visible:underline"
                >
                  {title(v)}
                </button>
                {!flatten && (
                  <button type="button" tabIndex={-1} aria-label={`Close ${title(v)}`} title="Close (Alt+W)" onClick={() => close(v)} className={cn("mr-1 shrink-0 rounded p-0.5 hover:bg-muted", on ? "opacity-60" : "opacity-0 group-hover:opacity-60")}>
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {!flatten && (
          <div className="relative flex items-center">
            <button ref={plusRef} type="button" aria-label="Open a view here" aria-expanded={!!adding} title="New tab (Alt+T)" onClick={(e) => (adding ? setAdding(null) : openAdd(e.currentTarget))} className="mx-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Plus className="size-3.5" />
            </button>
            {adding && <AddMenu at={adding} here={p} onPick={(v) => (setAdding(null), onChange((l) => moveOrOpen(l, v, p.id)))} onClose={() => setAdding(null)} />}
          </div>
        )}
        {/* a panel with no tab: no tab's × to close it with, so its own */}
        {empty && !flatten && (
          <button type="button" aria-label="Close panel" title="Close this panel" onClick={() => onChange((l) => closePanel(l, p.id))} className="mr-1 ml-auto flex items-center gap-1 self-center rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-3" /> Close panel
          </button>
        )}
      </div>
      <div data-body className="relative min-h-0 flex-1">
        {empty && !flatten && <EmptyPanel onOpen={() => plusRef.current && openAdd(plusRef.current)} onClose={() => onChange((l) => closePanel(l, p.id))} />}
        {mounted
          .filter((v) => p.tabs.includes(v))
          .map((v) => (
            <div
              key={v}
              role="tabpanel"
              id={`view-${p.id}-${v}`}
              aria-labelledby={`tab-${p.id}-${v}`}
              hidden={v !== p.active}
              ref={(el) => {
                // the view's host moves in (only when it isn't here: moving it again would reset what scrolls)
                const host = hostEls.get(v);
                if (el && host && host.parentNode !== el) el.append(host);
              }}
              className="@container absolute inset-0 overflow-auto"
            />
          ))}
      </div>
    </section>
  );
}

/** Open a view in this panel: moved here when it's open elsewhere (one copy of each). */
const moveOrOpen = (l: Layout, v: ViewId, panelId: string) => (panels(l.root).some((p) => p.tabs.includes(v)) ? moveTab(l, v, panelId) : openView(l, v, panelId));

/** + on a strip: a combobox of the views, typed to narrow (as the palette), arrows and Enter to pick. */
function AddMenu({ at, here, onPick, onClose }: { at: { left: number; top: number }; here: Panel; onPick: (v: ViewId) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [onClose]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  // the views not in this panel, matching every word typed (in the title or the group)
  const found = VIEWS.filter((v) => !here.tabs.includes(v.id) && words.every((w) => `${v.title} ${v.group}`.toLowerCase().includes(w)));
  const at0 = Math.min(sel, Math.max(0, found.length - 1));
  return (
    <div ref={ref} className="fixed z-50 flex w-56 flex-col gap-1 rounded-md border border-border bg-popover p-1" style={at}>
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="add-view-list"
        aria-activedescendant={found[at0] ? `add-view-${found[at0].id}` : undefined}
        aria-label="Open a view"
        placeholder="Type a view…"
        value={q}
        onChange={(e) => (setQ(e.target.value), setSel(0))}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          } else if (listStep(listAction(e), at0, found.length) !== null) {
            // the list keys, as in every list (lister.ts)
            e.preventDefault();
            setSel(listStep(listAction(e), at0, found.length)!);
          } else if (e.key === "Enter" && found[at0]) {
            e.preventDefault();
            onPick(found[at0].id);
          }
        }}
        className="h-7 rounded-sm border border-border bg-background px-2 text-xs outline-none focus:border-sky-500/60"
      />
      <div id="add-view-list" role="listbox" aria-label="Views" className="flex max-h-[60vh] flex-col overflow-y-auto">
        {found.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No view by that name.</p>}
        {found.map((v, i) => (
          <button
            key={v.id}
            id={`add-view-${v.id}`}
            type="button"
            role="option"
            aria-selected={i === at0}
            tabIndex={-1}
            onPointerMove={() => setSel(i)}
            onClick={() => onPick(v.id)}
            className={cn("flex items-center justify-between rounded-sm px-2 py-1 text-left text-xs", i === at0 && "bg-muted")}
          >
            {v.title}
            <span className="text-[10px] text-muted-foreground">{v.group}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EmptyPanel({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-sm text-muted-foreground">
      <p>An empty panel: open a view in it, or drag a tab here.</p>
      <div className="flex gap-2">
        <button type="button" onClick={onOpen} className="flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-foreground hover:bg-muted">
          <Plus className="size-3.5" /> Open a view
        </button>
        <button type="button" onClick={onClose} className="flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-muted hover:text-foreground">
          <X className="size-3.5" /> Close panel
        </button>
      </div>
    </div>
  );
}
