import { useSyncExternalStore } from "react";

/**
 * "Graph follows selection" (the graph's toolbar, and the palette): selecting a task pans (and, if need be,
 * zooms) the graph to it. On by default. A setting of this device, not of the plan: it is about how a view moves.
 */
const KEY = "shed.graphFollows";
const listeners = new Set<() => void>();

export function graphFollowsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setGraphFollows(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
  } catch {
    // no storage: the setting stays as it was
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};

export const useGraphFollows = () => useSyncExternalStore(subscribe, graphFollowsOn, () => true);

/** A view of the graph: a flow point (fx, fy) shows on screen at (fx * zoom + x, fy * zoom + y). */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** below this zoom a node's text can't be read */
export const READABLE_ZOOM = 0.6;
/** a node this near the edge (screen pixels) counts as not in view */
export const EDGE_MARGIN = 24;

/**
 * The viewport that shows `rect` (flow coordinates) when `view` doesn't: null when it already does, comfortably
 * (inside the margin, and big enough to read), so the graph never moves for nothing. Otherwise the node is
 * centred at the current zoom, raised to a readable one if it was smaller. A group (`frame`) is framed whole
 * instead: centred, and zoomed out only as far as it takes to fit.
 */
export function revealViewport(
  view: Viewport,
  size: { width: number; height: number },
  rect: Rect,
  opts: { frame?: boolean; minZoom?: number; maxZoom?: number } = {},
): Viewport | null {
  if (size.width <= 0 || size.height <= 0) return null;
  const minZoom = opts.minZoom ?? 0.2;
  const maxZoom = opts.maxZoom ?? 1.75;
  const { zoom } = view;
  const left = rect.x * zoom + view.x;
  const top = rect.y * zoom + view.y;
  const right = left + rect.width * zoom;
  const bottom = top + rect.height * zoom;
  const inside = left >= EDGE_MARGIN && top >= EDGE_MARGIN && right <= size.width - EDGE_MARGIN && bottom <= size.height - EDGE_MARGIN;

  let target: number;
  if (opts.frame) {
    // a group in view stays; otherwise it is framed whole: shrunk to fit if need be, never enlarged
    if (inside) return null;
    const fit = Math.min((size.width - 2 * EDGE_MARGIN) / rect.width, (size.height - 2 * EDGE_MARGIN) / rect.height);
    target = Math.max(minZoom, Math.min(zoom, fit));
  } else {
    if (inside && zoom >= READABLE_ZOOM) return null;
    target = Math.min(maxZoom, Math.max(zoom, READABLE_ZOOM));
  }
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return { zoom: target, x: size.width / 2 - cx * target, y: size.height / 2 - cy * target };
}
