"use client";

import { Search, X } from "lucide-react";
import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { fold } from "@/core/task-query";
import { FindMarks } from "./mark-find";
import { Asleep } from "./selection-slot";

/**
 * Find in the view you're in (command "Find in this view", Ctrl+F): a box over the view that narrows what it
 * shows, so a task is found where it is rather than among every task. Words in any order. Enter or Down goes to
 * the first match; Esc clears it and closes.
 */
const EVENT = "shed:view-find";
export type FindView = "today" | "tasks" | "week" | "review" | "routine" | "calendar" | "timeline" | "graph";
export const FIND_VIEWS: readonly string[] = ["today", "tasks", "week", "review", "routine", "calendar", "timeline", "graph"] satisfies FindView[];
/**
 * Puts the keys in a search box, its text selected. A command run from the palette comes before the palette
 * has closed, and closing hands the focus back to where it was; and a box may not be ready yet (a list that was
 * shown as text). Then the box takes it a moment later.
 */
export function focusSearch(box: () => HTMLInputElement | null | undefined) {
  const take = () => {
    const el = box();
    el?.focus();
    el?.select();
  };
  const wait = !!document.querySelector('[data-slot="dialog-content"]') || (box()?.disabled ?? true);
  take();
  if (wait) for (const ms of [60, 250]) setTimeout(() => document.activeElement !== box() && take(), ms);
}
export const findInView = (view: FindView) => window.dispatchEvent(new CustomEvent(EVENT, { detail: view }));

/** The views that draw blocks: their search also offers every block of an exact task, project or event (mark-find.tsx). */
const BLOCK_VIEWS: FindView[] = ["today", "week", "timeline", "calendar"];

export function matchesFind(query: string, ...texts: (string | undefined)[]): boolean {
  const all = fold(texts.filter(Boolean).join(" "));
  return fold(query)
    .split(/\s+/)
    .every((w) => all.includes(w));
}

/**
 * `first`: what Enter goes to: the first thing in `within` matching the selector (with several, the first one that
 * finds something), or a function that goes there itself (the graph, whose keys are one Tab stop).
 */
export function useViewFind(view: FindView, within: RefObject<HTMLElement | null>, first: string | string[] | ((query: string) => void) = "button, input, [tabindex]") {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const asleep = useContext(Asleep);
  useEffect(() => {
    if (asleep) return;
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== view) return;
      if (document.activeElement !== input.current) back.current = document.activeElement as HTMLElement | null;
      // drawn and focused before the next key: what's typed right after goes in it
      flushSync(() => setOpen(true));
      focusSearch(() => input.current);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [view, asleep]);
  const close = () => {
    setOpen(false);
    setQuery("");
    if (back.current?.isConnected) back.current.focus();
  };
  const bar = open ? (
    <div className="sticky top-0 z-10 flex flex-col gap-1 rounded-md border border-sky-500/50 bg-background px-2 py-1">
      <div className="flex items-center gap-1.5">
      <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
          } else if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            e.stopPropagation();
            if (typeof first === "function") first(query.trim());
            else
              for (const s of [first].flat()) {
                const el = within.current?.querySelector<HTMLElement>(s);
                if (el) return el.focus();
              }
          }
        }}
        aria-label="Find in this view"
        placeholder="Find here… (Esc to close)"
        className="min-w-0 flex-1 bg-transparent text-sm outline-none"
      />
      <button type="button" aria-label="Close find" onClick={close} className="text-muted-foreground hover:text-foreground">
        <X className="size-3.5" />
      </button>
      </div>
      {BLOCK_VIEWS.includes(view) && query.trim().length > 1 && <FindMarks match={(name) => matchesFind(query, name)} onPick={close} />}
    </div>
  ) : null;
  /** forgets the search, the keys staying where they are */
  const clear = () => {
    setOpen(false);
    setQuery("");
  };
  return { query: query.trim(), bar, close, clear };
}
