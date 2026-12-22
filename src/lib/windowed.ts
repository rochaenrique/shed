"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/**
 * Windowing for the views that go on for years (the Calendar's Days, the Timeline, the heat map, the weekly bars):
 * only what's in and near sight is rendered, with the rest's room kept by padding. Everything is laid out at known
 * offsets (pixels), so where a date is doesn't depend on it being rendered.
 */

/** Where each item starts: `n + 1` offsets, the last one the end of them all. */
export function offsetsOf(n: number, size: (i: number) => number): number[] {
  const out = [0];
  for (let i = 0; i < n; i++) out.push(out[i] + size(i));
  return out;
}

/** The item at a position (the last one starting at or before it), within the list. */
export function itemAt(offsets: number[], at: number): number {
  let lo = 0;
  let hi = Math.max(0, offsets.length - 2);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The items a stretch of pixels touches: [first, one past the last]. */
export function itemsIn(offsets: number[], span: Span): [number, number] {
  const n = offsets.length - 1;
  if (n <= 0) return [0, 0];
  return [itemAt(offsets, span.from), itemAt(offsets, Math.max(span.from, span.to - 1)) + 1];
}

export interface Span {
  from: number;
  to: number;
}

/** What a view with no size yet (a test, a hidden tab) is taken to show. */
const UNSIZED = 1200;

/**
 * The box that scrolls the element on that axis (itself, when it is one). A box that only scrolls sideways must say
 * `overflow-y-hidden`: with `overflow-x-auto` alone the browser makes it one that scrolls down too.
 */
export function scrollerOf(el: HTMLElement, axis: "x" | "y"): HTMLElement {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) {
    const o = getComputedStyle(e)[axis === "x" ? "overflowX" : "overflowY"];
    if (o === "auto" || o === "scroll") return e;
  }
  return document.documentElement;
}

/**
 * The part of an element in sight on one axis, in its own pixels, with `over` more on both sides. It moves in
 * steps, so scrolling a little renders nothing.
 */
export function useSeen(ref: RefObject<HTMLElement | null>, axis: "x" | "y", over = 500, step = 250): Span {
  const [span, setSpan] = useState<Span>({ from: 0, to: UNSIZED });
  const now = useRef(span);
  const watching = useRef<{ el: HTMLElement; stop: () => void } | null>(null);
  // the element can come and go (a view's other shape): after each render, the one that's there is watched
  useLayoutEffect(() => {
    const el = ref.current;
    if (watching.current?.el === el) return;
    watching.current?.stop();
    watching.current = null;
    if (!el) return;
    let watched: HTMLElement | null = null;
    const sizes = new ResizeObserver(() => measure(false));
    const measure = (scrolling: boolean) => {
      const box = scrollerOf(el, axis);
      if (box !== watched) {
        if (watched) sizes.unobserve(watched);
        watched = box;
        sizes.observe(box);
      }
      const e = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const size = axis === "x" ? b.width : b.height;
      // hidden: what it showed stays, for when it's back
      if (!size) return;
      const start = axis === "x" ? b.left - e.left : b.top - e.top;
      const next = { from: Math.max(0, Math.floor((start - over) / step) * step), to: Math.max(step, Math.ceil((start + size + over) / step) * step) };
      if (next.from === now.current.from && next.to === now.current.to) return;
      // a jump past what's rendered is drawn before the next frame, not a blank first
      const blank = scrolling && (start < now.current.from || start + size > now.current.to);
      now.current = next;
      if (blank) flushSync(() => setSpan(next));
      else setSpan(next);
    };
    // any box around it may scroll it (scroll events don't bubble, they can be captured)
    const onScroll = (ev: Event) => (ev.target as Node).contains(el) && measure(true);
    measure(false);
    sizes.observe(el);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const stop = () => {
      sizes.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
    watching.current = { el, stop };
  });
  useLayoutEffect(
    () => () => {
      watching.current?.stop();
      watching.current = null;
    },
    [],
  );
  return span;
}

/** Scrolls the least that brings `at`..`at + size` (pixels in `el`) in sight, or puts it at the start. `pad`: covered at the box's start (a sticky header or column). */
export function revealAt(el: HTMLElement, axis: "x" | "y", at: number, size: number, where: "nearest" | "start" = "nearest", pad = 0) {
  const box = scrollerOf(el, axis);
  const e = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const [start, seen] = axis === "x" ? [b.left - e.left, b.width] : [b.top - e.top, b.height];
  if (!seen) return;
  let by = 0;
  if (where === "start" || at < start + pad) by = at - start - pad;
  else if (at + size > start + seen) by = Math.min(at + size - start - seen, at - start - pad);
  if (by) box[axis === "x" ? "scrollLeft" : "scrollTop"] += by;
}

/**
 * Rows of their own heights (a week of the Calendar is as tall as its fullest day): `guess` until a row has been
 * rendered, then what it measured. A row above what's in sight that turns out taller or shorter moves the scroll
 * by as much, so nothing in sight jumps. `row(i)` is the rendered row's ref.
 */
export function useRows(ref: RefObject<HTMLElement | null>, keys: string[], guess: number, pad = 0) {
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const offsets = offsetsOf(keys.length, (i) => heights.get(keys[i]) ?? guess);
  const seen = useSeen(ref, "y");
  const [first, end] = itemsIn(offsets, seen);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render: what was drawn is measured, and set only when it differs
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = scrollerOf(el, "y");
    const top = box.getBoundingClientRect().top - el.getBoundingClientRect().top + pad;
    let next: Map<string, number> | null = null;
    let shift = 0;
    for (const row of el.querySelectorAll<HTMLElement>(":scope > [data-row]")) {
      const key = row.dataset.row!;
      const h = row.getBoundingClientRect().height;
      const had = heights.get(key) ?? guess;
      if (!h || Math.abs(h - had) < 0.1) continue;
      (next ??= new Map(heights)).set(key, h);
      const i = keys.indexOf(key);
      if (offsets[i] + had <= top + 1) shift += h - had;
    }
    if (!next) return;
    if (shift) box.scrollTop += shift;
    setHeights(next);
  });
  return { offsets, first, end };
}

/**
 * A grid whose cell with the keys may be scrolled out of what's rendered: the keys stay on the grid (`ref`, focusable
 * with tabIndex -1), so the next arrow goes on from there. Spread what it returns on the grid.
 */
export function useKeepKeys(ref: RefObject<HTMLElement | null>) {
  const had = useRef(false);
  useLayoutEffect(() => {
    if (had.current && document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  });
  return {
    tabIndex: -1,
    onFocus: () => void (had.current = true),
    // gone with its cell, not left for somewhere else
    onBlur: (e: React.FocusEvent) => void (had.current = !e.relatedTarget && !e.target.isConnected),
  };
}
