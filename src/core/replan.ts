import { nextSlot } from "./quick-time";
import type { CoarseOptions } from "./coarse";
import type { LogEntry } from "./log";
import type { Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import type { LPResult, LPSolveOptions, LPSolver } from "./solver";

/**
 * Re-plan caching (planning/replan-perf.md §6 A). Two exact caches, so
 * neither can ever show a plan that differs from a fresh solve of the same input:
 *
 *  - by request: the plan's inputs, the log, the current time and the solve
 *    options. An undo, a redo or a re-solve of the same state is a lookup.
 *  - by model: the LP text (and options). A rename, a colour or a note changes
 *    the request but not the model, so it skips HiGHS (the LP has no names).
 *
 * `shareEqual` keeps the old objects where the new plan came out the same,
 * so views comparing by identity don't re-render.
 */

export interface ReplanRequest {
  inputs: PlanInput;
  log: LogEntry[];
  now?: { date: string; minute: number };
  solve?: LPSolveOptions;
  /** far days by week (coarse.ts `coarseFor`); unset: every day one by one */
  coarse?: CoarseOptions;
}

/**
 * The current time as the engine reads it: compile only uses the quarter hour planning from now starts at
 * (quick-time.ts `nextSlot`), so a request keeps its key for up to 15 minutes.
 */
export const planNow = (date: string, minute: number) => ({ date, minute: nextSlot(minute) });

/** The request's identity: everything `schedule` reads. Kept per request object (requests are never changed). */
export function requestKey(r: ReplanRequest): string {
  let k = keys.get(r);
  if (k === undefined) keys.set(r, (k = JSON.stringify([r.inputs, r.log, r.now ?? null, r.solve ?? null, r.coarse ?? null])));
  return k;
}
const keys = new WeakMap<ReplanRequest, string>();

/** Small LRU on a Map (insertion order is recency). */
export class LRU<K, V> {
  private m = new Map<K, V>();
  constructor(private size: number) {}
  get(k: K): V | undefined {
    const v = this.m.get(k);
    if (v === undefined) return undefined;
    this.m.delete(k);
    this.m.set(k, v);
    return v;
  }
  has(k: K) {
    return this.m.has(k);
  }
  set(k: K, v: V) {
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.size) this.m.delete(this.m.keys().next().value as K);
  }
  get count() {
    return this.m.size;
  }
}

/** Two independent 53-bit string hashes (cyrb53 with two seeds): ~106 bits, so equal keys mean equal text. */
export function hashText(s: string): string {
  const h = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  };
  return `${s.length.toString(36)}.${h(0)}.${h(0x9e3779b9)}`;
}

/** Wraps a solver so a model solved before (same LP text, same options) is answered from memory. */
export function cachedSolver(solver: LPSolver, size = 16): LPSolver & { hits: number; misses: number } {
  const cache = new LRU<string, LPResult>(size);
  const out = {
    name: `${solver.name}+cache`,
    hits: 0,
    misses: 0,
    async solve(lp: string, options?: LPSolveOptions) {
      const k = `${hashText(lp)}|${JSON.stringify(options ?? null)}`;
      const hit = cache.get(k);
      if (hit) {
        out.hits++;
        return hit;
      }
      out.misses++;
      const r = await solver.solve(lp, options);
      cache.set(k, r);
      return r;
    },
  };
  return out;
}

/**
 * `next`, with every part that deep-equals the same part of `prev` replaced by
 * `prev`'s object (structural sharing). Plain data only: objects, arrays, primitives.
 */
export function shareEqual<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (typeof prev !== "object" || typeof next !== "object" || prev === null || next === null) return next;
  if (Array.isArray(prev) !== Array.isArray(next)) return next;
  if (Array.isArray(next)) {
    const p = prev as unknown[];
    let same = p.length === next.length;
    const out = next.map((v, i) => {
      const s = shareEqual(p[i], v);
      if (s !== p[i]) same = false;
      return s;
    });
    return (same ? prev : out) as T;
  }
  if (Object.getPrototypeOf(next) !== Object.prototype || Object.getPrototypeOf(prev) !== Object.prototype) return next;
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const keys = Object.keys(n);
  let same = keys.length === Object.keys(p).length;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const s = shareEqual(p[k], n[k]);
    if (s !== p[k] || !(k in p)) same = false;
    out[k] = s;
  }
  return (same ? prev : out) as T;
}

/**
 * A new schedule, sharing what didn't change with the last one. When only the
 * solve time differs, the last schedule itself comes back, so nothing re-renders.
 */
export function shareSchedule(prev: Schedule | null, next: Schedule): Schedule {
  if (!prev) return next;
  const s = shareEqual(prev, next);
  const keys = Object.keys(s) as (keyof Schedule)[];
  return keys.length === Object.keys(prev).length && keys.every((k) => k === "solveMs" || s[k] === prev[k]) ? prev : s;
}
