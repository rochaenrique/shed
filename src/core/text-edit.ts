/**
 * Editing a text box by keys, as plain functions (keyboard first, TODO phase 7): moves by
 * character, word and line, a mark and its region, kills into a ring, yank and yank-pop,
 * transpose and case changes. The Emacs preset binds them (components/planner/keymap.ts);
 * components/text-keys.tsx applies them to the focused <input> or <textarea>.
 *
 * Positions are UTF-16 offsets, as the DOM's selection uses; a character move steps over a
 * whole code point (an emoji is one step).
 */

export interface TextState {
  text: string;
  cursor: number;
  /** the other end of the region while it's active; null when there's none */
  mark: number | null;
  /** a <textarea>: lines move inside it; in a one-line box, line down/up go to the page (next row) */
  multiline: boolean;
}

/** One replacement of the text, applied before the new cursor and mark. */
export interface Edit {
  from: number;
  to: number;
  insert: string;
}

/** What survives between keys: the kill ring (newest first) and the last command, for kills that join and yank-pop. */
export interface EditMemory {
  ring: string[];
  /** which ring entry the last yank put in */
  ringIndex: number;
  last: { action: TextAction; yank?: { from: number; to: number } } | null;
  /** the newest ring entry is whole lines (Vim's `dd`, `yy`): put puts it on a line of its own */
  lines?: boolean;
}

export const emptyMemory = (): EditMemory => ({ ring: [], ringIndex: 0, last: null });

export const TEXT_ACTIONS = [
  "char-forward",
  "char-back",
  "word-forward",
  "word-back",
  "line-start",
  "line-end",
  "text-start",
  "text-end",
  "line-down",
  "line-up",
  "delete-char",
  "kill-word",
  "kill-word-back",
  "kill-line",
  "kill-region",
  "copy-region",
  "yank",
  "yank-pop",
  "set-mark",
  "cancel",
  "exchange",
  "transpose",
  "upcase-word",
  "downcase-word",
  "capitalize-word",
] as const;
export type TextAction = (typeof TEXT_ACTIONS)[number];

export interface StepResult {
  state: TextState;
  edit?: Edit;
  memory: EditMemory;
  /** a one-line box's line down/up: the key to hand to the page instead (the palette's next row) */
  pass?: "ArrowDown" | "ArrowUp";
  /** text that went to the ring (the caller may also put it on the clipboard) */
  killed?: string;
}

const RING_MAX = 30;
const KILLS = new Set<TextAction>(["kill-word", "kill-word-back", "kill-line", "kill-region"]);
const MOVES = new Set<TextAction>(["char-forward", "char-back", "word-forward", "word-back", "line-start", "line-end", "text-start", "text-end", "line-down", "line-up"]);

const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);

function nextChar(t: string, i: number): number {
  if (i >= t.length) return t.length;
  const cp = t.codePointAt(i)!;
  return Math.min(t.length, i + (cp > 0xffff ? 2 : 1));
}
function prevChar(t: string, i: number): number {
  if (i <= 0) return 0;
  const lo = t.charCodeAt(i - 1);
  return i >= 2 && lo >= 0xdc00 && lo <= 0xdfff ? i - 2 : i - 1;
}
export function wordEnd(t: string, i: number): number {
  while (i < t.length && !isWord(t[i])) i++;
  while (i < t.length && isWord(t[i])) i++;
  return i;
}
export function wordStart(t: string, i: number): number {
  while (i > 0 && !isWord(t[i - 1])) i--;
  while (i > 0 && isWord(t[i - 1])) i--;
  return i;
}
const lineStart = (t: string, i: number) => t.lastIndexOf("\n", i - 1) + 1;
function lineEnd(t: string, i: number) {
  const j = t.indexOf("\n", i);
  return j < 0 ? t.length : j;
}

function lineDown(t: string, i: number): number {
  const col = i - lineStart(t, i);
  const end = lineEnd(t, i);
  if (end >= t.length) return t.length;
  const next = end + 1;
  return Math.min(next + col, lineEnd(t, next));
}
function lineUp(t: string, i: number): number {
  const start = lineStart(t, i);
  if (start === 0) return 0;
  const prev = lineStart(t, start - 1);
  return Math.min(prev + (i - start), start - 1);
}

function moveTo(a: TextAction, s: TextState): number | "ArrowDown" | "ArrowUp" {
  const { text: t, cursor: i } = s;
  switch (a) {
    case "char-forward":
      return nextChar(t, i);
    case "char-back":
      return prevChar(t, i);
    case "word-forward":
      return wordEnd(t, i);
    case "word-back":
      return wordStart(t, i);
    case "line-start":
      return lineStart(t, i);
    case "line-end":
      return lineEnd(t, i);
    case "text-start":
      return 0;
    case "text-end":
      return t.length;
    case "line-down":
      return s.multiline ? lineDown(t, i) : "ArrowDown";
    default:
      return s.multiline ? lineUp(t, i) : "ArrowUp";
  }
}

const replace = (t: string, e: Edit) => t.slice(0, e.from) + e.insert + t.slice(e.to);

