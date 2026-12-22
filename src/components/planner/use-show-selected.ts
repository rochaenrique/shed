"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Keeps the selected task's row in sight: centred when the view is opened or shown again (a kept view's effects
 * run anew then), else only scrolled as far as it takes.
 */
export function useShowSelected(root: RefObject<HTMLElement | null>, id: string | null, selector: (id: string) => string) {
  const shown = useRef(false);
  const latest = useRef(selector);
  useEffect(() => {
    latest.current = selector;
  });
  useEffect(() => {
    const block: ScrollLogicalPosition = shown.current ? "nearest" : "center";
    shown.current = true;
    if (!id) return;
    const frame = requestAnimationFrame(() => root.current?.querySelector(latest.current(id))?.scrollIntoView({ block }));
    return () => cancelAnimationFrame(frame);
  }, [root, id]);
  useEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );
}
