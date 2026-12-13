// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { listAction, listStep, typeAhead } from "./lister";

const key = (k: string, target: EventTarget = document.body, mods: Partial<KeyboardEventInit> = {}) => {
  const e = new KeyboardEvent("keydown", { key: k, ...mods });
  Object.defineProperty(e, "target", { value: target });
  return e;
};

describe("the list keys, the same in every list", () => {
  it("next, previous, first, last and a page, clamped to the list", () => {
    expect(listStep("list-down", 3, 5)).toBe(4);
    expect(listStep("list-down", 4, 5)).toBe(4);
    expect(listStep("list-up", 0, 5)).toBe(0);
    expect(listStep("list-first", 3, 5)).toBe(0);
    expect(listStep("list-last", 0, 5)).toBe(4);
    expect(listStep("list-page-down", 0, 30)).toBe(10);
    expect(listStep("list-page-up", 5, 30)).toBe(0);
    expect(listStep("list-down", 0, 0)).toBeNull();
    expect(listStep("list-open", 0, 5)).toBeNull();
  });

  it("in a list's search box, Home and End stay the box's; ↑↓ and PgUp/PgDn move", () => {
    const box = document.createElement("input");
    expect(listAction(key("Home"))).toBe("list-first");
    expect(listAction(key("Home", box))).toBeNull();
    expect(listAction(key("End", box))).toBeNull();
    expect(listAction(key("ArrowDown", box))).toBe("list-down");
    expect(listAction(key("PageDown", box))).toBe("list-page-down");
  });

  it("a letter goes to the next row starting with it; the same letter again, to the one after", () => {
    const rows = ["Undo", "Redo", "Rename", "Save"];
    expect(typeAhead(key("r"), rows, 0)).toBe(1);
    expect(typeAhead(key("r"), rows, 1)).toBe(2);
    expect(typeAhead(key("x"), rows, 0)).toBeNull();
    expect(typeAhead(key("r", document.createElement("input")), rows, 0)).toBeNull();
  });
});