/** One command on the text. Moves keep the region (they stretch it); edits end it. */
export function step(a: TextAction, s: TextState, m: EditMemory): StepResult {
  const t = s.text;
  const i = Math.max(0, Math.min(s.cursor, t.length));
  const mark = s.mark === null ? null : Math.max(0, Math.min(s.mark, t.length));
  const last = m.last?.action;
  const done = (state: TextState, memory: EditMemory, extra: Partial<StepResult> = {}): StepResult => ({ state, memory, ...extra });
  const remember = (yank?: { from: number; to: number }): EditMemory => ({ ...m, last: { action: a, yank } });
  const editAt = (e: Edit, cursor: number, memory = remember()): StepResult =>
    done({ ...s, text: replace(t, e), cursor, mark: null }, memory, e.from === e.to && !e.insert ? {} : { edit: e });

  if (MOVES.has(a)) {
    const to = moveTo(a, { ...s, cursor: i });
    if (typeof to === "string") return done({ ...s, cursor: i, mark }, remember(), { pass: to });
    return done({ ...s, cursor: to, mark }, remember());
  }

  // a kill: the text goes to the ring, joined to the last kill when kills follow each other
  const kill = (from: number, to: number, back = false): StepResult => {
    if (from === to) return done({ ...s, cursor: i, mark }, remember());
    const piece = t.slice(from, to);
    let ring = m.ring;
    if (last && KILLS.has(last) && ring.length) ring = [back ? piece + ring[0] : ring[0] + piece, ...ring.slice(1)];
    else ring = [piece, ...ring].slice(0, RING_MAX);
    return { ...editAt({ from, to, insert: "" }, from, { ...remember(), ring, ringIndex: 0 }), killed: ring[0] };
  };

  switch (a) {
    case "delete-char":
      return editAt({ from: i, to: nextChar(t, i), insert: "" }, i);
    case "kill-word":
      return kill(i, wordEnd(t, i));
    case "kill-word-back":
      return kill(wordStart(t, i), i, true);
    case "kill-line": {
      const end = lineEnd(t, i);
      // at the end of a line, the line break goes
      return kill(i, end === i && i < t.length ? i + 1 : end);
    }
    case "kill-region":
      if (mark === null) return done({ ...s, cursor: i, mark }, remember());
      return kill(Math.min(i, mark), Math.max(i, mark), i < mark);
    case "copy-region": {
      if (mark === null || mark === i) return done({ ...s, cursor: i, mark: null }, remember());
      const piece = t.slice(Math.min(i, mark), Math.max(i, mark));
      const ring = [piece, ...m.ring].slice(0, RING_MAX);
      return { state: { ...s, cursor: i, mark: null }, memory: { ...remember(), ring, ringIndex: 0 }, killed: piece };
    }
    case "yank": {
      if (!m.ring.length) return done({ ...s, cursor: i, mark }, remember());
      const piece = m.ring[0];
      const from = mark === null ? i : Math.min(i, mark);
      const to = mark === null ? i : Math.max(i, mark);
      return editAt({ from, to, insert: piece }, from + piece.length, { ...remember({ from, to: from + piece.length }), ringIndex: 0 });
    }
    case "yank-pop": {
      const y = m.last?.yank;
      if (!y || (last !== "yank" && last !== "yank-pop") || m.ring.length < 2) return done({ ...s, cursor: i, mark }, { ...m, last: m.last });
      const k = (m.ringIndex + 1) % m.ring.length;
      const piece = m.ring[k];
      return editAt({ from: y.from, to: y.to, insert: piece }, y.from + piece.length, { ...remember({ from: y.from, to: y.from + piece.length }), ringIndex: k });
    }
    case "set-mark":
      // pressed again where the mark is, it goes away
      return done({ ...s, cursor: i, mark: mark === i && last === "set-mark" ? null : i }, remember());
    case "cancel":
      return done({ ...s, cursor: i, mark: null }, remember());
    case "exchange":
      return mark === null ? done({ ...s, cursor: i, mark }, remember()) : done({ ...s, cursor: mark, mark: i }, remember());
    case "transpose": {
      if (t.length < 2 || i === 0) return done({ ...s, cursor: i, mark: null }, remember());
      // at the end, the last two; else the ones either side of the cursor, and the cursor moves on
      const b = i >= t.length || t[i] === "\n" ? i : nextChar(t, i);
      const mid = prevChar(t, b);
      const a0 = prevChar(t, mid);
      return editAt({ from: a0, to: b, insert: t.slice(mid, b) + t.slice(a0, mid) }, b);
    }
    default: {
      // upcase, downcase, capitalize: from the cursor to the end of the word
      const end = wordEnd(t, i);
      if (end === i) return done({ ...s, cursor: i, mark: null }, remember());
      const piece = t.slice(i, end);
      let out: string;
      if (a === "upcase-word") out = piece.toUpperCase();
      else if (a === "downcase-word") out = piece.toLowerCase();
      else {
        const k = [...piece].findIndex((c) => isWord(c));
        const chars = [...piece.toLowerCase()];
        if (k >= 0) chars[k] = chars[k].toUpperCase();
        out = chars.join("");
      }
      return editAt({ from: i, to: end, insert: out }, i + out.length);
    }
  }
}
