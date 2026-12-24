import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { closeTab, openView, panelOf, panels } from "@/logic/dock";
import { Dock, LiveDock, openNewTabMenu } from "./dock";
import { LayoutTabs, startLayoutRename } from "./layout-tabs";
import { changeLayout, chooseLayout, resetLayoutsForTest } from "@/logic/layouts";
import { useLayouts } from "./use-layouts";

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

  it("clicking or focusing in a view makes its panel the focused one (the views are rendered outside their panels)", () => {
    render(<App />);
    const at = () => document.querySelector("[data-panel][data-focused]")?.getAttribute("data-panel");
    expect(at()).toBe("main");
    fireEvent.pointerDown(screen.getByText("view tasks"));
    expect(at()).toBe("tasks");
    act(() => screen.getByRole("tab", { name: "Week" }).focus());
    expect(at()).toBe("main");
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
    fireEvent.change(box, { target: { value: "weekly" } });
    expect(screen.getAllByRole("option").map((o) => o.firstChild?.textContent)).toEqual(["Weekly routine"]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(selectedIn("side")).toEqual(["Weekly routine"]);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("New tab (Alt+T) opens the focused panel's + menu", async () => {
    render(<App />);
    await act(async () => {
      openNewTabMenu();
      await new Promise((r) => requestAnimationFrame(r));
    });
    const box = screen.getByRole("combobox", { name: "Open a view" });
    fireEvent.change(box, { target: { value: "calendar" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(selectedIn("main")).toEqual(["Calendar"]);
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
    const { layoutOf, resetLayout, saveLayout, currentLayoutId } = await import("@/logic/layouts");
    render(<App />);
    act(() => changeLayout((l) => openView(l, "calendar")));
    act(() => chooseLayout("today"));
    expect(panelOf(layoutOf("plan"), "calendar")).toBeTruthy();
    act(() => resetLayout("plan"));
    expect(panelOf(layoutOf("plan"), "calendar")).toBeFalsy();
    act(() => chooseLayout("plan"));
    act(() => changeLayout((l) => openView(l, "calendar")));
    act(() => saveLayout());
    act(() => changeLayout((l) => closeTab(l, "calendar")));
    act(() => resetLayout());
    expect(currentLayoutId()).toBe("plan");
    expect(panelOf(layoutOf("plan"), "calendar")).toBeTruthy();
  });

  it("layouts are yours: add, rename, move, remove; the last one stays; the starting ones come back", async () => {
    const L = await import("@/logic/layouts");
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
    const L = await import("@/logic/layouts");
    expect(L.layoutList().map((l) => l.name)).toEqual(["Today", "Plan", "Setup", "Review", "Mine"]);
    expect(L.currentLayoutId()).toBe("own-x");
    expect(panels(L.layoutOf("plan").root).flatMap((p) => p.tabs)).toEqual(["graph"]);
  });

  describe("a layout switch keeps the views (it must be instant)", () => {
    const mounts: string[] = [];
    // a view with state of its own, and a note of when it is built (its effects stop and start as it sleeps and wakes: not a build)
    function Note({ v }: { v: string }) {
      useState(() => mounts.push(v));
      return <input aria-label={`note ${v}`} defaultValue="" />;
    }
    const view = (v: string) => <Note v={v} />;
    const live = () => render(<><LayoutTabs /><LiveDock render={view} /></>);
    beforeEach(() => void (mounts.length = 0));

    it("a view comes back as it was left, not built again; only the shown layout's views are in the page", () => {
      live();
      const week = screen.getByLabelText("note week");
      fireEvent.change(week, { target: { value: "kept" } });
      act(() => chooseLayout("review"));
      // the dock follows the tabs a frame later; the views of the layout left are out of the page, and its tabs are gone
      expect(screen.queryByLabelText("note week")).toBeNull();
      expect(screen.getByLabelText("note review")).toBeTruthy();
      expect(document.querySelector("[data-dock]")?.getAttribute("data-layout")).toBe("review");
      act(() => chooseLayout("plan"));
      expect(screen.getByLabelText("note week")).toBe(week);
      expect((screen.getByLabelText("note week") as HTMLInputElement).value).toBe("kept");
      // never built a second time
      expect(mounts.filter((m) => m === "week")).toHaveLength(1);
    });

    it("a view closed in its layout is gone (opened again, it is new); one left with its layout is not", () => {
      live();
      fireEvent.click(screen.getByRole("tab", { name: "Timeline" }));
      fireEvent.change(screen.getByLabelText("note timeline"), { target: { value: "kept" } });
      fireEvent.change(screen.getByLabelText("note week"), { target: { value: "lost" } });
      act(() => changeLayout((l) => closeTab(l, "week")));
      expect(screen.queryByLabelText("note week")).toBeNull();
      act(() => chooseLayout("review"));
      act(() => chooseLayout("plan"));
      expect((screen.getByLabelText("note timeline") as HTMLInputElement).value).toBe("kept");
      act(() => changeLayout((l) => openView(l, "week")));
      expect((screen.getByLabelText("note week") as HTMLInputElement).value).toBe("");
      expect(mounts.filter((m) => m === "week")).toHaveLength(2);
      expect(mounts.filter((m) => m === "timeline")).toHaveLength(1);
    });
  });
});
