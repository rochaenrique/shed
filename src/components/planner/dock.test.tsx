import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { closeTab, openView, panelOf, panels } from "@/lib/dock";
import { Dock, openNewTabMenu } from "./dock";
import { LayoutTabs, startLayoutRename } from "./layout-tabs";
import { changeLayout, chooseLayout, resetLayoutsForTest, useLayouts } from "./use-layouts";

function App() {
  const { layout } = useLayouts();
  return (
    <>
      <LayoutTabs />
      <Dock layout={layout} onChange={changeLayout} render={(v) => <p>view {v}</p>} />
    </>
  );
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

  it("the layout store: edits kept per layout; Save keeps them, Restore goes back to what was saved", async () => {
    const { layoutOf, resetLayout, saveLayout, currentLayoutId } = await import("./use-layouts");
    render(<App />);
    act(() => changeLayout((l) => openView(l, "dates")));
    act(() => chooseLayout("today"));
    expect(panelOf(layoutOf("plan"), "dates")).toBeTruthy();
    act(() => resetLayout("plan"));
    expect(panelOf(layoutOf("plan"), "dates")).toBeFalsy();
    act(() => chooseLayout("plan"));
    act(() => changeLayout((l) => openView(l, "dates")));
    act(() => saveLayout());
    act(() => changeLayout((l) => closeTab(l, "dates")));
    act(() => resetLayout());
    expect(currentLayoutId()).toBe("plan");
    expect(panelOf(layoutOf("plan"), "dates")).toBeTruthy();
  });

  it("layouts are yours: add, rename, move, remove; the last one stays; the starting ones come back", async () => {
    const L = await import("./use-layouts");
    render(<App />);
    const names = () => [...document.querySelectorAll("[role=tablist][aria-label=Layouts] [data-layout]")].map((t) => (t as HTMLInputElement).value || t.textContent);
    // New layout: an empty one after this one, its name ready to type
    // (the command renames a frame later, once the new tab is drawn)
    act(() => void L.addLayout());
    act(() => startLayoutRename());
    const box = screen.getByRole("textbox", { name: "Layout name" });
    fireEvent.change(box, { target: { value: "Exams" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(names()).toEqual(["Today", "Plan", "Exams", "Setup", "Review"]);
    expect(panels(L.currentLayout().root).flatMap((p) => p.tabs)).toEqual([]);
    // double-click renames; Esc keeps the old name
    fireEvent.doubleClick(screen.getByRole("tab", { name: "Today" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Layout name" }), { target: { value: "Day" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Layout name" }), { key: "Escape" });
    expect(names()[0]).toBe("Today");
    act(() => L.renameLayout("today", "Day"));
    act(() => L.moveLayout("review", 0));
    expect(names()).toEqual(["Review", "Day", "Plan", "Exams", "Setup"]);
    expect(L.layoutAt(0)).toBe("review");
    act(() => {
      for (const id of ["review", "today", "plan", "setup"]) L.removeLayout(id);
    });
    act(() => L.removeLayout());
    expect(names()).toEqual(["Exams"]);
    act(() => L.restoreDefaultLayouts());
    expect(names()).toEqual(["Exams", "Today", "Plan", "Setup", "Review"]);
  });

  it("the store before layouts were yours: the defaults with their edits, then saved ones", async () => {
    const plan = { root: { kind: "panel", id: "a", tabs: ["graph"], active: "graph" }, focus: "a" };
    localStorage.setItem("shed.layouts", JSON.stringify({ current: "own-x", edits: { plan }, saved: [{ id: "own-x", name: "Mine", layout: plan }] }));
    resetLayoutsForTest();
    const L = await import("./use-layouts");
    expect(L.layoutList().map((l) => l.name)).toEqual(["Today", "Plan", "Setup", "Review", "Mine"]);
    expect(L.currentLayoutId()).toBe("own-x");
    expect(panels(L.layoutOf("plan").root).flatMap((p) => p.tabs)).toEqual(["graph"]);
  });
});
