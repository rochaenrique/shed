import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Dock } from "./dock";
import { changeLayout, chooseLayout, resetLayoutsForTest, useLayouts } from "./use-layouts";

function App() {
  const { layout } = useLayouts();
  return <Dock layout={layout} onChange={changeLayout} render={(v) => <p>view {v}</p>} />;
}
const strip = (panel: string) => document.querySelector(`[data-panel="${panel}"] [role=tablist]`) as HTMLElement;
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
    fireEvent.click(strip("tasks").querySelector('[aria-label="Open a view here"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(selectedIn("tasks")).toEqual(["Graph"]);
    expect([...strip("main").querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["Week"]);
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
