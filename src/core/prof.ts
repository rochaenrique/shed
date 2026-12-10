/**
 * Stage timings for a re-plan (scripts/profile-replan.ts, and the browser via
 * `globalThis.__shedProf = true`). Off, `span` is one boolean check: safe to
 * leave in hot paths.
 */
export interface ProfEntry {
  ms: number;
  n: number;
}

const acc = new Map<string, ProfEntry>();
let enabled = false;

export function profEnable(on = true) {
  enabled = on;
  acc.clear();
}

export const profOn = () => enabled || (globalThis as { __shedProf?: boolean }).__shedProf === true;

export function profAdd(name: string, ms: number) {
  const e = acc.get(name);
  if (e) {
    e.ms += ms;
    e.n++;
  } else acc.set(name, { ms, n: 1 });
}

/** Times `fn` under `name` (summed over calls) when profiling is on. */
export function span<T>(name: string, fn: () => T): T {
  if (!profOn()) return fn();
  const t = performance.now();
  try {
    return fn();
  } finally {
    profAdd(name, performance.now() - t);
  }
}

/** The timings since the last take (and clears them). */
export function profTake(): Map<string, ProfEntry> {
  const out = new Map(acc);
  acc.clear();
  return out;
}

/** In the app: what the last re-plans and edits cost, readable from the console (`__shedProfLog`). */
export function profReport(label: string, extra: Record<string, number> = {}) {
  if (!profOn()) return;
  const row: Record<string, number> = { ...extra };
  for (const [k, v] of profTake()) row[k] = Math.round(v.ms * 100) / 100;
  const g = globalThis as { __shedProfLog?: { label: string; at: number; row: Record<string, number> }[] };
  (g.__shedProfLog ??= []).push({ label, at: Date.now(), row });
  console.debug(`[shed prof] ${label}`, row);
}

/** Times kept between calls in the app (when an edit or a schedule happened), outside React's state. */
export const profMarks: Record<string, number> = {};
