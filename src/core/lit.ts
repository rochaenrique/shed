import { fold, near } from "./task-query";

/**
 * Which letters of a name a search matched, to light them up (components/planner/lit.tsx). Each search gives its own
 * `Lit`, beside its matching. The stretches are places in the text as it is written: accents and capitals don't count
 * in the comparing ("calculo" lights up "Cálculo").
 */
export type Span = [from: number, to: number];
export type Lit = (text: string) => Span[];

export interface LitTerm {
  text: string;
  /** only as it is written (a quoted text, the Exact mode); otherwise a word: with marks left out ("mar21" for "MAR2-1"), and a close spelling lights up the word it was taken for */
  exact?: boolean;
}

/** A text as it is compared, and where each of its letters is in the text as written. */
function folded(text: string): { t: string; at: number[] } {
  let t = "";
  const at: number[] = [];
  let i = 0;
  for (const c of text) {
    // one accented letter can be compared as several, and a mark on its own as none
    const f = fold(c);
    for (let k = 0; k < f.length; k++) at.push(i);
    t += f;
    i += c.length;
  }
  at.push(text.length);
  return { t, at };
}

const LETTER = /[a-z0-9]/;

function everyOne(t: string, q: string, atStart: boolean): Span[] {
  const out: Span[] = [];
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) if (!atStart || i === 0 || !LETTER.test(t[i - 1]) || !LETTER.test(q[0])) out.push([i, i + q.length]);
  return out;
}

/** Where one word is: at the start of words if it is there, else inside them, else with the marks left out, else the words it is close to. */
function wordSpans(t: string, q: string, inside: boolean): Span[] {
  const start = everyOne(t, q, true);
  if (start.length) return start;
  const within = inside ? everyOne(t, q, false) : [];
  if (within.length) return within;
  const c = q.replace(/[^a-z0-9]/g, "");
  if (inside && c.length >= 3) {
    const at = [...t].flatMap((x, i) => (LETTER.test(x) ? [i] : []));
    const compact = everyOne(at.map((i) => t[i]).join(""), c, false);
    if (compact.length) return compact.map(([a, b]): Span => [at[a], at[b - 1] + 1]);
  }
  return [...t.matchAll(/[a-z0-9]+/g)].flatMap((m): Span[] => (near(q, m[0]) ? [[m.index, m.index + m[0].length]] : []));
}

/**
 * The letters these terms matched. `inside`: a word counts anywhere in another (the search of tasks and events, Find);
 * without it only at the start of one (commands), as each search does.
 */
export function litTerms(terms: LitTerm[], { inside = true }: { inside?: boolean } = {}): Lit {
  const all = terms.map((x) => ({ q: fold(x.text).trim(), exact: x.exact })).filter((x) => x.q);
  return (text) => {
    if (!all.length || !text) return [];
    const { t, at } = folded(text);
    const spans = all.flatMap(({ q, exact }) => (exact ? everyOne(t, q, false) : wordSpans(t, q, inside))).sort((a, b) => a[0] - b[0]);
    const out: Span[] = [];
    for (const [a, b] of spans) {
      const last = out[out.length - 1];
      const [from, to] = [at[a], at[b]];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else out.push([from, to]);
    }
    return out;
  };
}

const words = (q: string): LitTerm[] => q.split(/\s+/).map((text) => ({ text }));

/** Words in any order, each anywhere (Find in a view). */
export const litWords = (q: string): Lit => litTerms(words(q));

/** The text as typed when it is there; else by its words, at the start of a name's (the palette: `score`). */
export function litName(q: string): Lit {
  const whole = litTerms([{ text: q, exact: true }]);
  const each = litTerms(words(q), { inside: false });
  return (text) => {
    const w = whole(text);
    return w.length ? w : each(text);
  };
}
