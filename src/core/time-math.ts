/**
 * Length fields with arithmetic (the expression reader, expression.ts): `30m * 5`, `2h + 15m`, `1h30 - 20m`,
 * `2h / 4`, `(1h + 30m) * 2`. The result is a length. Text with no operator reads exactly as `parseDuration`
 * does, and bad input is the same `{ ok: false, error }` it gives: this never throws.
 */
import { parseDuration, MINUTES, type DurationResult, type DurationUnit } from "./duration";
import { evaluate, type Atom } from "./expression";

const OPERATOR = /[-+*/×÷()]/;
const BARE = /^\d+(?:[.,]\d+)?$/;

/** A piece of a length expression: a bare number, or a length. A wrong unit is worth saying; a piece it can't read is not an error of its own. */
const lengthAtom =
  (unit: DurationUnit, allow: DurationUnit[]) =>
  (s: string): Atom<never> => {
    if (BARE.test(s)) return { ok: true, v: { t: "num", n: Number(s.replace(",", ".")), bare: true } };
    const d = parseDuration(s, unit, allow);
    if (d.ok) return { ok: true, v: { t: "len", m: d.minutes } };
    // a wrong unit is worth saying; "can't read" is only the piece, the whole input gets its own message
    return /^Can't read|^Type a length/.test(d.error) ? null : { ok: false, error: d.error };
  };

/** A length in minutes. `unit` is what a bare number means; `allow` limits the units, as for `parseDuration`. */
export function readLength(raw: string, unit: DurationUnit = "h", allow: DurationUnit[] = ["m", "h", "d", "w"]): DurationResult {
  const plain = parseDuration(raw, unit, allow);
  if (plain.ok || !OPERATOR.test(raw)) return plain;
  const text = raw.replace(/×/g, "*").replace(/÷/g, "/");
  const r = evaluate(text, { atom: lengthAtom(unit, allow), bareMinutes: MINUTES[unit] });
  if (!r.ok) return { ok: false, error: r.error ?? plain.error };
  const v = r.v;
  if (v.t === "len") return v.m < 0 ? { ok: false, error: "A length can't be negative." } : { ok: true, minutes: v.m };
  if (v.t === "num" && v.bare) return v.n < 0 ? { ok: false, error: "A length can't be negative." } : { ok: true, minutes: v.n * MINUTES[unit] };
  return { ok: false, error: "That comes to a ratio, not a length. Try 2h / 4." };
}
