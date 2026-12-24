import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { KeyBinds } from "./key-binds";
import { keysFor, resetKeys } from "@/logic/keymap";

function Harness() {
  const [editing, setEditing] = useState<string | null>(null);
  return <KeyBinds id="cmd:area-next" editing={editing} onEditing={setEditing} />;
}
const press = (key: string, mods: KeyboardEventInit = {}) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })));

afterEach(() => resetKeys());

describe("a command's keys in the palette: + adds one, a key clicked changes or removes it", () => {
  it("+ then a key adds it; Esc adds nothing", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Add a key" }));
    press("b", { ctrlKey: true });
    expect(keysFor("cmd:area-next")).toEqual(["F6", "Ctrl+B"]);
    fireEvent.click(screen.getByRole("button", { name: "Add a key" }));
    press("Escape");
    expect(keysFor("cmd:area-next")).toEqual(["F6", "Ctrl+B"]);
  });

  it("a key clicked: the next key replaces it in its place; Delete removes it", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTitle(/^F6:/));
    press("F7");
    expect(keysFor("cmd:area-next")).toEqual(["F7"]);
    fireEvent.click(screen.getByTitle(/^F7:/));
    press("Delete");
    expect(keysFor("cmd:area-next")).toEqual([]);
  });
});
