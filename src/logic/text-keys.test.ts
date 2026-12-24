import { afterEach, describe, expect, it } from "vitest";
import { setTextPreset } from "./keymap";
import { enterText, forgetTextKeys, onlyCursor, pressText, replacement, textKey, textModeNow } from "./text-keys";

const key = (k: string, code = "", mods = {}) => textKey({ key: k, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })!;
afterEach(() => {
  setTextPreset("default");
  forgetTextKeys();
});

describe("text keys", () => {
  it("the one replacement between two texts", () => {
    expect(replacement("one two three", "one three")).toEqual({ from: 5, to: 9, insert: "" });
    expect(replacement("ab", "aXb")).toEqual({ from: 1, to: 1, insert: "X" });
  });

  it("Vim: a box starts in insert, Esc goes to normal, and an operator waits", () => {
    setTextPreset("vim");
    expect(textModeNow(() => false)).toBeNull();
    enterText();
    expect(textModeNow(() => false)?.says).toBe("INSERT");
    const at = { text: "one two", cursor: 3, mark: null, multiline: false };
    pressText(at, key("Escape"));
    expect(onlyCursor()).toBe(true);
    pressText(at, key("d", "KeyD"));
    expect(textModeNow(() => false)?.says).toBe("NORMAL · d");
  });
});
