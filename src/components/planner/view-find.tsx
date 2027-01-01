"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { flushSync } from "react-dom";
import { matchesFind } from "@/logic/find";
import { litFind } from "@/logic/lit";
import { cn } from "@/lib/utils";
import { actionOf, isKey } from "@/logic/keymap";
import { useKeymap } from "./use-stores";
import { useLits } from "./lit";
import { FindMarks } from "./mark-find";
import { Asleep } from "./selection-slot";

/**
 * Find in the view you're in (command "Find in this view", Ctrl+F): a box over the view that points at what matches
 * and goes from match to match, the keys staying in the box. Words in any order. The key that opened it, Enter and
 * F3 go to the next match, Shift+Enter and Shift+F3 to the one before (with the Emacs keys Ctrl+S and Ctrl+R), round
 * and round; Down puts the keys on the match, the search staying. Esc closes it and leaves you at the match, or where
 * you were when nothing was searched. What a view does with the rest is its own: Tasks keeps it, Today and Review
 * leave it out, the grids and the graph fade it.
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
/** What a view's search is asked: open it, go to the next match or the one before, or put the keys on the match. */
export type FindAsk = "open" | "next" | "prev" | "match" | "clear";
/** The commands that ask it (commands.ts). */
export const FIND_COMMANDS: Record<string, FindAsk> = { "find-in-view": "open", "find-next": "next", "find-prev": "prev", "find-match": "match" };
export const findInView = (view: FindView, ask: FindAsk = "open") => window.dispatchEvent(new CustomEvent(EVENT, { detail: { view, ask } }));

/** The views that draw blocks: their search also offers every block of an exact task, project or event (mark-find.tsx). */
const BLOCK_VIEWS: FindView[] = ["today", "week", "timeline", "calendar"];

/** How a view's matches are found, when they aren't simply what's drawn with `data-found`. */
export interface FindHow {
  /** what a match looks like on the page (without `keys`); `data-found-at` on it, a number, puts them in order */
  sel?: string;
  /** every match in order, drawn or not (a folded group's, a month far off); `el` finds one's element */
  keys?: string[];
  el?: (key: string) => HTMLElement | null | undefined;
  /** the one a new search starts at (without it: the first drawn as `data-found="ahead"`, else the first) */
  start?: string;
  /** brings one in sight before it is drawn; true: there's no more to scroll (the graph pans, and must never be scrolled) */
  reveal?: (key: string) => void | true;
  /** gives one the keys, when that takes more than focusing its element */
  focus?: (key: string) => void;
  /** the search closes on this match: what the view must do for it to stay in sight */
  leave?: (key: string, el: HTMLElement | null) => void;
  /** the box is there before anything is searched, saying this; Enter on the only match puts the keys on it */
  always?: string;
}

const FOCUSABLE = 'button:not([data-keylist-aside] button), a[href], input, [tabindex]';
/** A section of Review gives the keys to the first thing in it, and has them itself only when there is none. */
const focusableIn = (el: HTMLElement) => (el.matches(FOCUSABLE) && !el.matches("[data-review-section]") ? el : (el.querySelector<HTMLElement>(FOCUSABLE) ?? (el.matches(FOCUSABLE) ? el : null)));

/** The matches drawn, in order. */
function drawnMatches(root: HTMLElement | null, sel: string): HTMLElement[] {
  const at = (el: HTMLElement) => (el.dataset.foundAt === undefined ? Infinity : Number(el.dataset.foundAt));
  const all = [...(root?.querySelectorAll<HTMLElement>(sel) ?? [])];
  return all.some((el) => el.dataset.foundAt !== undefined) ? all.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))) : all;
}
const firstAhead = (els: HTMLElement[]) => Math.max(0, els.findIndex((el) => el.dataset.found === "ahead"));

/** The search's own state: a view that works out its matches from the query has this first, then `useFindMoves`. */
export function useFindBox(view: FindView) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  // the match gone to; none: the one a new search starts at
  const [at, setAt] = useState<string | null>(null);
  /** forgets the search, the keys staying where they are */
  const clear = () => {
    setOpen(false);
    setText("");
    setAt(null);
  };
  const query = open ? text.trim() : "";
  const lits = useLits(() => litFind(query), [query]);
  return { view, open, text, query, /** the letters it matched, for the names around (lit.tsx) */ lits, at, setOpen, setText, setAt, clear };
}

