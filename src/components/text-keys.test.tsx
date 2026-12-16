import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keysFor, resetKeys, setKeys, setTextPreset } from "./planner/keymap";
import { resetTextKeys, TextKeys } from "./text-keys";

function Box({ multiline = false, start = "" }: { multiline?: boolean; start?: string }) {
  const [v, setV] = useState(start);
  return (
    <>
      <TextKeys />
      {multiline ? <textarea aria-label="box" value={v} onChange={(e) => setV(e.target.value)} /> : <input aria-label="box" value={v} onChange={(e) => setV(e.target.value)} />}
      <output aria-label="saved">{v}</output>
    </>
  );
}

const key = (el: Element, k: string, code: string, mods: { ctrlKey?: boolean; altKey?: boolean } = {}) => act(() => void fireEvent.keyDown(el, { key: k, code, ...mods }));
const caret = (el: HTMLInputElement | HTMLTextAreaElement, i: number) => el.setSelectionRange(i, i);

beforeEach(() => {
  resetKeys();
  resetTextKeys();
});
afterEach(() => resetKeys());

describe("editing keys in text boxes", () => {
  it("do nothing by default: the browser's keys", () => {
    render(<Box start="hello world" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    caret(el, 5);
    key(el, "k", "KeyK", { ctrlKey: true });
    expect(screen.getByLabelText("saved").textContent).toBe("hello world");
  });

  it("with Emacs, Ctrl+K kills to the end and Ctrl+Y puts it back; React sees each change", () => {
    setTextPreset("emacs");
    render(<Box start="hello world" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    el.focus();
    caret(el, 5);
    key(el, "k", "KeyK", { ctrlKey: true });
    expect(screen.getByLabelText("saved").textContent).toBe("hello");
    key(el, "a", "KeyA", { ctrlKey: true });
    key(el, "y", "KeyY", { ctrlKey: true });
    expect(screen.getByLabelText("saved").textContent).toBe(" worldhello");
  });

  it("the mark: Ctrl+Space, a move, then kill the region (Ctrl+X in a browser, which keeps Ctrl+W)", () => {
    setTextPreset("emacs");
    render(<Box start="read the essay" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    el.focus();
    caret(el, 0);
    key(el, " ", "Space", { ctrlKey: true });
    key(el, "f", "KeyF", { altKey: true });
    // the region shows as the selection
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 4]);
    key(el, "x", "KeyX", { ctrlKey: true });
    expect(screen.getByLabelText("saved").textContent).toBe(" the essay");
  });

  it("the editing key wins over the app's: the page never sees Ctrl+K from a box", () => {
    setTextPreset("emacs");
    let seen = 0;
    const onKey = () => seen++;
    window.addEventListener("keydown", onKey);
    render(<Box start="abc" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    caret(el, 1);
    key(el, "k", "KeyK", { ctrlKey: true });
    // a key it doesn't use goes on as before
    key(el, "z", "KeyZ", { ctrlKey: true });
    window.removeEventListener("keydown", onKey);
    expect(seen).toBe(1);
  });

  it("in a one-line box, line down (Alt+N in a browser) hands the page a Down arrow (the next row)", () => {
    setTextPreset("emacs");
    const arrows: string[] = [];
    render(<Box start="abc" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    el.addEventListener("keydown", (e) => arrows.push(e.key));
    key(el, "n", "KeyN", { altKey: true });
    expect(arrows).toEqual(["ArrowDown"]);
  });

  it("in a textarea, line down moves down a line", () => {
    setTextPreset("emacs");
    render(<Box multiline start={"abc\ndef"} />);
    const el = screen.getByLabelText<HTMLTextAreaElement>("box");
    el.focus();
    caret(el, 2);
    key(el, "n", "KeyN", { altKey: true });
    expect(el.selectionStart).toBe(6);
  });

  it("a key given by hand works without the preset; switching preset drops it", () => {
    setKeys("text:kill-line", ["Alt+K"]);
    render(<Box start="hello world" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    caret(el, 5);
    key(el, "k", "KeyK", { altKey: true });
    expect(screen.getByLabelText("saved").textContent).toBe("hello");
    setTextPreset("emacs");
    expect(keysFor("text:kill-line")).toEqual(["Ctrl+K"]);
  });

  it("the keys a browser keeps are swapped, the desktop app keeps Emacs's own; the palette's keys follow the preset", async () => {
    const { presetSwaps } = await import("./planner/keymap");
    setTextPreset("emacs");
    expect(keysFor("text:kill-region")).toEqual(["Ctrl+X"]);
    // the moving keys' first (Next row, Previous row, Left, Right), then the text boxes'
    expect(presetSwaps().map((s) => s.from[0])).toEqual(["Ctrl+N", "Ctrl+P", "Ctrl+B", "Ctrl+F", "Ctrl+N", "Ctrl+P", "Ctrl+X Ctrl+X", "Ctrl+W", "Ctrl+T"]);
    expect(presetSwaps()[0].to).toEqual(["Alt+N"]);
    expect(keysFor("palette-tree")).toEqual(["Ctrl+Shift+E"]);
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    try {
      expect(keysFor("text:kill-region")).toEqual(["Ctrl+W"]);
      expect(presetSwaps()).toEqual([]);
    } finally {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    }
    setTextPreset("default");
    expect(keysFor("palette-tree")).toEqual(["Ctrl+E"]);
  });

  it("with Vim, a box starts typing; Esc goes to normal, where keys are commands and the mode shows at the box", () => {
    setTextPreset("vim");
    render(<Box start="one two three" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    act(() => el.focus());
    expect(screen.getByTestId("text-mode").textContent).toBe("INSERT");
    caret(el, 0);
    key(el, "Escape", "Escape");
    expect(screen.getByTestId("text-mode").textContent).toBe("NORMAL");
    // a letter with no action types nothing
    key(el, "z", "KeyZ");
    expect(screen.getByLabelText("saved").textContent).toBe("one two three");
    key(el, "d", "KeyD");
    expect(screen.getByTestId("text-mode").textContent).toBe("NORMAL · d");
    key(el, "w", "KeyW");
    expect(screen.getByLabelText("saved").textContent).toBe("two three");
    key(el, ".", "Period");
    expect(screen.getByLabelText("saved").textContent).toBe("three");
  });

  it("Vim's chords and symbols: g g, $, and a second Esc goes to the page", () => {
    setTextPreset("vim");
    let escs = 0;
    const onKey = (e: KeyboardEvent) => void (e.key === "Escape" && escs++);
    window.addEventListener("keydown", onKey);
    render(<Box multiline start={"abc\ndef"} />);
    const el = screen.getByLabelText<HTMLTextAreaElement>("box");
    el.focus();
    caret(el, 5);
    key(el, "Escape", "Escape");
    key(el, "g", "KeyG");
    key(el, "g", "KeyG");
    expect(el.selectionStart).toBe(0);
    act(() => void fireEvent.keyDown(el, { key: "$", code: "Digit4", shiftKey: true }));
    expect(el.selectionStart).toBe(2);
    key(el, "Escape", "Escape");
    window.removeEventListener("keydown", onKey);
    expect(escs).toBe(1);
  });

  it("a mode of your own, and a chord typed in by hand", async () => {
    const { addTextMode, textSetup } = await import("./planner/keymap");
    setTextPreset("emacs");
    const id = addTextMode("Move");
    expect(textSetup().modes.map((m) => m.id)).toEqual(["edit", "move"]);
    expect(textSetup().mark).toBe(true);
    // in a browser Ctrl+X kills the region (a whole binding wins over a chord), so another start
    setKeys("text:mode-move@edit", ["Ctrl+C M"]);
    setKeys(`text:char-forward@${id}`, ["F"]);
    setKeys(`text:mode-edit@${id}`, ["Esc"]);
    render(<Box start="abc" />);
    const el = screen.getByLabelText<HTMLInputElement>("box");
    el.focus();
    caret(el, 0);
    key(el, "c", "KeyC", { ctrlKey: true });
    key(el, "m", "KeyM");
    expect(screen.getByTestId("text-mode").textContent).toBe("MOVE");
    key(el, "f", "KeyF");
    expect(el.selectionStart).toBe(1);
    expect(screen.getByLabelText("saved").textContent).toBe("abc");
    key(el, "Escape", "Escape");
    expect(screen.getByTestId("text-mode").textContent).toBe("EDITING");
    // switching preset drops the modes of your own
    setTextPreset("default");
    expect(textSetup().modes.map((m) => m.id)).toEqual(["edit"]);
  });
});
