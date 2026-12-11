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
    expect(presetSwaps().map((s) => s.from[0])).toEqual(["Ctrl+N", "Ctrl+P", "Ctrl+W", "Ctrl+T"]);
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
});
