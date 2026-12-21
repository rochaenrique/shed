/**
 * One small expression reader for the app's typed values: lengths (`30m * 5`, `2h + 15m`, `1h30 - 20m`,
 * `2h / 4`), times of day (`9:00 + 45m`) and dates (`the day before Exam + 1 week`). Pure; no variables,
 * no loops, no functions. It reads text; it never throws, and bad input is `{ ok: false }`.
 *
 *   expr   := term (("+" | "-") term)*
 *   term   := factor (("*" | "/") factor)*
 *   factor := "(" expr ")" | atom
 *
 * What an atom is belongs to the field: the reader is given `atom(text)` and asks it first about every piece
 * of text (the whole input, then each side of an operator). An atom therefore always wins over an operator
 * ("2026-12-20", "Calculus - Exam" as a marker's name, "1h 30"), and a name with a "-" in it needs no quotes.
 *
 * Values are typed so a sum means something: a length ± a length is a length, a length × a plain number is a
 * length, a time of day ± a length is a time of day, a day ± a length of whole days is a day. Everything else
 * ("9:00 + 10:00", "Exam * 2") is an error with a reason.
 */

export type Val<D = never> =
  | { t: "num"; n: number; /** typed as a plain number (not the result of a ratio) */ bare: boolean }
  | { t: "len"; m: number }
  | { t: "clock"; m: number; /** typed as a bare number ("9"): next to * or / it is that number */ plain?: number }
  | { t: "day"; d: D; days: number };

/** An atom: a value, an error worth showing (the text was meant as one of yours), or null ("not mine"). */
export type Atom<D> = { ok: true; v: Val<D> } | { ok: false; error: string } | null;

export interface ExprOptions<D> {
  atom: (text: string) => Atom<D>;
  /** Minutes in a bare number next to a length ("1h30 - 20" in an hours field); unset: a bare number is only a factor. */
  bareMinutes?: number;
  /** A bare number next to a day counts as days ("Exam + 2"). */
  bareDays?: boolean;
}

export type ExprResult<D> = { ok: true; v: Val<D> } | { ok: false; error?: string };

const DAY = 1440;
export const MAX_EXPR = 200;

type Combined<D> = { ok: true; v: Val<D> } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const kindName = (v: Val<unknown>) => ({ num: "a number", len: "a length", clock: "a time", day: "a date" })[v.t];

