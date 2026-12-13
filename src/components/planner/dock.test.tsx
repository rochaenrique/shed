import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Dock, openNewTabMenu } from "./dock";
import { changeLayout, chooseLayout, resetLayoutsForTest, useLayouts } from "./use-layouts";

function App() {
  const { layout } = useLayouts();
  return <Dock layout={layout} onChange={changeLayout} render={(v) => <p>view {v}</p>} />;
}
const strip = (panel: string) => document.querySelector(`[data-panel="${panel}"] [role=tablist]`) as HTMLElement;
const plus = (panel: string) => document.querySelector(`[data-panel="${panel}"] [aria-label="Open a view here"]`) as HTMLElement;
const selectedIn = (panel: string) => [...strip(panel).querySelectorAll("[role=tab]")].filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent);

describe("the dock", () => {
  beforeEach(() => {
    localStorage.clear();
    resetLayoutsForTest();
    chooseLayout("plan");
  });

  it("clicking a tab shows its view, and the others stay mounted, hidden", () => {
    render(<App />);
    expect(selectedIn("main")).toEqual(["Week"]);
    fireEvent.click(screen.getByRole("tab", { name: "Graph" }));
    expect(selectedIn("main")).toEqual(["Graph"]);
    expect((screen.getByText("view graph").closest("[role=tabpanel]") as HTMLElement).hidden).toBe(false);
    expect((screen.getByText("view week").closest("[role=tabpanel]") as HTMLElement).hidden).toBe(true);
  });

  it("the strip by keys: arrows go along the tabs", () => {
    render(<App />);
    const week = screen.getByRole("tab", { name: "Week" });
    act(() => week.focus());
    fireEvent.keyDown(strip("main"), { key: "ArrowRight" });
    expect(selectedIn("main")).toEqual(["Timeline"]);
    fireEvent.keyDown(strip("main"), { key: "End" });
    expect(selectedIn("main")).toEqual(["Graph"]);
  });

  it("closing a tab, and + opens a view in the panel (moved from where it was)", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Close Timeline" }));
    expect([...strip("main").querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["Week", "Graph"]);
    fireEvent.click(plus("tasks"));
    fireEvent.click(screen.getByRole("option", { name: /Graph/ }));
    expect(selectedIn("tasks")).toEqual(["Graph"]);
    expect([...strip("main").querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["Week"]);
  });

  it("+ is a combobox: typing narrows the views, Enter opens the first", () => {
    render(<App />);
    fireEvent.click(plus("side"));
    const box = screen.getByRole("combobox", { name: "Open a view" });
    fireEvent.change(box, { target: { value: "rou" } });
    expect(screen.getAllByRole("option").map((o) => o.firstChild?.textContent)).toEqual(["Routine"]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(selectedIn("side")).toEqual(["Routine"]);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("New tab (Alt+T) opens the focused panel's + menu", async () => {
    render(<App />);
    await act(async () => {
      openNewTabMenu();
      await new Promise((r) => requestAnimationFrame(r));
    });
    const box = screen.getByRole("combobox", { name: "Open a view" });
    fireEvent.change(box, { target: { value: "dates" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(selectedIn("main")).toEqual(["Dates"]);
  });

  it("tabs share one width; after a close it stays until the pointer leaves the strip", () => {
    render(<App />);
    const list = strip("main");
    expect(list.style.gridAutoColumns).toMatch(/1fr/);
    fireEvent.click(screen.getByRole("button", { name: "Close Timeline" }));
    // jsdom has no layout: the frozen width is 0px there, but it is set
    expect(list.style.gridAutoColumns).toMatch(/px$/);
    fireEvent.pointerLeave(list);
    expect(list.style.gridAutoColumns).toMatch(/1fr/);
  });

  it("the layout store: edits kept per layout, reset", async () => {
    render(<App />);
    act(() => changeLayout((l) => ({ ...l, focus: "side" })));
    chooseLayout("today");
    const { layoutOf, resetLayout } = await import("./use-layouts");
    expect(layoutOf("plan").focus).toBe("side");
    act(() => resetLayout("plan"));
    expect(layoutOf("plan").focus).toBe("main");
  });
});
