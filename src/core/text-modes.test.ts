import { describe, expect, it } from "vitest";
import { emptyMemory, type EditMemory, type TextState } from "./text-edit";
import { press, startMachine, type Key, type Machine, type ModeConfig, type ModeDef } from "./text-modes";

const VIM_MODES: ModeDef[] = [
  { id: "normal", name: "Normal", types: false, selects: false, cursor: "block" },
  { id: "insert", name: "Insert", types: true, selects: false, cursor: "bar" },
  { id: "visual", name: "Visual", types: false, selects: true, cursor: "block" },
];
const MOVES: Record<string, string> = {
  h: "char-back",
  l: "char-forward",
  j: "line-down",
  k: "line-up",
  w: "word-next",
  b: "word-back",
  e: "word-end",
  "0": "line-start",
  $: "line-end",
  "^": "line-first",
  "g g": "text-start",
  G: "text-end",
  f: "find-forward",
  t: "till-forward",
  F: "find-back",
  ";": "find-repeat",
};
const KEYS: Record<string, Record<string, string>> = {
  normal: {
    ...MOVES,
    d: "op-delete",
    c: "op-change",
    y: "op-copy",
    "g U": "op-upcase",
    x: "delete-char",
    X: "delete-char-back",
    D: "delete-to-end",
    p: "put-after",
    P: "put-before",
    u: "undo",
    ".": "repeat",
    i: "insert-before",
    a: "insert-after",
    A: "insert-line-end",
    o: "open-below",
    r: "replace-char",
    J: "join-lines",
    v: "mode-visual",
  },
  insert: { Esc: "mode-normal" },
  visual: { ...MOVES, d: "op-delete", y: "op-copy", Esc: "mode-normal", v: "mode-normal" },
};
// a key here is its character ("G" is Shift+G); "Esc" is Esc
const resolveIn =
  (table: Record<string, Record<string, string>>) =>
  (mode: string, keys: Key[]): string | "prefix" | null => {
    const seq = keys.map((k) => k.char ?? k.combo).join(" ");
    const t = table[mode] ?? {};
    if (t[seq]) return t[seq];
    return Object.keys(t).some((b) => b.startsWith(seq + " ")) ? "prefix" : null;
  };
const vim: ModeConfig = { modes: VIM_MODES, start: "normal", mark: false, resolve: resolveIn(KEYS) };

function keyOf(k: string): Key {
  if (k === "Esc" || k === "Enter" || k === "Backspace") return { combo: k, char: null };
  return { combo: /[a-z]/.test(k) ? k.toUpperCase() : /[A-Z]/.test(k) ? `Shift+${k}` : k, char: k };
}

/** Types keys into a box: "<Esc>" for Esc; the rest one character each. Unhandled characters in insert mode are typed as the browser would. */
function run(cfg: ModeConfig, text: string, cursor: number, keys: string, multiline = false) {
  let s: TextState = { text, cursor, mark: null, multiline };
  let m: Machine = startMachine(cfg);
  let mem: EditMemory = emptyMemory();
  let native: string | undefined;
  const list = keys.match(/<[A-Za-z]+>|./g) ?? [];
  for (const raw of list) {
    const k = keyOf(raw.startsWith("<") ? raw.slice(1, -1) : raw);
    const r = press(cfg, m, s, mem, k);
    m = r.machine;
    mem = r.memory;
    s = r.state;
    if (r.native) native = r.native;
    if (!r.handled) {
      // the browser types it
      const ch = k.combo === "Enter" ? "\n" : k.char;
      if (ch) s = { ...s, text: s.text.slice(0, s.cursor) + ch + s.text.slice(s.cursor), cursor: s.cursor + 1 };
    }
  }
  return { text: s.text, cursor: s.cursor, mode: m.mode, mark: s.mark, native, ring: mem.ring };
}

