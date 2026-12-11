import { describe, expect, it } from "vitest";
import { emptyMemory, step, type EditMemory, type TextAction, type TextState } from "./text-edit";

/** "ab|cd" → state with the cursor at |, the mark at ^ if present ("^ab|cd"). */
function at(spec: string, multiline = false): TextState {
  const mark = spec.indexOf("^");
  const plain = spec.replace("^", "");
  const cursor = plain.indexOf("|");
  const text = plain.replace("|", "");
  return { text, cursor, mark: mark < 0 ? null : mark < spec.indexOf("|") ? mark : mark - 1, multiline };
}
/** the state as "ab|cd" (the mark as ^) */
function show(s: TextState): string {
  const marks: [number, string][] = [[s.cursor, "|"]];
  if (s.mark !== null) marks.push([s.mark, "^"]);
  marks.sort((a, b) => b[0] - a[0] || (a[1] === "|" ? -1 : 1));
  let t = s.text;
  for (const [i, c] of marks) t = t.slice(0, i) + c + t.slice(i);
  return t;
}
/** run commands in a row, keeping the memory */
function run(spec: string, actions: TextAction[], multiline = false, mem: EditMemory = emptyMemory()) {
  let s = at(spec, multiline);
  let m = mem;
  let r;
  for (const a of actions) {
    r = step(a, s, m);
    s = r.state;
    m = r.memory;
  }
  return { s: show(s), m, r: r! };
}

describe("moves", () => {
  it("by character, over a whole emoji", () => {
    expect(run("a|b", ["char-forward"]).s).toBe("ab|");
    expect(run("|ab", ["char-back"]).s).toBe("|ab");
    expect(run("a|😀b", ["char-forward"]).s).toBe("a😀|b");
    expect(run("a😀|b", ["char-back"]).s).toBe("a|😀b");
  });
  it("by word, accents and digits included", () => {
    expect(run("|read the café, 2 pages", ["word-forward", "word-forward", "word-forward"]).s).toBe("read the café|, 2 pages");
    expect(run("read the café|, 2", ["word-back"]).s).toBe("read the |café, 2");
  });
  it("by line and the whole text", () => {
    expect(run("one\ntw|o\nthree", ["line-start"], true).s).toBe("one\n|two\nthree");
    expect(run("one\ntw|o\nthree", ["line-end"], true).s).toBe("one\ntwo|\nthree");
    expect(run("one\ntw|o", ["text-start"]).s).toBe("|one\ntwo");
    expect(run("on|e\ntwo", ["text-end"]).s).toBe("one\ntwo|");
  });
  it("line down and up keep the column, clamped to a short line", () => {
    expect(run("abcd|e\nxy\nlonger", ["line-down"], true).s).toBe("abcde\nxy|\nlonger");
    expect(run("abcd|e\nxy\nlonger", ["line-down", "line-down"], true).s).toBe("abcde\nxy\nlo|nger");
    expect(run("ab\nxyz|w", ["line-up"], true).s).toBe("ab|\nxyzw");
    expect(run("a|b", ["line-up"], true).s).toBe("|ab");
  });
  it("in a one-line box, line down and up go to the page", () => {
    const r = run("ab|c", ["line-down"]);
    expect(r.r.pass).toBe("ArrowDown");
    expect(r.s).toBe("ab|c");
    expect(run("ab|c", ["line-up"]).r.pass).toBe("ArrowUp");
  });
});

