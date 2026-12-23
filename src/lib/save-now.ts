import { flushSync } from "react-dom";

/**
 * Saving without the pause (DESIGN §5.2). The plan is saved a moment after an edit, and a text field puts what is
 * typed in the plan a moment after that; both are due at once when the app goes away: a reload, a closed tab, Quit.
 */
export interface Saver<T> {
  /** the latest state: saved after the pause, or at once by `flush` */
  change(v: T): void;
  /** saves what waits; done when it, and any save already running, has ended */
  flush(): Promise<void>;
}

/** One save at a time, in order; `save` failing is its own to report. */
export function createSaver<T>(save: (v: T) => Promise<void>, delay = 300): Saver<T> {
  let waiting: { v: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  const flush = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!waiting) return running ?? Promise.resolve();
    const { v } = waiting;
    waiting = null;
    // started at once when nothing runs: a page that is going away has no later
    const mine: Promise<void> = (running ? running.then(() => save(v)) : save(v)).catch(() => {}).then(() => {
      if (running === mine) running = null;
    });
    return (running = mine);
  };
  return {
    change(v) {
      waiting = { v };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), delay);
    },
    flush,
  };
}

const typed = new Set<() => void>();
/** A field with text not in the plan yet: `put` puts it there. Returns the way to take it back off the list. */
export function onSaveNow(put: () => void): () => void {
  typed.add(put);
  return () => void typed.delete(put);
}

const savers = new Set<Saver<never>>();
/** Saves with `saver` whenever the page goes away, and on `saveNow`. */
export function saveOnLeave<T>(saver: Saver<T>): () => void {
  const s = saver as unknown as Saver<never>;
  savers.add(s);
  const leave = () => void saveNow();
  const hidden = () => document.visibilityState === "hidden" && leave();
  // the first is the earliest and leaves the most time; a phone may only ever say the last
  window.addEventListener("beforeunload", leave);
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    savers.delete(s);
    window.removeEventListener("beforeunload", leave);
    window.removeEventListener("pagehide", leave);
    document.removeEventListener("visibilitychange", hidden);
    void saver.flush();
  };
}

/** Everything typed or changed is saved now; done when it is written, or after `limit` ms. */
export async function saveNow(limit = 3000): Promise<void> {
  // rendered at once, so the savers have it before they're asked
  if (typed.size) flushSync(() => [...typed].forEach((put) => put()));
  const all = Promise.all([...savers].map((s) => s.flush()));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise((ok) => (timer = setTimeout(ok, limit)))]);
  clearTimeout(timer);
}
