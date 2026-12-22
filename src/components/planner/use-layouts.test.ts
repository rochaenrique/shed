import { beforeEach, describe, expect, it } from "vitest";
import { panels } from "@/lib/dock";
import { currentLayout, layoutList, layoutOf, resetLayoutsForTest, saveLayout } from "./use-layouts";

const panel = (id: string, tabs: string[], active = tabs[0]) => ({ kind: "panel", id, tabs, active });
const layout = (main: string[], active: string) => ({ root: panel("main", main, active), focus: "main" });
const tabsIn = (id: string) => panels(layoutOf(id).root).flatMap((p) => p.tabs);
// this project runs on Node: a localStorage of its own
const data = new Map<string, string>();
Object.assign(globalThis, {
  window: { innerWidth: 1400 },
  localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), clear: () => data.clear() },
});

beforeEach(() => {
  data.clear();
  resetLayoutsForTest();
});

describe("layouts saved by an older version", () => {
  it("keeps your layouts, their names and what was saved, with the Calendar and the lists", () => {
    const setup = layout(["routine", "dates", "places"], "routine");
    const mine = layout(["dates", "today"], "today");
    localStorage.setItem("shed.layouts", JSON.stringify({ current: "setup", layouts: [{ id: "setup", name: "Setup", layout: setup, saved: setup }, { id: "own-1", name: "Mine", layout: mine, saved: mine }] }));
    expect(layoutList().map((l) => l.name)).toEqual(["Setup", "Mine"]);
    expect(tabsIn("setup")).toEqual(["routine", "calendar", "events", "markers", "routines", "text", "places"]);
    expect(tabsIn("own-1")).toEqual(["calendar", "markers", "text", "today"]);
    // the Routine page was in front: the Weekly routine is
    expect(currentLayout().root).toMatchObject({ active: "routine" });
  });

  it("the older store (edits and saved) upgrades too, and is written as the new one", () => {
    localStorage.setItem("shed.layouts", JSON.stringify({ current: "setup", edits: { setup: layout(["dates"], "dates") }, saved: [{ id: "own-2", name: "Two", layout: layout(["routine"], "routine") }] }));
    expect(tabsIn("setup")).toEqual(["calendar", "markers", "text"]);
    expect(tabsIn("own-2")).toEqual(["routine", "events", "routines", "text"]);
    saveLayout("setup");
    expect(JSON.parse(localStorage.getItem("shed.layouts")!).v).toBe(3);
  });

  it("a store already upgraded isn't changed again: a closed list stays closed", () => {
    const one = layout(["calendar"], "calendar");
    localStorage.setItem("shed.layouts", JSON.stringify({ v: 3, current: "setup", layouts: [{ id: "setup", name: "Setup", layout: one, saved: one }] }));
    expect(currentLayout().root).toMatchObject({ tabs: ["calendar"] });
  });

  it("a Calendar with the routine's week inside gets the Weekly routine beside it, in front if that week was", () => {
    const one = layout(["events", "calendar", "text"], "calendar");
    const store = JSON.stringify({ v: 2, current: "setup", layouts: [{ id: "setup", name: "Setup", layout: one, saved: one }] });
    localStorage.setItem("shed.layouts", store);
    expect(currentLayout().root).toMatchObject({ tabs: ["events", "routine", "calendar", "text"], active: "calendar" });
    resetLayoutsForTest();
    localStorage.setItem("shed.layouts", store);
    localStorage.setItem("shed.calendar-mode", "week");
    expect(currentLayout().root).toMatchObject({ active: "routine" });
  });
});