function combine<D>(op: string, a: Val<D>, b: Val<D>, o: ExprOptions<D>): Combined<D> {
  const finite = (v: Val<D>): Combined<D> => ("n" in v && !Number.isFinite(v.n)) || ("m" in v && !Number.isFinite(v.m)) ? fail("That doesn't come to a number.") : { ok: true, v };
  // a bare number beside a length (or a day) takes the field's unit
  const asLen = (v: Val<D>): Val<D> => (v.t === "num" && v.bare && o.bareMinutes !== undefined ? { t: "len", m: v.n * o.bareMinutes } : v);
  if (op === "+" || op === "-") {
    const sign = op === "+" ? 1 : -1;
    let [x, y] = [a, b];
    if ((x.t === "len" || x.t === "clock" || x.t === "day") && y.t === "num" && y.bare) y = x.t === "day" && o.bareDays ? { t: "len", m: y.n * DAY } : asLen(y);
    if ((y.t === "len" || y.t === "clock" || y.t === "day") && x.t === "num" && x.bare && op === "+") x = y.t === "day" && o.bareDays ? { t: "len", m: x.n * DAY } : asLen(x);
    if (x.t === "num" && y.t === "num") return finite({ t: "num", n: x.n + sign * y.n, bare: x.bare && y.bare });
    if (x.t === "len" && y.t === "len") return finite({ t: "len", m: x.m + sign * y.m });
    if (x.t === "clock" && y.t === "len") return finite({ t: "clock", m: x.m + sign * y.m });
    if (x.t === "len" && y.t === "clock" && sign === 1) return finite({ t: "clock", m: y.m + x.m });
    if (x.t === "clock" && y.t === "clock" && sign === -1) return finite({ t: "len", m: x.m - y.m });
    const days = (l: { m: number }) => (Number.isInteger(l.m / DAY) ? l.m / DAY : null);
    if (x.t === "day" && y.t === "len") {
      const n = days(y);
      return n === null ? fail("A date moves by whole days or weeks.") : { ok: true, v: { t: "day", d: x.d, days: x.days + sign * n } };
    }
    if (x.t === "len" && y.t === "day" && sign === 1) {
      const n = days(x);
      return n === null ? fail("A date moves by whole days or weeks.") : { ok: true, v: { t: "day", d: y.d, days: y.days + n } };
    }
    if (x.t === "day" && y.t === "day") return fail("Two dates can't be added or subtracted.");
    return fail(`Can't ${op === "+" ? "add" : "subtract"} ${kindName(y)} ${op === "+" ? "to" : "from"} ${kindName(x)}.`);
  }
  // a bare number read as a time ("3" in "15m * 3") is a plain number beside * and /
  const plain = (v: Val<D>): Val<D> => (v.t === "clock" && v.plain !== undefined ? { t: "num", n: v.plain, bare: true } : v);
  if (op === "*" || op === "/") [a, b] = [plain(a), plain(b)];
  if (op === "*") {
    if (a.t === "num" && b.t === "num") return finite({ t: "num", n: a.n * b.n, bare: a.bare && b.bare });
    if (a.t === "len" && b.t === "num") return finite({ t: "len", m: a.m * b.n });
    if (a.t === "num" && b.t === "len") return finite({ t: "len", m: a.n * b.m });
    return fail(`Can't multiply ${kindName(a)} by ${kindName(b)}.`);
  }
  // "/"
  if (b.t === "num" && b.n === 0) return fail("Can't divide by zero.");
  if (b.t === "len" && b.m === 0) return fail("Can't divide by zero.");
  if (a.t === "num" && b.t === "num") return finite({ t: "num", n: a.n / b.n, bare: a.bare && b.bare });
  if (a.t === "len" && b.t === "num") return finite({ t: "len", m: a.m / b.n });
  if (a.t === "len" && b.t === "len") return finite({ t: "num", n: a.m / b.m, bare: false });
  return fail(`Can't divide ${kindName(a)} by ${kindName(b)}.`);
}

/** The index of the ")" matching the "(" at `at`, or -1. */
function closing(s: string, at: number): number {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

export function evaluate<D>(text: string, o: ExprOptions<D>): ExprResult<D> {
  if (text.length > MAX_EXPR) return { ok: false, error: "That's too long." };
  const memo = new Map<string, ExprResult<D>>();
  const go = (raw: string): ExprResult<D> => {
    const s = raw.trim();
    if (!s) return { ok: false };
    const seen = memo.get(s);
    if (seen) return seen;
    const out = read(s);
    memo.set(s, out);
    return out;
  };
  const read = (s: string): ExprResult<D> => {
    const a = o.atom(s);
    if (a?.ok) return a;
    let error = a && !a.ok ? a.error : undefined;
    // (inner)
    if (s[0] === "(" && closing(s, 0) === s.length - 1) {
      const inner = go(s.slice(1, -1));
      return inner.ok ? inner : { ok: false, error: inner.error ?? error };
    }
    // split at an operator outside parentheses: the lowest precedence first, the last one first (left to right)
    for (const level of ["+-", "*/"]) {
      const depthAt: number[] = [];
      let depth = 0;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === ")") depth--;
        depthAt.push(depth);
        if (s[i] === "(") depth++;
      }
      for (let i = s.length - 1; i > 0; i--) {
        if (!level.includes(s[i]) || depthAt[i] !== 0) continue;
        const l = go(s.slice(0, i));
        if (!l.ok) {
          error ??= l.error;
          continue;
        }
        const r = go(s.slice(i + 1));
        if (!r.ok) {
          error ??= r.error;
          continue;
        }
        const c = combine(s[i], l.v, r.v, o);
        if (c.ok) return c;
        error ??= c.error;
      }
    }
    return { ok: false, error };
  };
  return go(text);
}
