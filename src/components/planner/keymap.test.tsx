import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { actionOf, clashes, extendFromText, hiddenBy, isKey, keysFor, resetKeys, setKeys, setTextPreset, TEXT_PRESETS } from "@/logic/keymap";
import { useKeymap } from "./use-stores";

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

  it("has keys for the status, deadline and current block commands, none clashing", () => {
    expect(actionOf(key("l"), "global", false)).toBe("cmd:task-status-backlog");
    expect(actionOf(key("w"), "global", false)).toBe("cmd:task-deadline-week");
    expect(actionOf(key("D", { shiftKey: true }), "global", false)).toBe("cmd:block-done");
    // a capital letter while typing stays a letter
    expect(actionOf(key("D", { shiftKey: true }), "global", true)).toBe(null);
    for (const id of ["cmd:task-status-next", "cmd:task-status-inbox", "cmd:task-status-backlog", "cmd:task-status-dropped", "cmd:task-deadline-week", "cmd:block-done", "cmd:block-partial", "cmd:block-skip", "cmd:block-fix"])
      for (const k of keysFor(id)) expect(clashes(id, k).map((a) => a.id)).toEqual([]);
  });

  it("has keys for every block of the task, free in every preset", () => {
    for (const { id: preset } of TEXT_PRESETS) {
      resetKeys();
      setTextPreset(preset);
      for (const id of ["cmd:marks-task", "cmd:marks-series", "cmd:marks-next", "cmd:marks-prev"]) {
        expect(keysFor(id)).toHaveLength(1);
        for (const k of keysFor(id)) expect([...clashes(id, k), ...hiddenBy(id, k)].map((a) => a.id)).toEqual([]);
      }
    }
    setTextPreset("default");
    // a plain key types while a text box has focus
    expect(actionOf(key("b"), "global", false)).toBe("cmd:marks-task");
    expect(actionOf(key("b"), "global", true)).toBe(null);
  });

  it("selects several tasks with Alt+Shift+Up / Down (and Shift+Up / Down outside text boxes), clashing with nothing", () => {
    expect(actionOf(key("ArrowDown", { shiftKey: true, altKey: true }), "outline")).toBe("outline-extend-down");
    expect(actionOf(key("ArrowDown", { shiftKey: true }), "outline")).toBe("outline-extend-down");
    // in a text box only the one that works while typing
    const from = (e: KeyboardEvent, target: HTMLElement) => Object.defineProperty(e, "target", { value: target });
    const input = document.createElement("input");
    expect(extendFromText(from(key("ArrowDown", { shiftKey: true }), input))).toBe(false);
    expect(extendFromText(from(key("ArrowDown", { shiftKey: true, altKey: true }), input))).toBe(true);
    expect(extendFromText(from(key("ArrowDown", { shiftKey: true }), document.body))).toBe(true);
    expect(actionOf(key("ArrowUp", { shiftKey: true }), "list")).toBe("list-extend-up");
    for (const id of ["outline-extend-up", "outline-extend-down", "list-extend-up", "list-extend-down"]) for (const k of keysFor(id)) {
      expect(clashes(id, k).map((a) => a.id)).toEqual([]);
      // no text-box key (the Emacs preset's either) hides them
      expect(hiddenBy(id, k).map((a) => a.id)).toEqual([]);
    }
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

describe("one set of moving keys everywhere (14 Dec 2026)", () => {
  afterEach(() => resetKeys());
  it("a grid's cursor and the outline's selecting follow the list's keys", () => {
    setKeys("list-down", ["Down", "J"]);
    expect(keysFor("grid-down")).toEqual(["Down", "J"]);
    expect(actionOf({ key: "j" } as KeyboardEvent, "grid")).toBe("grid-down");
    setKeys("list-extend-up", ["Shift+K"]);
    expect(keysFor("outline-extend-up")).toEqual(["Shift+K"]);
    expect(keysFor("grid-extend-up")).toEqual(["Shift+K"]);
  });

  it("setting a grid move's keys sets the list's", () => {
    setKeys("grid-left", ["Left", "H"]);
    expect(keysFor("list-collapse")).toEqual(["Left", "H"]);
  });

  it("a moving key clashes with the outline's and a grid's own keys", () => {
    expect(clashes("list-down", "Alt+Up").map((a) => a.id)).toContain("grid-move-up");
    expect(clashes("list-down", "Shift+Enter").map((a) => a.id)).toContain("outline-new");
  });
});