describe("Vim's grammar in a text box", () => {
  it("operators take a motion, a count, or twice for the line", () => {
    expect(run(vim, "one two three", 0, "dw").text).toBe("two three");
    expect(run(vim, "one two three four", 0, "2dw").text).toBe("three four");
    expect(run(vim, "one two three four", 0, "d2w").text).toBe("three four");
    expect(run(vim, "one two", 0, "de").text).toBe(" two");
    expect(run(vim, "abc\ndef\nghi", 5, "dd", true).text).toBe("abc\nghi");
    expect(run(vim, "abc\ndef\nghi", 1, "2dd", true).text).toBe("ghi");
    expect(run(vim, "only line", 3, "dd").text).toBe("");
  });

  it("change goes on typing; Esc comes back a character, as Vim does", () => {
    const r = run(vim, "one two", 0, "cwyes<Esc>");
    expect(r.text).toBe("yes two");
    expect(r.mode).toBe("normal");
    expect(r.cursor).toBe(2);
  });

  it(". repeats the last change, typed text included", () => {
    expect(run(vim, "a b c d", 0, "cwX<Esc>w.w.").text).toBe("X X X d");
    expect(run(vim, "abcdef", 0, "x..").text).toBe("def");
    expect(run(vim, "abc\ndef\nghi\njkl", 0, "dd.", true).text).toBe("ghi\njkl");
  });

  it("finds on the line: f, t, ; and with an operator", () => {
    expect(run(vim, "a,b,c,d", 0, "f,").cursor).toBe(1);
    expect(run(vim, "a,b,c,d", 0, "f,;").cursor).toBe(3);
    expect(run(vim, "a,b,c,d", 0, "dt,").text).toBe(",b,c,d");
    expect(run(vim, "a,b,c,d", 0, "df,").text).toBe("b,c,d");
    expect(run(vim, "a,b,c,d", 6, "dF,").text).toBe("a,b,cd");
  });

  it("chords and line ends: g g, G, 0, ^, $", () => {
    expect(run(vim, "abc\ndef", 6, "gg", true).cursor).toBe(0);
    expect(run(vim, "abc\ndef", 0, "G", true).cursor).toBe(6);
    expect(run(vim, "  abc", 4, "^").cursor).toBe(2);
    expect(run(vim, "  abc", 4, "0").cursor).toBe(0);
    // the block cursor sits on the last character
    expect(run(vim, "abc", 0, "$").cursor).toBe(2);
    expect(run(vim, "abc def", 0, "gUw").text).toBe("ABC def");
  });

  it("yank and put, by characters and by lines", () => {
    expect(run(vim, "ab", 0, "ylp").text).toBe("aab");
    expect(run(vim, "one\ntwo", 0, "yyjp", true).text).toBe("one\ntwo\none");
    expect(run(vim, "one\ntwo", 4, "ddP", true).text).toBe("two\none");
    expect(run(vim, "one two", 0, "dwP").text).toBe("one two");
  });

  it("visual mode: the region takes in the cursor's character; an operator goes back to normal", () => {
    const r = run(vim, "one two", 0, "ved");
    expect(r.text).toBe(" two");
    expect(r.mode).toBe("normal");
    expect(run(vim, "one two", 0, "vey$p").text).toBe("one twoone");
  });

  it("insert commands, open, join, replace, counts on x", () => {
    expect(run(vim, "abc", 0, "Axy<Esc>").text).toBe("abcxy");
    expect(run(vim, "abc", 0, "a-<Esc>").text).toBe("a-bc");
    expect(run(vim, "one\ntwo", 0, "onew<Esc>", true).text).toBe("one\nnew\ntwo");
    expect(run(vim, "one\n  two", 0, "J", true).text).toBe("one two");
    expect(run(vim, "abc", 0, "rz").text).toBe("zbc");
    expect(run(vim, "abcdef", 0, "3x").text).toBe("def");
    expect(run(vim, "abcdef", 3, "X").text).toBe("abdef");
  });

  it("u asks the box for its own undo; unbound letters type nothing in normal mode", () => {
    expect(run(vim, "abc", 0, "u").native).toBe("undo");
    expect(run(vim, "abc", 0, "zq").text).toBe("abc");
  });

  it("starts in the start mode: insert, then Esc to normal", () => {
    const r = run({ ...vim, start: "insert" }, "", 0, "hi<Esc>x");
    expect(r.text).toBe("h");
  });
});

describe("one mode that types (Emacs, plain keys)", () => {
  const EMACS: ModeDef[] = [{ id: "edit", name: "Editing", types: true, selects: false, cursor: "bar" }];
  const table = { edit: { "Ctrl+K": "kill-line", "Ctrl+Y": "yank", "Ctrl+Space": "set-mark", "Alt+F": "word-forward", "Ctrl+W": "kill-region", "Ctrl+X Ctrl+X": "exchange" } };
  const resolve = (mode: string, keys: Key[]) => {
    const seq = keys.map((k) => k.combo).join(" ");
    const t = (table as Record<string, Record<string, string>>)[mode] ?? {};
    if (t[seq]) return t[seq];
    return Object.keys(t).some((b) => b.startsWith(seq + " ")) ? "prefix" : null;
  };
  const go = (mark: boolean, text: string, cursor: number, combos: string[]) => {
    const cfg: ModeConfig = { modes: EMACS, start: "edit", mark, resolve };
    let s: TextState = { text, cursor, mark: null, multiline: false };
    let m = startMachine(cfg);
    let mem = emptyMemory();
    for (const c of combos) {
      const r = press(cfg, m, s, mem, { combo: c, char: null });
      ({ machine: m, state: s, memory: mem } = r);
    }
    return s;
  };

  it("kills and the mark as before; Ctrl+X Ctrl+X swaps the cursor and the mark", () => {
    expect(go(true, "hello world", 5, ["Ctrl+K"]).text).toBe("hello");
    expect(go(true, "read the essay", 0, ["Ctrl+Space", "Alt+F", "Ctrl+W"]).text).toBe(" the essay");
    const s = go(true, "read the essay", 0, ["Ctrl+Space", "Alt+F", "Ctrl+X", "Ctrl+X"]);
    expect([s.cursor, s.mark]).toEqual([0, 4]);
  });

  it("with the mark off, set-mark does nothing", () => {
    expect(go(false, "read the essay", 0, ["Ctrl+Space", "Alt+F"]).mark).toBe(null);
  });
});

describe("selections the browser leaves", () => {
  it("in normal mode a selection isn't a region: c still waits for a motion", () => {
    const s: TextState = { text: "one two", cursor: 0, mark: 4, multiline: false };
    let m = startMachine(vim);
    let mem = emptyMemory();
    let st = s;
    for (const k of ["c", "w"]) {
      const r = press(vim, m, st, mem, keyOf(k));
      ({ machine: m, state: st, memory: mem } = r);
    }
    expect([st.text, m.mode]).toEqual([" two", "insert"]);
  });
});
