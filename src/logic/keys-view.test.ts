import { afterEach, describe, expect, it } from "vitest";
import { bindKey, keymapNow, keysFor, KEY_ACTIONS, readKeys, resetKeys, systemKey } from "./keymap";
import { keyActionsPressed, keyActionsShown, keyWarnings, pressedIn } from "./keys-view";

afterEach(() => resetKeys());
const action = (id: string) => KEY_ACTIONS.find((a) => a.id === id)!;

describe("changing keys", () => {
  it("a key pressed is added, takes the place of one, or removes it", () => {
    const [first] = keysFor("undo");
    expect(bindKey("undo", "add", "Ctrl+Alt+F9")).toBeNull();
    expect(keysFor("undo")).toContain("Ctrl+Alt+F9");
    // one it has already changes nothing
    expect(bindKey("undo", "add", "Ctrl+Alt+F9")).toBeUndefined();
    bindKey("undo", first, "Ctrl+Alt+F8");
    expect(keysFor("undo")[0]).toBe("Ctrl+Alt+F8");
    expect(bindKey("undo", "Ctrl+Alt+F8", "Delete")).toBe("Ctrl+Alt+F8 removed");
    expect(keysFor("undo")).not.toContain("Ctrl+Alt+F8");
    // the first key is another action's too now
    expect(bindKey("redo", "add", "Ctrl+Alt+F9")).toMatch(/^Ctrl\+Alt\+F9 is also “/);
    expect(keyWarnings(keymapNow(), "redo", action("redo"), ["Ctrl+Alt+F9"], true)).toHaveLength(1);
  });

  it("reads chords for text keys only, and says what browsers keep", () => {
    expect(readKeys("ctrl+x ctrl+x", "text")).toBe("Ctrl+X Ctrl+X");
    expect(readKeys("hyper+p", "global")).toBeNull();
    expect(keyWarnings(keymapNow(), "undo", action("undo"), ["Ctrl+T"], false).at(-1)).toMatch(/^Ctrl\+T: browsers keep it/);
    expect(systemKey("desktop-capture")).toMatch(/^CommandOrControl\+/);
  });

  it("finds an action by keys pressed: those, then what goes on from them, then what has them somewhere", () => {
    const g = { combo: "G" };
    expect([pressedIn("G", [g]), pressedIn("G G", [g]), pressedIn("Ctrl+X G", [g]), pressedIn("Ctrl+G", [g]), pressedIn("G", [g, g])]).toEqual([0, 1, 2, null, null]);
    // a symbol is written as what it types
    expect(pressedIn("$", [{ combo: "4", symbol: "$" }])).toBe(0);
    const ids = keyActionsPressed(keymapNow(), [{ combo: "Ctrl+K" }], false).map((x) => x.id);
    expect(ids).toContain("palette-open");
    expect(keyActionsPressed(keymapNow(), [{ combo: "Ctrl+Alt+F9" }], false)).toEqual([]);
  });

  it("finds an action by its name or its key; the desktop's only there", () => {
    const ids = (filter: string, desktop: boolean) => keyActionsShown(keymapNow(), "edit", filter, desktop).map((a) => a.id);
    expect(ids("ctrl+z", false)).toContain("undo");
    expect(ids("", false)).not.toContain("desktop-capture");
    expect(ids("", true)).toContain("desktop-capture");
  });
});
