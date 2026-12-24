import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { MENU_EVENT } from "@/lib/desktop-events";
import { MenuBar } from "./menu-bar";
import { chooseLayout, resetLayoutsForTest } from "@/logic/layouts";

const itemsOf = () => [...document.querySelectorAll("[role=menu] button")].map((b) => b.textContent);

describe("the menu bar", () => {
  beforeEach(() => {
    localStorage.clear();
    resetLayoutsForTest();
    chooseLayout("plan");
  });

  it("items are the palette's commands, with their keys; running one sends its id", () => {
    const sent: string[] = [];
    const on = (e: Event) => sent.push((e as CustomEvent<string>).detail);
    window.addEventListener(MENU_EVENT, on);
    render(<MenuBar canUndo={false} canRedo />);
    fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
    expect(itemsOf()).toContain("Import…Ctrl+O");
    expect(itemsOf()).toContain("Export…Ctrl+Shift+S");
    // the desktop app's own aren't in a browser
    expect(itemsOf().some((t) => t?.startsWith("Quit"))).toBe(false);
    // hovering another menu while one is open opens it
    fireEvent.pointerEnter(screen.getByRole("menuitem", { name: "Edit" }));
    expect((screen.getByRole("menuitem", { name: /^Undo/ }) as HTMLButtonElement).disabled).toBe(true);
    const redo = screen.getByRole("menuitem", { name: /^Redo/ });
    expect(redo.textContent).toContain("Ctrl+Shift+Z");
    act(() => {
      fireEvent.click(redo);
    });
    return new Promise<void>((done) =>
      requestAnimationFrame(() => {
        expect(sent).toEqual(["redo-plan"]);
        expect(screen.queryByRole("menu")).toBeNull();
        window.removeEventListener(MENU_EVENT, on);
        done();
      }),
    );
  });

  it("Layout lists the layouts, the current one checked, with Alt+1…", () => {
    render(<MenuBar canUndo canRedo />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Layout" }));
    const radios = screen.getAllByRole("menuitemradio");
    expect(radios.map((r) => r.textContent)).toEqual(["TodayAlt+1", "PlanAlt+2", "SetupAlt+3", "ReviewAlt+4"]);
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    // nothing changed: Save and Restore wait
    expect((screen.getByRole("menuitem", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("arrows and Enter, Esc closes", () => {
    render(<MenuBar canUndo canRedo />);
    const help = screen.getByRole("menuitem", { name: "Help" });
    fireEvent.click(help);
    fireEvent.keyDown(help, { key: "ArrowLeft" });
    expect(screen.getByRole("menu", { name: "Task" })).toBeTruthy();
    fireEvent.keyDown(help, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
