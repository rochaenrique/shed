/**
 * Modes for the editing keys in text boxes (TODO phase 7, "the model: modes, a mark, presets"):
 * a mode changes how every key is read. Emacs and plain keys have one mode, where keys type text;
 * Vim has normal, insert and visual. Presets fill modes and keys in (components/planner/keymap.ts);
 * everything stays editable, and a user can add modes of their own.
 *
 * One grammar for every mode, so keys stay free to change:
 * - **counts:** in a mode that doesn't type, digits make a count (`3w`); 0 only after another digit;
 * - **operators** (delete, change, copy, case) wait for a motion (`dw`), act on the region when
 *   there is one (visual mode, or Emacs's mark), and twice in a row take whole lines (`dd`);
 * - **motions** move the cursor, stretch the region, or give an operator its range;
 * - **a character argument** for find (`f`, `t`) and replace (`r`): the next key's character;
 * - **chords:** a binding of several keys ("G G", "Ctrl+X Ctrl+X"). A key that is a whole binding
 *   runs at once, even if a longer chord starts with it;
 * - **`.`** repeats the last change: its keys are kept, typed text included, and played again.
 *
 * Positions are caret offsets, as in text-edit.ts. In a mode that doesn't type, the cursor is "on"
 * the character after the caret (a block cursor), so `e` and `f` land on a character and an
 * operator takes it in.
 */

import { emptyMemory, step, TEXT_ACTIONS, wordEnd, wordStart, type EditMemory, type TextAction, type TextState } from "./text-edit";

export interface ModeDef {
  id: string;
  name: string;
  /** keys with no binding type text here (insert, Emacs); elsewhere they do nothing */
  types: boolean;
  /** entering it sets the mark where the cursor is, leaving drops it (visual) */
  selects: boolean;
  cursor: "bar" | "block" | "underline";
}

/** One key press: its combination ("Shift+G"), the symbol it types when that's other than a letter or digit ("$"), and its character. */
export interface Key {
  combo: string;
  symbol?: string | null;
  char: string | null;
}

/** The keymap's answer for a mode and the keys so far: an action, the start of a longer chord, or nothing. */
export type Resolve = (mode: string, keys: Key[]) => string | "prefix" | null;

export interface ModeConfig {
  modes: ModeDef[];
  /** the mode a box starts in when it gets focus */
  start: string;
  /** the mark on (Emacs): set-mark and exchange work in every mode, not only in a mode that selects */
  mark: boolean;
  resolve: Resolve;
}

export const MOTIONS = [
  "char-forward",
  "char-back",
  "word-forward",
  "word-back",
  "word-next",
  "word-end",
  "bigword-next",
  "bigword-back",
  "bigword-end",
  "line-start",
  "line-first",
  "line-end",
  "text-start",
  "text-end",
  "line-down",
  "line-up",
  "find-forward",
  "find-back",
  "till-forward",
  "till-back",
  "find-repeat",
  "find-repeat-back",
] as const;
export const OPERATORS = ["op-delete", "op-change", "op-copy", "op-upcase", "op-downcase"] as const;
export const VIM_COMMANDS = [
  "delete-char-back",
  "delete-to-end",
  "change-to-end",
  "copy-line",
  "substitute",
  "put-after",
  "put-before",
  "undo",
  "redo",
  "repeat",
  "insert-before",
  "insert-after",
  "insert-line-start",
  "insert-line-end",
  "open-below",
  "open-above",
  "replace-char",
  "join-lines",
] as const;
type Motion = (typeof MOTIONS)[number];
type Operator = (typeof OPERATORS)[number];
/** Every action a text key can have, besides "mode-<id>" (go to that mode). */
export const MODE_ACTIONS: readonly string[] = [...new Set<string>([...TEXT_ACTIONS, ...MOTIONS, ...OPERATORS, ...VIM_COMMANDS])];

const MOTION_SET = new Set<string>(MOTIONS);
const OPERATOR_SET = new Set<string>(OPERATORS);
const ARG_ACTIONS = new Set(["find-forward", "find-back", "till-forward", "till-back", "replace-char"]);
/** motions that take in the character they land on when an operator uses them (`de`, `dfx`) */
const INCLUSIVE = new Set<string>(["word-end", "bigword-end", "find-forward", "till-forward"]);

