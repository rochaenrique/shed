/**
 * JSON deltas between two versions of a plan (planning/replan-perf.md §8 P2): a saved
 * version is its parent plus what changed, so a history of hundreds of near-identical
 * versions takes about the space of a few. Plain JSON data only.
 *
 *   undefined                 no change (only inside a parent delta; the top level is never undefined)
 *   { "~v": value }           replaced by value
 *   { "~o": {k: d}, "~x": [k] }  object: changed keys (new ones too), removed keys
 *   { "~a": [ ... ] }         array of objects with unique string ids: each element is the id of
 *                             an unchanged one, { "~p": id, "d": delta } for a changed one, or
 *                             { "~n": value } for a new one; order is the new order
 *   { "~i": {index: d}, "~l": n }  any other array of the same length n: changed indexes
 *
 * `applyDelta(a, diff(a, b))` deep-equals `b` (tested). Key order inside a changed object can
 * differ: plans are re-parsed by the schema on load, which orders keys.
 */
export type Delta = { "~v": unknown } | { "~o": Record<string, Delta>; "~x"?: string[] } | { "~a": (string | { "~p": string; d: Delta } | { "~n": unknown })[] } | { "~i": Record<string, Delta>; "~l": number };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

function idsOf(xs: unknown[]): string[] | null {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const x of xs) {
    if (!isObj(x) || typeof x.id !== "string" || seen.has(x.id)) return null;
    seen.add(x.id);
    ids.push(x.id);
  }
  return ids;
}

/** What turns `a` into `b`; undefined when they are deep-equal. */
export function diff(a: unknown, b: unknown): Delta | undefined {
  if (Object.is(a, b)) return undefined;
  if (Array.isArray(a) && Array.isArray(b)) {
    const ia = a.length ? idsOf(a) : [];
    const ib = b.length ? idsOf(b) : [];
    if (ia && ib && (a.length > 0 || b.length > 0)) {
      const byId = new Map(a.map((x) => [(x as Obj).id as string, x]));
      let changed = a.length !== b.length;
      const out = b.map((x, i) => {
        const id = ib[i];
        if (ia[i] !== id) changed = true;
        if (!byId.has(id)) return (changed = true), { "~n": x };
        const d = diff(byId.get(id), x);
        if (d === undefined) return id;
        changed = true;
        return { "~p": id, d };
      });
      return changed ? { "~a": out } : undefined;
    }
    if (a.length === b.length) {
      const out: Record<string, Delta> = {};
      let n = 0;
      for (let i = 0; i < a.length; i++) {
        const d = diff(a[i], b[i]);
        if (d !== undefined) {
          out[i] = d;
          n++;
        }
      }
      return n ? { "~i": out, "~l": a.length } : undefined;
    }
    return { "~v": b };
  }
  if (isObj(a) && isObj(b)) {
    const out: Record<string, Delta> = {};
    const gone: string[] = [];
    let n = 0;
    for (const k of Object.keys(b)) {
      if (b[k] === undefined) continue;
      if (!(k in a) || a[k] === undefined) {
        out[k] = { "~v": b[k] };
        n++;
        continue;
      }
      const d = diff(a[k], b[k]);
      if (d !== undefined) {
        out[k] = d;
        n++;
      }
    }
    for (const k of Object.keys(a)) if (a[k] !== undefined && (!(k in b) || b[k] === undefined)) gone.push(k);
    if (!n && !gone.length) return undefined;
    return gone.length ? { "~o": out, "~x": gone } : { "~o": out };
  }
  // primitives compare by value
  if (typeof a !== "object" && typeof b !== "object" && a === b) return undefined;
  return { "~v": b };
}

/** `a` with `d` applied. Unchanged parts are shared with `a` (never mutated). */
export function applyDelta(a: unknown, d: Delta | undefined): unknown {
  if (d === undefined) return a;
  if ("~v" in d) return d["~v"];
  if ("~o" in d) {
    if (!isObj(a)) throw new Error("delta: expected an object");
    const out: Obj = { ...a };
    for (const k of d["~x"] ?? []) delete out[k];
    for (const [k, v] of Object.entries(d["~o"])) out[k] = applyDelta(a[k], v);
    return out;
  }
  if ("~a" in d) {
    if (!Array.isArray(a)) throw new Error("delta: expected an array");
    const byId = new Map(a.map((x) => [(x as Obj).id as string, x]));
    return d["~a"].map((e) => {
      if (typeof e === "string") {
        if (!byId.has(e)) throw new Error(`delta: no element ${e}`);
        return byId.get(e);
      }
      if ("~n" in e) return e["~n"];
      if (!byId.has(e["~p"])) throw new Error(`delta: no element ${e["~p"]}`);
      return applyDelta(byId.get(e["~p"]), e.d);
    });
  }
  if (!Array.isArray(a) || a.length !== d["~l"]) throw new Error("delta: expected an array of the same length");
  return a.map((x, i) => (i in d["~i"] ? applyDelta(x, d["~i"][i]) : x));
}
