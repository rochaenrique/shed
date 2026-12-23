"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { onSaveNow } from "@/lib/save-now";

/**
 * A text field that keeps what's typed to itself and puts it in the plan after a pause
 * (`delay` ms), on blur, before Enter's action (`flush`) and when it goes away
 * (planning/replan-perf.md §8 P1.2). A keystroke then re-renders the field only, instead
 * of making a version, re-rendering the planner and re-planning.
 *
 *   const name = useDraftText(w.name, (v) => update((d) => …(v), "name-…"));
 *   <input value={name.value} onChange={name.onChange} onBlur={name.onBlur} />
 *
 * While nothing is pending the field shows `value`, so undo and outside changes show at once.
 */
export function useDraftText(value: string, commit: (v: string) => void | false, delay = 300) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const v = pending.current;
    pending.current = null;
    if (v === null) return;
    // `false`: not taken (an empty name): the field keeps showing what was typed
    if (commitRef.current(v) !== false) setDraft(null);
  }, []);

  const set = useCallback(
    (v: string) => {
      pending.current = v;
      setDraft(v);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    [flush, delay],
  );

  // the app is going away (save-now.ts)
  useEffect(() => onSaveNow(flush), [flush]);

  // gone before the pause ended (closed, collapsed): what was typed still counts
  useEffect(() => flush, [flush]);

  return {
    value: draft ?? value,
    onChange: (e: { target: { value: string } }) => set(e.target.value),
    onBlur: flush,
    flush,
  };
}
