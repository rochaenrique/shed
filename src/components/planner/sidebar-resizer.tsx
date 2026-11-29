"use client";

import { useState } from "react";

const KEY = "shed.sidebarWidth";
export const SIDEBAR_DEFAULT = 352; // 22rem
const MIN = 280;
const maxWidth = () => Math.max(MIN, Math.min(900, Math.round(window.innerWidth * 0.6)));
const clamp = (w: number) => Math.max(MIN, Math.min(maxWidth(), Math.round(w)));

/** Sidebar width in px, remembered in localStorage. Only read on the client (the planner renders after load). */
export function useSidebarWidth() {
  const [width, setWidthState] = useState(() => {
    if (typeof window === "undefined") return SIDEBAR_DEFAULT;
    const saved = Number(localStorage.getItem(KEY));
    return saved ? clamp(saved) : SIDEBAR_DEFAULT;
  });
  const setWidth = (w: number) => {
    const c = clamp(w);
    setWidthState(c);
    localStorage.setItem(KEY, String(c));
  };
  return [width, setWidth] as const;
}

/**
 * Vertical drag handle between the sidebar and the main area (desktop layout
 * only). Drag to resize, arrow keys for 16px steps, double-click to reset.
 */
export function SidebarResizer({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const [drag, setDrag] = useState<{ x: number; w: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      aria-valuemin={MIN}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      className="group relative hidden w-1.5 shrink-0 cursor-col-resize touch-none outline-none lg:block"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ x: e.clientX, w: width });
      }}
      onPointerMove={(e) => drag && onChange(drag.w + e.clientX - drag.x)}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
      onDoubleClick={() => onChange(SIDEBAR_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(width - 16);
        if (e.key === "ArrowRight") onChange(width + 16);
      }}
    >
      {/* the visible border; highlights on hover, focus and while dragging */}
      <div
        className={`absolute inset-y-0 left-0 w-px transition-colors group-hover:w-0.5 group-hover:bg-primary/60 group-focus-visible:bg-primary ${drag ? "w-0.5 bg-primary" : "bg-border/70"}`}
      />
    </div>
  );
}

const COLLAPSED_KEY = "shed.sidebarCollapsed";

/** Whether the sidebar is folded away, remembered in localStorage. */
export function useSidebarCollapsed() {
  const [collapsed, setState] = useState(() => typeof window !== "undefined" && localStorage.getItem(COLLAPSED_KEY) === "1");
  const setCollapsed = (c: boolean) => {
    setState(c);
    localStorage.setItem(COLLAPSED_KEY, c ? "1" : "0");
  };
  return [collapsed, setCollapsed] as const;
}