export interface Machine {
  mode: string;
  /** keys of a chord so far */
  seq: Key[];
  count: string;
  op: { action: Operator; count: number } | null;
  /** waiting for a character: find or replace */
  arg: { action: string; count: number } | null;
  find: { action: string; char: string } | null;
  /** the keys of the command being typed */
  keys: Key[];
  /** a change that went on into a typing mode: its keys so far, typed text included */
  recording: Key[] | null;
  lastChange: Key[] | null;
}

export const startMachine = (cfg: Pick<ModeConfig, "start">, last: Key[] | null = null): Machine => ({
  mode: cfg.start,
  seq: [],
  count: "",
  op: null,
  arg: null,
  find: null,
  keys: [],
  recording: null,
  lastChange: last,
});

export interface PressResult {
  machine: Machine;
  state: TextState;
  memory: EditMemory;
  /** the key was used (or swallowed); false: the browser or the page should have it */
  handled: boolean;
  /** a one-line box's line down/up: hand the page this key */
  pass?: "ArrowDown" | "ArrowUp";
  /** the box's own undo history */
  native?: "undo" | "redo";
  killed?: string;
  /** the region takes in the character at its far end (a mode that selects) */
  inclusive: boolean;
}

const modeOf = (cfg: ModeConfig, id: string): ModeDef => cfg.modes.find((m) => m.id === id) ?? cfg.modes[0];
/** the mode keys type in, for insert-like commands: the start mode if it types, else the first that does */
export const typingMode = (cfg: ModeConfig): ModeDef | undefined => [modeOf(cfg, cfg.start), ...cfg.modes].find((m) => m.types);
/** the mode a change in a selecting mode goes back to: the first that neither types nor selects */
const restMode = (cfg: ModeConfig): ModeDef => cfg.modes.find((m) => !m.types && !m.selects) ?? modeOf(cfg, cfg.start);

// ---- text helpers

const lineStart = (t: string, i: number) => t.lastIndexOf("\n", i - 1) + 1;
function lineEnd(t: string, i: number) {
  const j = t.indexOf("\n", i);
  return j < 0 ? t.length : j;
}
/** 0 space, 1 word, 2 other: Vim's word classes ("big" words: only space and the rest) */
function cls(c: string | undefined, big: boolean): number {
  if (c === undefined || /\s/.test(c)) return 0;
  if (big) return 1;
  return /[\p{L}\p{N}_]/u.test(c) ? 1 : 2;
}
function nextWordStart(t: string, i: number, big: boolean): number {
  const c = cls(t[i], big);
  if (c) while (i < t.length && cls(t[i], big) === c) i++;
  while (i < t.length && cls(t[i], big) === 0 && t[i] !== "\n") i++;
  // an empty line is a word too
  if (t[i] === "\n" && i + 1 < t.length && cls(t[i + 1], big) === 0) return i + 1;
  while (i < t.length && cls(t[i], big) === 0) i++;
  return i;
}
function prevWordStart(t: string, i: number, big: boolean): number {
  if (!big) return wordStartAny(t, i);
  while (i > 0 && cls(t[i - 1], true) === 0) i--;
  while (i > 0 && cls(t[i - 1], true) === 1) i--;
  return i;
}
function wordStartAny(t: string, i: number): number {
  while (i > 0 && cls(t[i - 1], false) === 0) i--;
  const c = cls(t[i - 1], false);
  while (i > 0 && cls(t[i - 1], false) === c && c) i--;
  return i;
}
/** the last character of this word or the next (the cursor sits on it) */
function wordEndOn(t: string, i: number, big: boolean): number {
  let j = Math.min(i + 1, t.length);
  while (j < t.length && cls(t[j], big) === 0) j++;
  const c = cls(t[j], big);
  while (j + 1 < t.length && cls(t[j + 1], big) === c) j++;
  return Math.min(j, Math.max(0, t.length - 1));
}
function firstNonBlank(t: string, i: number): number {
  let j = lineStart(t, i);
  const end = lineEnd(t, j);
  while (j < end && /[ \t]/.test(t[j])) j++;
  return j;
}

