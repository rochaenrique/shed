import { describe, expect, it } from "vitest";
import { COMMANDS } from "./commands";
import { menuRows, MENUS, type MenuState } from "./menus";

const all = new Map(COMMANDS.map((c) => [c.id, c]));
const state: MenuState = { target: null, canUndo: false, canRedo: true, layouts: [{ id: "today", name: "Today" }], current: "today", edited: false, missing: false };
const labels = (name: string, s = state, cmds = all) => menuRows(MENUS.find((m) => m.name === name)!, s, cmds).map((r) => (r === "-" ? r : `${r.label}${r.disabled ? " (off)" : ""}`));

describe("the menus", () => {
  it("name only commands there are", () => {
    for (const m of MENUS) for (const it of m.items(state)) if (typeof it === "string" && it !== "-") expect(all.has(it), it).toBe(true);
  });

  it("what isn't here is left out, and no line is doubled or last", () => {
    const few = new Map(["export", "sync"].map((id) => [id, all.get(id)!]));
    expect(labels("File", state, few)).toEqual(["Export…", "-", "Sync…"]);
  });

  it("what has nothing to do is off: undo, saving a layout as it was, removing the last one", () => {
    expect(labels("Edit").slice(0, 2)).toEqual(["Undo (off)", "Redo"]);
    expect(labels("Layout")).toEqual(expect.arrayContaining(["Today", "Save (off)", "Remove (off)"]));
    expect(labels("Layout", { ...state, edited: true })).toContain("Save");
    expect(labels("Task")[0]).toBe("Select a task first (off)");
    expect(labels("Task", { ...state, target: "Essay" })[0]).toBe("On: Essay (off)");
  });
});
