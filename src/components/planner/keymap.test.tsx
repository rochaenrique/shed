import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { actionOf, clashes, isKey, keysFor, resetKeys, setKeys, useKeymap } from "./keymap";

const key = (k: string, mods: Partial<Pick<KeyboardEvent, "ctrlKey" | "shiftKey" | "altKey" | "metaKey">> = {}, code?: string) =>
  new KeyboardEvent("keydown", { key: k, code: code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k), ...mods });

describe("the keymap", () => {
  afterEach(() => resetKeys());

  it("matches the default keys, and changed ones instead once set", () => {
    expect(actionOf(key("ArrowDown"), "list")).toBe("list-down");
    setKeys("list-down", ["Ctrl+N"]);
    expect(actionOf(key("ArrowDown"), "list")).toBe(null);
    expect(actionOf(key("n", { ctrlKey: true }), "list")).toBe("list-down");
    resetKeys("list-down");
    expect(keysFor("list-down")).toEqual(["Down"]);
  });

  it("ignores plain keys while typing, for the app-wide ones", () => {
    expect(actionOf(key("/", {}, "Slash"), "global", false)).toBe("palette-open");
    expect(actionOf(key("/", {}, "Slash"), "global", true)).toBe(null);
    expect(actionOf(key("k", { ctrlKey: true }), "global", true)).toBe("palette-open");
  });

  it("gives the task moves their keys, and finds clashes", () => {
    expect(isKey(key("ArrowUp", { altKey: true }), "cmd:task-move-up")).toBe(true);
    expect(keysFor("cmd:task-done")).toEqual(["D"]);
    expect(keysFor("cmd:task-delete")).toEqual(["Delete"]);
    // single letters are for when no text box has focus
    expect(actionOf(key("d"), "global", false)).toBe("cmd:task-done");
    expect(actionOf(key("d"), "global", true)).toBe(null);
    expect(clashes("undo", "Ctrl+K").map((a) => a.id)).toContain("palette-open");
  });

  it("re-renders hints that read through useKeymap when a key changes", () => {
    function Hint() {
      const km = useKeymap();
      return <span>{km.text("list-down")}</span>;
    }
    render(<Hint />);
    expect(screen.getByText("Down")).toBeTruthy();
    act(() => setKeys("list-down", ["Ctrl+N"]));
    expect(screen.getByText("Ctrl+N")).toBeTruthy();
  });
});