/** Where a motion lands, or a key for the page (a one-line box's line down/up), or null when it can't (no such character). */
function motionTarget(a: Motion, s: TextState, count: number, find: { action: string; char: string } | null): number | "ArrowDown" | "ArrowUp" | null {
  const t = s.text;
  let i = s.cursor;
  const n = Math.max(1, count);
  const findOnce = (action: string, ch: string, from: number, again: boolean): number | null => {
    if (action === "find-forward" || action === "till-forward") {
      const j = t.indexOf(ch, from + (action === "till-forward" && again ? 2 : 1));
      if (j < 0 || j > lineEnd(t, from)) return null;
      return action === "till-forward" ? j - 1 : j;
    }
    const k = t.lastIndexOf(ch, from - (action === "till-back" && again ? 2 : 1));
    if (k < 0 || k < lineStart(t, from)) return null;
    return action === "till-back" ? k + 1 : k;
  };
  switch (a) {
    case "word-next":
    case "bigword-next":
      for (let k = 0; k < n; k++) i = nextWordStart(t, i, a === "bigword-next");
      return i;
    case "bigword-back":
      for (let k = 0; k < n; k++) i = prevWordStart(t, i, true);
      return i;
    case "word-end":
    case "bigword-end":
      for (let k = 0; k < n; k++) i = wordEndOn(t, i, a === "bigword-end");
      return i;
    case "word-back":
      // Emacs's back-word and Vim's b land in the same place
      for (let k = 0; k < n; k++) i = wordStart(t, i);
      return i;
    case "word-forward":
      for (let k = 0; k < n; k++) i = wordEnd(t, i);
      return i;
    case "line-first":
      return firstNonBlank(t, i);
    case "find-forward":
    case "find-back":
    case "till-forward":
    case "till-back":
    case "find-repeat":
    case "find-repeat-back": {
      if (!find) return null;
      let action = find.action;
      if (a === "find-repeat-back") action = { "find-forward": "find-back", "find-back": "find-forward", "till-forward": "till-back", "till-back": "till-forward" }[action]!;
      for (let k = 0; k < n; k++) {
        const j = findOnce(action, find.char, i, a.startsWith("find-repeat"));
        if (j === null) return null;
        i = j;
      }
      return i;
    }
    default: {
      // the text-edit moves, n times
      let st: TextState = { ...s, mark: null };
      for (let k = 0; k < n; k++) {
        const r = step(a as TextAction, st, emptyMemory());
        if (r.pass) return r.pass;
        st = r.state;
      }
      return st.cursor;
    }
  }
}

/** A key's character as typed text in a replay: printable, Enter (a new line in a textarea) and Backspace. */
function typedEdit(s: TextState, key: Key): TextState | null {
  const t = s.text;
  const from = s.mark === null ? s.cursor : Math.min(s.cursor, s.mark);
  const to = s.mark === null ? s.cursor : Math.max(s.cursor, s.mark);
  if (key.combo === "Backspace") {
    if (from !== to) return { ...s, text: t.slice(0, from) + t.slice(to), cursor: from, mark: null };
    if (from === 0) return s;
    return { ...s, text: t.slice(0, from - 1) + t.slice(from), cursor: from - 1, mark: null };
  }
  const ch = key.combo === "Enter" ? (s.multiline ? "\n" : null) : key.char;
  if (ch === null || /^(Ctrl|Alt)\+/.test(key.combo)) return null;
  return { ...s, text: t.slice(0, from) + ch + t.slice(to), cursor: from + ch.length, mark: null };
}

const isDigit = (k: Key) => /^[0-9]$/.test(k.combo);
const RING_MAX = 30;

/**
 * One key in a text box. `replay` types text for keys with no binding (playing back `.`);
 * otherwise those go to the browser in a mode that types.
 */
