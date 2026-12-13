"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { addLayout, chooseLayout, layoutList, moveLayout, removeLayout, renameLayout, resetLayout, restoreDefaultLayouts, saveLayout, useLayouts } from "./use-layouts";
import { Keycap } from "./key-hints";
import { useKeymap } from "./keymap";
import { cn } from "@/lib/utils";

/** Alt+1… go to the layout in that place (ids kept from when the layouts were modes, so changed keys still apply). */
export const LAYOUT_KEYS = ["cmd:view-today", "cmd:view-plan", "cmd:view-schedule", "cmd:view-review"];

/** "Rename the layout" from the palette: the current tab's name becomes a box. */
const RENAME_EVENT = "shed:layout-rename";
export const startLayoutRename = () => window.dispatchEvent(new Event(RENAME_EVENT));

/**
 * The header's window layouts (use-layouts.ts): a tab each, double-click to rename, drag to reorder; + adds
 * an empty one; the menu saves, restores, renames, duplicates or removes the current one.
 */
export function LayoutTabs() {
  const { id, list, edited, missing } = useLayouts();
  const km = useKeymap();
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [menu]);
  const rename = (layoutId: string) => {
    setMenu(false);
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
  const item = (label: string, run: () => void, opts: { cmd?: string; disabled?: boolean; danger?: boolean } = {}) => (
    <button
      type="button"
      role="menuitem"
      disabled={opts.disabled}
      onClick={() => (run(), setMenu(false))}
      className={cn("flex items-center justify-between gap-3 rounded-sm px-2 py-1 text-left hover:bg-muted disabled:pointer-events-none disabled:opacity-40", opts.danger && "text-red-300")}
    >
      {label}
      {opts.cmd && keyOf(opts.cmd) && <Keycap combo={keyOf(opts.cmd)} />}
    </button>
  );
  return (
    <div ref={box} className="relative flex items-center gap-0.5">
      <div
        ref={tabs}
        className="flex rounded-sm bg-muted p-0.5 text-xs"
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
              className="rounded-sm border border-sky-500/60 bg-background px-2 py-0.5 text-xs text-foreground outline-none"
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
              className={cn("rounded-sm px-2.5 py-1 whitespace-nowrap", id === l.id ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground", dragging === l.id && "opacity-60")}
            >
              {l.name}
              {id === l.id && edited ? <span className="text-muted-foreground" title="Changed since it was saved: Save keeps it, Restore goes back">*</span> : null}
            </button>
          ),
        )}
      </div>
      <button type="button" aria-label="New layout" title={`New layout${keyOf("cmd:layout-new") ? ` (${keyOf("cmd:layout-new")})` : ""}`} onClick={() => rename(addLayout())} className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
        <Plus className="size-3.5" />
      </button>
      <button type="button" aria-label="Layout menu" aria-expanded={menu} title="Save, restore, rename or remove the layout" onClick={() => setMenu(!menu)} className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
        <ChevronDown className="size-3.5" />
      </button>
      {menu && (
        <div role="menu" aria-label="Layout" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setMenu(false))} className="absolute top-full left-0 z-50 mt-1 flex w-56 flex-col rounded-sm border border-border bg-popover p-1 text-xs">
          {item("Save layout", () => saveLayout(), { cmd: "cmd:layout-save", disabled: !edited })}
          {item("Restore layout", () => resetLayout(), { cmd: "cmd:layout-reset", disabled: !edited })}
          <div className="my-1 border-t border-border/70" />
          {item("Rename…", () => rename(id), { cmd: "cmd:layout-rename" })}
          {item("Duplicate", () => rename(addLayout({ copy: true })), { cmd: "cmd:layout-duplicate" })}
          {item("Remove", () => removeLayout(), { cmd: "cmd:layout-remove", disabled: list.length < 2, danger: true })}
          {missing && (
            <>
              <div className="my-1 border-t border-border/70" />
              {item("Bring back Today, Plan, Setup, Review", restoreDefaultLayouts, { cmd: "cmd:layout-defaults" })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