export function useFindMoves(box: ReturnType<typeof useFindBox>, within: RefObject<HTMLElement | null>, how: FindHow = {}) {
  const { view, open, query, text } = box;
  const km = useKeymap();
  const asleep = useContext(Asleep);
  const input = useRef<HTMLInputElement>(null);
  // where the keys were, and whether the search has gone somewhere since
  const back = useRef<HTMLElement | null>(null);
  const went = useRef(false);
  // the search before, and its match: next and previous go on from there
  const last = useRef<{ text: string; at: string | null } | null>(null);
  const [moves, setMoves] = useState(0);

  // the matches: the view's list, else what's drawn (counted again whenever that changes)
  const sel = how.sel ?? "[data-found]";
  const watch = !!query && !how.keys;
  const subscribe = (changed: () => void) => {
    const root = within.current;
    if (!watch || !root) return () => {};
    const ob = new MutationObserver(changed);
    ob.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-found"] });
    return () => ob.disconnect();
  };
  const drawn = useSyncExternalStore(
    subscribe,
    () => {
      if (!watch) return "0 0";
      const els = drawnMatches(within.current, sel);
      return `${els.length} ${firstAhead(els)}`;
    },
    () => "0 0",
  );
  const [count, ahead] = drawn.split(" ").map(Number);
  const keys = !query ? [] : (how.keys ?? Array.from({ length: count }, (_, i) => String(i)));
  const start = how.keys ? (how.start ?? keys[0]) : String(ahead);
  const current = !keys.length ? null : box.at !== null && keys.includes(box.at) ? box.at : start;
  const elOf = (key: string): HTMLElement | null => (how.keys ? how.el?.(key) : drawnMatches(within.current, sel)[Number(key)]) ?? null;

  const latest = useRef({ box, how, current, elOf });
  useLayoutEffect(() => {
    latest.current = { box, how, current, elOf };
  });

  // the match gone to is marked where it's drawn, now or once scrolled to
  useEffect(() => {
    if (current === null) return;
    let on: HTMLElement | null = null;
    const mark = () => {
      const el = latest.current.elOf(current);
      if (el === on) return;
      on?.removeAttribute("data-find-current");
      on = el;
      on?.setAttribute("data-find-current", "");
    };
    mark();
    const ob = new MutationObserver(mark);
    if (within.current) ob.observe(within.current, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-found"] });
    return () => {
      ob.disconnect();
      on?.removeAttribute("data-find-current");
    };
  }, [current, query, within]);

  /** Does something with a match's element, waiting for it to be drawn; a newer one takes its place. */
  const waiting = useRef(0);
  const onceDrawn = useCallback((key: string, then: (el: HTMLElement) => void) => {
    const n = ++waiting.current;
    const go = (tries: number) => {
      if (waiting.current !== n) return;
      const el = latest.current.elOf(key);
      if (el) then(el);
      else if (tries > 0) requestAnimationFrame(() => go(tries - 1));
    };
    go(20);
  }, []);
  // typing and moving bring the match in sight
  useEffect(() => {
    if (!query || current === null) return;
    if (latest.current.how.reveal?.(current)) return;
    onceDrawn(current, (el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }, [query, current, moves, onceDrawn]);

  const go = (dir: 1 | -1) => {
    const { box, how } = latest.current;
    const els = how.keys ? [] : drawnMatches(within.current, how.sel ?? "[data-found]");
    const list = how.keys ?? els.map((_, i) => String(i));
    if (!list.length) return;
    const from = Math.max(0, list.indexOf(box.at !== null && list.includes(box.at) ? box.at : how.keys ? (how.start ?? list[0]) : String(firstAhead(els))));
    went.current = true;
    box.setAt(list[(from + dir + list.length) % list.length]);
    setMoves((n) => n + 1);
  };
  /** Opens the box (or goes back to it), the keys in it. */
  const enter = (again?: { text: string; at: string | null } | null) => {
    if (document.activeElement !== input.current) {
      back.current = document.activeElement as HTMLElement | null;
      went.current = false;
    }
    // drawn and focused before the next key: what's typed right after goes in it
    flushSync(() => {
      box.setOpen(true);
      if (!again) return;
      box.setText(again.text);
      box.setAt(again.at);
    });
    if (document.activeElement !== input.current) focusSearch(() => input.current);
  };
  /** Next or previous; with nothing searched, the last search goes on from where it was left. */
  const step = (dir: 1 | -1) => {
    const again = query ? null : last.current;
    enter(again);
    if (query || again) go(dir);
  };
  /** The keys on the match, the search staying as it is. */
  const toMatch = () => {
    if (current === null) return;
    const take = () => {
      if (how.focus) return how.focus(current);
      onceDrawn(current, (el) => focusableIn(el)?.focus());
    };
    const wait = !!document.querySelector('[data-slot="dialog-content"]');
    take();
    // run from the palette: it hands the focus back as it closes
    if (wait) setTimeout(take, 250);
  };
  const close = (stay = false) => {
    const key = went.current && !stay ? current : null;
    const el = key === null ? null : elOf(key);
    if (query) last.current = { text, at: current };
    if (key !== null) how.leave?.(key, el);
    box.clear();
    // a match that can't have the keys (a class in the Week) stays in sight, and they go back where they were
    if (key === null || (el && !how.focus && !focusableIn(el))) {
      if (back.current?.isConnected && back.current !== document.body) back.current.focus();
      else input.current?.blur();
    } else if (how.focus) how.focus(key);
    else if (el) {
      focusableIn(el)!.focus({ preventScroll: true });
    } else onceDrawn(key, (x) => focusableIn(x)?.focus());
    // what the search left out is back around it
    if (el && !how.focus) requestAnimationFrame(() => el.isConnected && el.scrollIntoView({ block: "nearest", inline: "nearest" }));
  };

  const answer = useRef<(ask: FindAsk) => void>(() => {});
  useLayoutEffect(() => {
    answer.current = (ask) => (ask === "clear" ? box.clear() : ask === "open" ? enter() : ask === "match" ? toMatch() : step(ask === "next" ? 1 : -1));
  });
  useEffect(() => {
    if (asleep) return;
    const on = (e: Event) => {
      const { view: to, ask } = (e as CustomEvent<{ view: FindView; ask: FindAsk }>).detail;
      if (to === view) answer.current(ask);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [view, asleep]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const ne = e.nativeEvent;
    if (ne.isComposing) return;
    const a = actionOf(ne, "find");
    if (e.key === "Escape") close();
    // the key that opened it goes on, as in Emacs
    else if (how.always && e.key === "Enter" && !e.shiftKey && keys.length === 1) toMatch();
    else if (a === "find-box-next" || isKey(ne, "cmd:find-in-view") || isKey(ne, "cmd:find-next")) step(1);
    else if (a === "find-box-prev" || isKey(ne, "cmd:find-prev")) step(-1);
    else if (a === "find-box-match" || isKey(ne, "cmd:find-match")) toMatch();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const hint = (box: string, cmd: string) => [...new Set([...km.keys(box), ...km.keys(cmd)])].join(", ");
  const move = (dir: 1 | -1) => (
    <button
      type="button"
      aria-label={dir === 1 ? "Next match" : "Previous match"}
      title={`${dir === 1 ? "Next match" : "Previous match"} (${dir === 1 ? hint("find-box-next", "cmd:find-next") : hint("find-box-prev", "cmd:find-prev")})`}
      disabled={!keys.length}
      // the keys stay in the box
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => step(dir)}
      className="text-muted-foreground hover:text-foreground disabled:opacity-30"
    >
      {dir === 1 ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
    </button>
  );
  const bar = open || how.always ? (
    <div className={cn("sticky top-0 z-10 flex flex-col gap-1 rounded-md border bg-background px-2 py-1", how.always && !query ? "border-border focus-within:border-sky-500/50" : "border-sky-500/50")}>
      <div className="flex items-center gap-1.5">
      <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        ref={input}
        value={text}
        onChange={(e) => {
          went.current = true;
          box.setText(e.target.value);
          box.setAt(null);
        }}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          // a box that is always there, gone to by hand
          if (open) return;
          back.current = e.relatedTarget as HTMLElement | null;
          went.current = false;
          box.setOpen(true);
        }}
        aria-label="Find in this view"
        placeholder={how.always ?? "Find here… (Esc to close)"}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none"
      />
      {query && (
        <span role="status" data-testid="find-count" className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {current === null ? "no match" : `${keys.indexOf(current) + 1} of ${keys.length}`}
        </span>
      )}
      {(!how.always || query) && (
        <>
          {move(-1)}
          {move(1)}
          <button type="button" aria-label="Close find" onClick={() => close()} className="text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </>
      )}
      </div>
      {BLOCK_VIEWS.includes(view) && query.length > 1 && <FindMarks match={(name) => matchesFind(query, name)} onPick={() => close(true)} />}
    </div>
  ) : null;
  return { bar, current };
}

/** Find for a view whose matches are what it draws with `data-found` (or `how.sel`). */
export function useViewFind(view: FindView, within: RefObject<HTMLElement | null>, how?: FindHow) {
  const box = useFindBox(view);
  const { bar, current } = useFindMoves(box, within, how);
  return { query: box.query, lits: box.lits, bar, current, clear: box.clear };
}
