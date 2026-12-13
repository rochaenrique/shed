"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chooseLayout, removeLayout, resetLayout, saveLayoutAs, useLayouts } from "./use-layouts";
import { keysFor } from "./keymap";
import { cn } from "@/lib/utils";

const KEY_OF: Record<string, string> = { today: "cmd:view-today", plan: "cmd:view-plan", setup: "cmd:view-schedule", review: "cmd:view-review" };

/** The header's layouts (use-layouts.ts): one per tab, and a menu to reset, save or remove one. */
export function LayoutTabs() {
  const { id, list, edited } = useLayouts();
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && (setMenu(false), setNaming(null));
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [menu]);
  const own = list.find((l) => l.id === id)?.own;
  const close = () => (setMenu(false), setNaming(null));
  return (
    <div ref={box} className="relative flex items-center gap-0.5">
      <div
        className="flex rounded-md bg-muted p-0.5 text-xs"
        role="tablist"
        aria-label="Layout"
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const i = list.findIndex((l) => l.id === id);
          const to = list[(i + d + list.length) % list.length];
          chooseLayout(to.id);
          requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-layout="${to.id}"]`)?.focus());
        }}
      >
        {list.map((l) => (
          <button
            key={l.id}
            type="button"
            role="tab"
            data-layout={l.id}
            aria-selected={id === l.id}
            tabIndex={id === l.id ? 0 : -1}
            title={KEY_OF[l.id] ? `${l.name} layout (${keysFor(KEY_OF[l.id]).join(", ")})` : `${l.name} (your layout)`}
            onClick={() => chooseLayout(l.id)}
            className={cn("rounded px-2.5 py-1", id === l.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {l.name}
            {id === l.id && edited ? <span className="text-muted-foreground" title="Changed from how it was made">*</span> : null}
          </button>
        ))}
      </div>
      <button type="button" aria-label="Layout menu" aria-expanded={menu} title="Reset, save or remove the layout" onClick={() => (menu ? close() : setMenu(true))} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
        <ChevronDown className="size-3.5" />
      </button>
      {menu && (
        <div role="menu" aria-label="Layout" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), close())} className="absolute top-full left-0 z-50 mt-1 flex w-60 flex-col gap-0.5 rounded-md border border-border bg-popover p-1 text-xs shadow-xl">
          <button type="button" role="menuitem" disabled={!edited} onClick={() => (resetLayout(), close())} className="rounded px-2 py-1.5 text-left hover:bg-muted disabled:opacity-40">
            Reset this layout
          </button>
          {naming === null ? (
            <button type="button" role="menuitem" onClick={() => setNaming("")} className="rounded px-2 py-1.5 text-left hover:bg-muted">
              Save as a new layout…
            </button>
          ) : (
            <form
              className="flex gap-1 p-1"
              onSubmit={(e) => {
                e.preventDefault();
                saveLayoutAs(naming);
                close();
              }}
            >
              <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Its name" aria-label="New layout's name" className="h-7 min-w-0 flex-1 rounded border border-border bg-transparent px-2 text-xs" />
              <button type="submit" className="rounded border border-border px-2 hover:bg-muted">
                Save
              </button>
            </form>
          )}
          {own && (
            <button type="button" role="menuitem" onClick={() => (removeLayout(id), close())} className="rounded px-2 py-1.5 text-left text-red-300 hover:bg-muted">
              Remove this layout
            </button>
          )}
          <p className="px-2 pt-1 text-[11px] text-muted-foreground">Drag tabs between panels or onto a panel&apos;s edge; + opens a view. Kept on this device.</p>
        </div>
      )}
    </div>
  );
}