export function press(cfg: ModeConfig, m0: Machine, s0: TextState, mem0: EditMemory, key: Key, replay = false): PressResult {
  const mode = modeOf(cfg, m0.mode);
  let m: Machine = { ...m0, mode: mode.id };
  let s: TextState = { ...s0, cursor: Math.max(0, Math.min(s0.cursor, s0.text.length)) };
  // a mode with no region (Vim's normal, the mark off): a selection the browser left (the mouse, an undo) isn't one
  if (!mode.types && !mode.selects && !cfg.mark) s = { ...s, mark: null };
  let mem = mem0;
  let killed: string | undefined;
  let pass: PressResult["pass"];
  let native: PressResult["native"];
  const inclusiveOf = (id: string) => modeOf(cfg, id).selects;

  const finish = (handled: boolean): PressResult => {
    const md = modeOf(cfg, m.mode);
    // a block cursor sits on a character: not past the line's last one
    if (!md.types && !md.selects && !m.op && !pass) {
      const ls = lineStart(s.text, s.cursor);
      const le = lineEnd(s.text, s.cursor);
      if (s.cursor >= le && le > ls) s = { ...s, cursor: le - 1 };
    }
    return { machine: m, state: s, memory: mem, handled, pass, native, killed, inclusive: inclusiveOf(m.mode) };
  };

  const record = () => {
    if (m.recording && !replay) m = { ...m, recording: [...m.recording, key] };
  };

  /** A command ended: keep its keys for `.` when it changed the text or went on typing. */
  const done = (changed: boolean) => {
    const keys = [...m.keys, key];
    const now = modeOf(cfg, m.mode);
    if (!replay) {
      // went on into typing (i, cw, o…): keep recording until it leaves
      if (now.types && !mode.types) m = { ...m, recording: keys };
      else if (changed && !now.types) m = { ...m, lastChange: keys };
    }
    m = { ...m, keys: [], count: "", op: null, arg: null, seq: [] };
  };
  /** a command that changed nothing for `.` (a move, a copy) */
  const idle = () => {
    m = { ...m, keys: [], count: "", op: null, arg: null, seq: [] };
  };

  const toMode = (id: string, opts: { back?: boolean } = {}) => {
    const from = modeOf(cfg, m.mode);
    const to = modeOf(cfg, id);
    if (to.id === from.id) return;
    if (from.selects && !to.selects) s = { ...s, mark: null };
    if (to.selects && !from.selects) s = { ...s, mark: s.cursor };
    // leaving typing for a mode that doesn't: the cursor steps back onto the last typed character (Vim)
    if (from.types && !to.types && opts.back !== false && s.cursor > lineStart(s.text, s.cursor)) s = { ...s, cursor: s.cursor - 1 };
    // the key that left is in the recording already (record() ran)
    if (from.types && !to.types && m.recording && !replay) m = { ...m, lastChange: m.recording, recording: null };
    else if (from.types && !to.types) m = { ...m, recording: null };
    m = { ...m, mode: to.id };
  };

  const ringPush = (piece: string, lines: boolean) => {
    mem = { ...mem, ring: [piece, ...mem.ring].slice(0, RING_MAX), ringIndex: 0, last: null, lines };
    killed = piece;
  };
  const replaceRange = (from: number, to: number, insert: string, cursor: number) => {
    s = { ...s, text: s.text.slice(0, from) + insert + s.text.slice(to), cursor, mark: null };
  };

  /** the whole lines from the cursor's, count of them: [from, to) and the piece without its last line break */
  const lineRange = (count: number) => {
    const t = s.text;
    const from = lineStart(t, s.cursor);
    let end = lineEnd(t, s.cursor);
    for (let k = 1; k < count && end < t.length; k++) end = lineEnd(t, end + 1);
    return { from, end };
  };

  const applyOp = (op: Operator, from: number, to: number, lines: boolean) => {
    const t = s.text;
    if (lines) {
      const piece = t.slice(from, to);
      if (op === "op-copy") {
        ringPush(piece, true);
        s = { ...s, mark: null };
        return;
      }
      if (op === "op-upcase" || op === "op-downcase") {
        replaceRange(from, to, op === "op-upcase" ? piece.toUpperCase() : piece.toLowerCase(), from);
        return;
      }
      ringPush(piece, true);
      if (op === "op-change") {
        // the lines' text goes, the line stays: typing starts on it
        replaceRange(from, to, "", from);
        const tm = typingMode(cfg);
        if (tm) toMode(tm.id);
        return;
      }
      // the lines and one line break
      if (to < t.length) replaceRange(from, to + 1, "", from);
      else if (from > 0) replaceRange(from - 1, to, "", lineStart(t, from - 1));
      else replaceRange(from, to, "", 0);
      s = { ...s, cursor: Math.min(firstNonBlank(s.text, s.cursor), s.text.length) };
      return;
    }
    if (from === to) return;
    const piece = t.slice(from, to);
    if (op === "op-copy") {
      ringPush(piece, false);
      s = { ...s, cursor: from, mark: null };
    } else if (op === "op-upcase" || op === "op-downcase") {
      replaceRange(from, to, op === "op-upcase" ? piece.toUpperCase() : piece.toLowerCase(), from);
    } else {
      ringPush(piece, false);
      replaceRange(from, to, "", from);
      if (op === "op-change") {
        const tm = typingMode(cfg);
        if (tm) toMode(tm.id, { back: false });
      }
    }
    // a change in a selecting mode goes back to rest (visual → normal)
    if (modeOf(cfg, m.mode).selects) toMode(restMode(cfg).id);
  };

  /** the region now: from the mark to the cursor, taking in the cursor's character in a mode that selects */
  const region = (): [number, number] | null => {
    // an empty region outside a selecting mode is none: the operator waits for a motion
    if (s.mark === null || (s.mark === s.cursor && !modeOf(cfg, m.mode).selects)) return null;
    const a = Math.min(s.mark, s.cursor);
    let b = Math.max(s.mark, s.cursor);
    if (modeOf(cfg, m.mode).selects) b = Math.min(s.text.length, b + 1);
    return [a, b];
  };

  // ---- waiting for a character (f, t, r)
  if (m.arg) {
    const { action, count } = m.arg;
    if (key.char === null || /^(Ctrl|Alt)\+/.test(key.combo)) {
      m = { ...m, arg: null, op: null, count: "", keys: [], seq: [] };
      return finish(true);
    }
    m = { ...m, arg: null };
    if (action === "replace-char") {
      const n = Math.max(1, count);
      const end = Math.min(lineEnd(s.text, s.cursor), s.cursor + n);
      if (end - s.cursor === n) replaceRange(s.cursor, end, key.char.repeat(n), end - 1);
      done(true);
      return finish(true);
    }
    m = { ...m, find: { action, char: key.char } };
    return runMotion(action as Motion, count);
  }

  // ---- chords, then the key alone
  const keys = [...m.seq, key];
  const r = cfg.resolve(mode.id, keys);
  if (r === "prefix") {
    m = { ...m, seq: keys, keys: [...m.keys, key] };
    record();
    return finish(true);
  }
  if (r === null) {
    if (m.seq.length) {
      // an unknown chord: dropped, as Emacs and Vim do
      m = { ...m, seq: [], keys: [], count: "", op: null };
      return finish(true);
    }
    if (!mode.types && isDigit(key) && (key.combo !== "0" || m.count)) {
      m = { ...m, count: m.count + key.combo, keys: [...m.keys, key] };
      return finish(true);
    }
    if (mode.types) {
      record();
      if (!replay) return finish(false);
      const typed = typedEdit(s, key);
      if (typed) s = typed;
      return finish(true);
    }
    // a mode that doesn't type: a pending count or operator ends; characters and deletes go nowhere
    const pending = !!(m.count || m.op);
    m = { ...m, count: "", op: null, keys: [] };
    if (key.combo === "Esc") return finish(pending);
    const typesSomething = (key.char !== null && !/^(Ctrl|Alt)\+/.test(key.combo)) || key.combo === "Backspace" || key.combo === "Delete";
    return finish(typesSomething || pending);
  }

  const action = r;
  const count = m.count ? parseInt(m.count, 10) : 0;
  m = { ...m, seq: [] };
  record();

  if (action.startsWith("mode-")) {
    const target = action.slice(5);
    if (cfg.modes.some((x) => x.id === target)) toMode(target);
    m = { ...m, keys: [], count: "", op: null, seq: [] };
    return finish(true);
  }
  if (ARG_ACTIONS.has(action)) {
    m = { ...m, arg: { action, count }, keys: [...m.keys, key] };
    return finish(true);
  }
  if (MOTION_SET.has(action)) return runMotion(action as Motion, count);
  if (OPERATOR_SET.has(action)) {
    const op = action as Operator;
    const reg = region();
    if (reg) {
      applyOp(op, reg[0], reg[1], false);
      done(true);
      return finish(true);
    }
    if (m.op?.action === op) {
      const { from, end } = lineRange(Math.max(1, m.op.count) * Math.max(1, count));
      applyOp(op, from, end, true);
      done(op !== "op-copy");
      return finish(true);
    }
    m = { ...m, op: { action: op, count }, count: "", keys: [...m.keys, key] };
    return finish(true);
  }
  return runCommand(action, count);

  function runMotion(a: Motion, typed: number): PressResult {
    // 2dw and d2w are the same: the operator's count times the motion's
    const count = m.op && (m.op.count || typed) ? Math.max(1, m.op.count) * Math.max(1, typed) : typed;
    const to = motionTarget(a, s, count, m.find);
    if (to === null) {
      idle();
      return finish(true);
    }
    if (typeof to === "string") {
      if (m.op) {
        // j/k with an operator: whole lines (in a one-line box, the one line)
        const op = m.op.action;
        const { from, end } = lineRange(1);
        applyOp(op, from, end, true);
        done(op !== "op-copy");
        return finish(true);
      }
      pass = to;
      idle();
      return finish(true);
    }
    if (m.op) {
      const op = m.op.action;
      const linewise = (a === "line-down" || a === "line-up") && s.multiline;
      if (linewise) {
        const a0 = Math.min(s.cursor, to);
        const b0 = Math.max(s.cursor, to);
        applyOp(op, lineStart(s.text, a0), lineEnd(s.text, b0), true);
      } else {
        let from = Math.min(s.cursor, to);
        let end = Math.max(s.cursor, to);
        if (INCLUSIVE.has(a) || (a.startsWith("find-repeat") && m.find && INCLUSIVE.has(m.find.action) && to >= s.cursor)) end = Math.min(s.text.length, end + 1);
        // cw changes to the end of the word, not over the space after it (Vim)
        if (op === "op-change" && (a === "word-next" || a === "bigword-next") && cls(s.text[s.cursor], a === "bigword-next") !== 0) {
          const big = a === "bigword-next";
          let k = s.cursor;
          for (let c = 0; c < Math.max(1, count); c++) k = wordEndOn(s.text, k - 1, big) + 1;
          end = Math.min(k, s.text.length);
          from = s.cursor;
        }
        applyOp(op, from, end, false);
      }
      done(op !== "op-copy");
      return finish(true);
    }
    s = { ...s, cursor: to };
    // a move ends a run of kills and a yank, as in text-edit
    mem = { ...mem, last: null };
    idle();
    return finish(true);
  }

  function runCommand(a: string, count: number): PressResult {
    const n = Math.max(1, count);
    const t = s.text;
    const i = s.cursor;
    const tm = typingMode(cfg);
    const insertAt = (at: number, text = "") => {
      if (text) replaceRange(at, at, text, at + text.length);
      else s = { ...s, cursor: at, mark: null };
      if (tm) toMode(tm.id, { back: false });
    };
    const ringTop = mem.ring[0];
    switch (a) {
      case "set-mark":
      case "exchange":
        if (!cfg.mark && !mode.selects) break;
        return stepText(a, n);
      case "delete-char-back": {
        const from = Math.max(lineStart(t, i), i - n);
        if (from < i) {
          ringPush(t.slice(from, i), false);
          replaceRange(from, i, "", from);
        }
        done(from < i);
        return finish(true);
      }
      case "delete-to-end":
      case "change-to-end": {
        const end = lineEnd(t, i);
        if (end > i) ringPush(t.slice(i, end), false);
        replaceRange(i, end, "", i);
        if (a === "change-to-end") insertAt(i);
        done(true);
        return finish(true);
      }
      case "copy-line": {
        const { from, end } = lineRange(n);
        ringPush(t.slice(from, end), true);
        m = { ...m, keys: [], count: "" };
        return finish(true);
      }
      case "substitute": {
        const end = Math.min(lineEnd(t, i), i + n);
        if (end > i) ringPush(t.slice(i, end), false);
        replaceRange(i, end, "", i);
        insertAt(i);
        done(true);
        return finish(true);
      }
      case "put-after":
      case "put-before": {
        if (ringTop === undefined) break;
        const reg = region();
        if (reg) {
          replaceRange(reg[0], reg[1], ringTop, reg[0] + ringTop.length - 1);
          if (modeOf(cfg, m.mode).selects) toMode(restMode(cfg).id);
          done(true);
          return finish(true);
        }
        const piece = ringTop.repeat(n);
        if (mem.lines && s.multiline) {
          if (a === "put-after") {
            const at = lineEnd(t, i);
            replaceRange(at, at, "\n" + Array(n).fill(ringTop).join("\n"), at + 1);
          } else {
            const at = lineStart(t, i);
            replaceRange(at, at, Array(n).fill(ringTop).join("\n") + "\n", at);
          }
        } else {
          const at = a === "put-after" && i < t.length && t[i] !== "\n" ? i + 1 : i;
          replaceRange(at, at, piece, at + piece.length - 1);
        }
        done(true);
        return finish(true);
      }
      case "undo":
      case "redo":
        native = a;
        m = { ...m, keys: [], count: "" };
        return finish(true);
      case "repeat": {
        const change = m.lastChange;
        m = { ...m, keys: [], count: "" };
        if (!change) return finish(true);
        let st: PressResult = { machine: { ...m, recording: null }, state: s, memory: mem, handled: true, inclusive: false };
        for (const k of change) st = press(cfg, st.machine, st.state, st.memory, k, true);
        m = { ...st.machine, lastChange: change, recording: null, keys: [], count: "", op: null, arg: null, seq: [] };
        s = st.state;
        mem = st.memory;
        if (st.killed) killed = st.killed;
        return finish(true);
      }
      case "insert-before":
        insertAt(i);
        return began();
      case "insert-after":
        insertAt(i < lineEnd(t, i) ? i + 1 : i);
        return began();
      case "insert-line-start":
        insertAt(firstNonBlank(t, i));
        return began();
      case "insert-line-end":
        insertAt(lineEnd(t, i));
        return began();
      case "open-below":
      case "open-above": {
        if (!s.multiline) {
          insertAt(a === "open-below" ? t.length : 0);
          return began();
        }
        if (a === "open-below") {
          const at = lineEnd(t, i);
          replaceRange(at, at, "\n", at + 1);
        } else {
          const at = lineStart(t, i);
          replaceRange(at, at, "\n", at);
        }
        if (tm) toMode(tm.id, { back: false });
        return began();
      }
      case "join-lines": {
        // J joins this line and the next; 3J joins three lines
        let st = s;
        for (let k = 0; k < Math.max(1, n - 1); k++) {
          const end = lineEnd(st.text, st.cursor);
          if (end >= st.text.length) break;
          let next = end + 1;
          while (next < st.text.length && /[ \t]/.test(st.text[next])) next++;
          const glue = st.text[next] === "\n" || next >= st.text.length ? "" : " ";
          st = { ...st, text: st.text.slice(0, end) + glue + st.text.slice(next), cursor: end, mark: null };
        }
        const changed = st.text !== s.text;
        s = st;
        done(changed);
        return finish(true);
      }
      default:
        if ((TEXT_ACTIONS as readonly string[]).includes(a)) return stepText(a as TextAction, n);
    }
    idle();
    return finish(true);
  }

  /** an insert-like command: it went on into typing; `.` repeats it with what's typed */
  function began(): PressResult {
    done(true);
    return finish(true);
  }

  /** the Emacs-style commands from text-edit.ts, count times */
  function stepText(a: TextAction, n: number): PressResult {
    const before = s.text;
    for (let k = 0; k < n; k++) {
      const r = step(a, s, mem);
      mem = r.memory;
      if (r.killed) killed = r.killed;
      if (r.pass) {
        pass = r.pass;
        break;
      }
      s = r.state;
    }
    if (mem.lines && killed !== undefined) mem = { ...mem, lines: false };
    done(s.text !== before);
    return finish(true);
  }
}