describe("the mark and the region", () => {
  it("moves stretch the region from the mark", () => {
    expect(run("|hello world", ["set-mark", "word-forward"]).s).toBe("^hello| world");
  });
  it("cancel and pressing set-mark again end it", () => {
    expect(run("|hello", ["set-mark", "word-forward", "cancel"]).s).toBe("hello|");
    expect(run("he|llo", ["set-mark", "set-mark"]).s).toBe("he|llo");
  });
  it("exchange swaps the cursor and the mark", () => {
    expect(run("|hello world", ["set-mark", "word-forward", "exchange"]).s).toBe("|hello^ world");
  });
  it("kill-region takes the region, copy-region keeps the text", () => {
    const k = run("|hello world", ["set-mark", "word-forward", "kill-region"]);
    expect(k.s).toBe("| world");
    expect(k.m.ring).toEqual(["hello"]);
    expect(k.r.killed).toBe("hello");
    const c = run("|hello world", ["set-mark", "word-forward", "copy-region"]);
    expect(c.s).toBe("hello| world");
    expect(c.m.ring).toEqual(["hello"]);
  });
  it("without a mark, kill-region does nothing", () => {
    expect(run("hel|lo", ["kill-region"]).s).toBe("hel|lo");
  });
  it("an edit ends the region", () => {
    expect(run("|abc", ["set-mark", "char-forward", "delete-char"]).s).toBe("a|c");
  });
});

describe("kills and yanks", () => {
  it("kill-line to the end of the line, then the line break", () => {
    expect(run("ab|cd\nef", ["kill-line"], true).s).toBe("ab|\nef");
    expect(run("ab|cd\nef", ["kill-line", "kill-line"], true).s).toBe("ab|ef");
    expect(run("ab|cd\nef", ["kill-line", "kill-line"], true).m.ring).toEqual(["cd\n"]);
  });
  it("kills in a row join: forward appends, backward prepends", () => {
    expect(run("|one two three", ["kill-word", "kill-word"]).m.ring).toEqual(["one two"]);
    expect(run("one two three|", ["kill-word-back", "kill-word-back"]).m.ring).toEqual(["two three"]);
    // a move in between starts a new entry
    expect(run("|one two three", ["kill-word", "char-forward", "kill-word"]).m.ring).toEqual(["two", "one"]);
  });
  it("yank puts the last kill back; yank-pop swaps it for the one before", () => {
    const mem = { ...emptyMemory(), ring: ["newest", "older", "oldest"] };
    expect(run("a|b", ["yank"], false, mem).s).toBe("anewest|b");
    expect(run("a|b", ["yank", "yank-pop"], false, mem).s).toBe("aolder|b");
    expect(run("a|b", ["yank", "yank-pop", "yank-pop", "yank-pop"], false, mem).s).toBe("anewest|b");
  });
  it("yank-pop only right after a yank", () => {
    const mem = { ...emptyMemory(), ring: ["x", "y"] };
    expect(run("a|b", ["yank-pop"], false, mem).s).toBe("a|b");
    expect(run("a|b", ["yank", "char-forward", "yank-pop"], false, mem).s).toBe("axb|");
  });
  it("yank over a region replaces it", () => {
    const mem = { ...emptyMemory(), ring: ["NEW"] };
    expect(run("|old text", ["set-mark", "word-forward", "yank"], false, mem).s).toBe("NEW| text");
  });
  it("an empty ring yanks nothing", () => {
    expect(run("a|b", ["yank"]).r.edit).toBeUndefined();
  });
  it("delete-char takes one character, the emoji whole", () => {
    expect(run("a|😀b", ["delete-char"]).s).toBe("a|b");
    expect(run("ab|", ["delete-char"]).r.edit).toBeUndefined();
  });
});

describe("transpose and case", () => {
  it("transpose swaps around the cursor, or the last two at the end", () => {
    expect(run("ab|cd", ["transpose"]).s).toBe("acb|d");
    expect(run("abcd|", ["transpose"]).s).toBe("abdc|");
    expect(run("|ab", ["transpose"]).s).toBe("|ab");
  });
  it("upcase, downcase and capitalize from the cursor to the word's end", () => {
    expect(run("|read the essay", ["upcase-word"]).s).toBe("READ| the essay");
    expect(run("READ| THE", ["downcase-word"]).s).toBe("READ the|");
    expect(run("|ÉCOLE de", ["capitalize-word", "capitalize-word"]).s).toBe("École De|");
  });
});
