"use client";

import { useEffect, useRef, useState } from "react";
import { chooseLayout, layoutList, moveLayout, renameLayout } from "@/logic/layouts";
import { useLayouts } from "./use-layouts";
import { useKeymap } from "./use-stores";
import { cn } from "@/lib/utils";

/** Alt+1… go to the layout in that place (ids kept from when the layouts were modes, so changed keys still apply). */
export const LAYOUT_KEYS = ["cmd:view-today", "cmd:view-plan", "cmd:view-schedule", "cmd:view-review"];

/** "Rename the layout" from the palette: the current tab's name becomes a box. */
const RENAME_EVENT = "shed:layout-rename";
export const startLayoutRename = () => window.dispatchEvent(new Event(RENAME_EVENT));

/**
 * The title bar's window layouts (logic/layouts.ts): a tab each, double-click to rename, drag to reorder. The
 * rest (new, save, restore, duplicate, remove) is in the Layout menu and the palette, with its keys.
 */
export function LayoutTabs() {
  const { id, list, edited } = useLayouts();
  const km = useKeymap();
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const rename = (layoutId: string) => {
    setNaming({ id: layoutId, text: layoutList().find((l) => l.id === layoutId)?.name ?? "" });
  };
  useEffect(() => {
    const on = () => rename(id);
    window.addEventListener(RENAME_EVENT, on);
    return () => window.removeEventListener(RENAME_EVENT, on);
  });
  const finish = (keep: boolean) => {
    if (naming && keep) renameLayout(naming.id, naming.text);
    setNaming(null);
  };
  // drag a tab along the bar: it takes the place of the tab under the pointer as it goes
  const startDrag = (layoutId: string, e: React.PointerEvent) => {
    if (e.button !== 0 || naming) return;
    const x0 = e.clientX;
    let on = false;
    const move = (ev: PointerEvent) => {
      if (!on && Math.abs(ev.clientX - x0) < 5) return;
      on = true;
      setDragging(layoutId);
      const els = [...(tabs.current?.querySelectorAll<HTMLElement>("[data-layout]") ?? [])];
      const to = els.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return ev.clientX >= r.left && ev.clientX < r.right;
      });
      if (to >= 0 && els[to].dataset.layout !== layoutId) moveLayout(layoutId, to);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keyOf = (cmd: string) => km.keys(cmd)[0];
  return (
    <div className="flex items-center">
      <div
        ref={tabs}
        className="flex rounded-sm text-xs"
        role="tablist"
        aria-label="Layouts"
        onKeyDown={(e) => {
          if (naming) return;
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const i = list.findIndex((l) => l.id === id);
          const to = list[(i + d + list.length) % list.length];
          chooseLayout(to.id);
          requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>(`[data-layout="${to.id}"]`)?.focus());
        }}
      >
        {list.map((l, i) =>
          naming?.id === l.id ? (
            <input
              key={l.id}
              data-layout={l.id}
              autoFocus
              value={naming.text}
              aria-label="Layout name"
              onChange={(e) => setNaming({ ...naming, text: e.target.value })}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => finish(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  finish(true);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  finish(false);
                }
              }}
              size={Math.max(4, naming.text.length + 1)}
              className="h-6 rounded-sm border border-sky-500/60 bg-background px-2 text-xs text-foreground outline-none"
            />
          ) : (
            <button
              key={l.id}
              type="button"
              role="tab"
              data-layout={l.id}
              aria-selected={id === l.id}
              tabIndex={id === l.id ? 0 : -1}
              title={`${l.name}${LAYOUT_KEYS[i] && keyOf(LAYOUT_KEYS[i]) ? ` (${keyOf(LAYOUT_KEYS[i])})` : ""} · double-click to rename, drag to move`}
              onPointerDown={(e) => startDrag(l.id, e)}
              onClick={() => chooseLayout(l.id)}
              onDoubleClick={() => rename(l.id)}
              className={cn("h-6 rounded-sm px-2 whitespace-nowrap", id === l.id ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground", dragging === l.id && "opacity-60")}
            >
              {l.name}
              {id === l.id && edited ? <span className="text-muted-foreground" title="Changed since it was saved: Save keeps it, Restore goes back">*</span> : null}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
