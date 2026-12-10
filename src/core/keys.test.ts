import { describe, expect, it } from "vitest";
import { comboOf, hasCommandModifier, normalizeCombo, toAccelerator, worksWhileTyping } from "./keys";

const ev = (key: string, code: string, m: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {}) => ({
  key,
  code,
  ctrlKey: !!m.ctrl,
  metaKey: !!m.meta,
  altKey: !!m.alt,
  shiftKey: !!m.shift,
});

describe("key combinations", () => {
  it("reads events: letters by physical key, Ctrl or Cmd as Ctrl, named arrows", () => {
    expect(comboOf(ev("p", "KeyP", { ctrl: true }))).toBe("Ctrl+P");
    expect(comboOf(ev("n", "KeyN", { meta: true }))).toBe("Ctrl+N");
    expect(comboOf(ev("Z", "KeyZ", { ctrl: true, shift: true }))).toBe("Ctrl+Shift+Z");
    expect(comboOf(ev("ArrowUp", "ArrowUp", { alt: true }))).toBe("Alt+Up");
    expect(comboOf(ev("Tab", "Tab", { shift: true }))).toBe("Shift+Tab");
    expect(comboOf(ev("Escape", "Escape"))).toBe("Esc");
    // Alt changes `key` on some layouts; the physical key still reads as the letter
    expect(comboOf(ev("π", "KeyP", { alt: true }))).toBe("Alt+P");
  });

  it("leaves Shift out of a symbol that needs it, and ignores a modifier alone", () => {
    expect(comboOf(ev("/", "Slash"))).toBe("/");
    expect(comboOf(ev("?", "Slash", { shift: true }))).toBe("?");
    expect(comboOf(ev("Control", "ControlLeft", { ctrl: true }))).toBeNull();
  });

  it("normalizes typed combinations", () => {
    expect(normalizeCombo("ctrl+p")).toBe("Ctrl+P");
    expect(normalizeCombo("cmd + shift + z")).toBe("Ctrl+Shift+Z");
    expect(normalizeCombo("Shift+Alt+ArrowDown")).toBe("Alt+Shift+Down");
    expect(normalizeCombo("/")).toBe("/");
    expect(normalizeCombo("Ctrl++")).toBe("Ctrl++");
    expect(normalizeCombo("hyper+x")).toBeNull();
    // what an event reads as and what is typed are the same text
    expect(normalizeCombo(comboOf(ev("ArrowDown", "ArrowDown", { ctrl: true }))!)).toBe("Ctrl+Down");
  });

  it("knows which work while typing, and the desktop's form", () => {
    expect(hasCommandModifier("Ctrl+P")).toBe(true);
    expect(hasCommandModifier("Shift+Tab")).toBe(false);
    expect(hasCommandModifier("/")).toBe(false);
    expect(worksWhileTyping("F2")).toBe(true);
    expect(worksWhileTyping("Shift+F2")).toBe(true);
    expect(worksWhileTyping("d")).toBe(false);
    expect(worksWhileTyping("Ctrl+D")).toBe(true);
    expect(toAccelerator("Ctrl+Alt+Space")).toBe("CommandOrControl+Alt+Space");
    expect(toAccelerator("Alt+Up")).toBe("Alt+ArrowUp");
  });
});
