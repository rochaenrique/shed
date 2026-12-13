"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Keycap } from "./key-hints";
import { useKeymap } from "./keymap";

/** `keys`: the keymap action whose key shows on the right (as File Pilot's menu shows Ctrl+X) */
export type FileItem = { label: string; hint?: string; keys?: string; onSelect: () => void; danger?: boolean } | "-" | { heading: string };

/**
 * The top bar's File menu: the rare things (examples, clear, import, export, text, calendar, Notion), one
 * labelled menu instead of a row of icons. Arrows move, Enter picks, Esc or a click outside closes.
 */
export function FileMenu({ items }: { items: FileItem[] }) {
  const [open, setOpen] = useState(false);
  const km = useKeymap();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const move = (by: number) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + by + all.length) % all.length]?.focus();
  };
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-muted"
      >
        File <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="File"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Tab") close(false);
          }}
          className="absolute top-full right-0 z-50 mt-1 flex max-h-[80vh] w-64 flex-col overflow-auto rounded-md border border-border bg-popover p-1 text-xs shadow-xl"
        >
          {items.map((it, i) =>
            it === "-" ? (
              <hr key={i} className="my-1 border-border/60" />
            ) : "heading" in it ? (
              <p key={i} className="px-2 pt-1 pb-0.5 text-[11px] text-muted-foreground">
                {it.heading}
              </p>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                tabIndex={-1}
                title={it.hint}
                onClick={() => {
                  close();
                  it.onSelect();
                }}
                className={`flex items-center justify-between gap-3 rounded px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:bg-muted ${it.danger ? "text-red-300" : ""}`}
              >
                {it.label}
                {it.keys && km.keys(it.keys)[0] && <Keycap combo={km.keys(it.keys)[0]} className="text-muted-foreground" />}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
