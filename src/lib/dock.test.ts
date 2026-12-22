import { describe, expect, it } from "vitest";
import { closeOtherPanels, closePanel, closeTab, cycleTab, DEFAULT_LAYOUTS, dockEdge, focused, isView, moveTab, moveTabBy, normalize, openView, panelOf, panels, parseLayout, pinOf, resize, shown, split, upgradeLayout, type Layout } from "./dock";

const plan = DEFAULT_LAYOUTS.plan as Layout;
const tabsOf = (l: Layout) => panels(l.root).map((p) => `${p.id}:${p.tabs.join(",")}${p.active ? `>${p.active}` : ""}`);

describe("the window as panels", () => {
  it("the Plan layout: Tasks, the results, Selection", () => {
    expect(tabsOf(plan)).toEqual(["tasks:tasks>tasks", "main:week,timeline,graph>week", "side:selection>selection"]);
    expect(shown(plan)).toEqual(["tasks", "week", "selection"]);
  });

  it("opening a view that's open shows it there; one that isn't joins the focused panel", () => {
    const a = openView(plan, "graph");
    expect(focused(a).active).toBe("graph");
    const b = openView(a, "calendar");
    expect(panelOf(b, "calendar")!.id).toBe("main");
    expect(focused(b).active).toBe("calendar");
    // one copy only
    expect(panels(openView(b, "calendar").root).flatMap((p) => p.tabs).filter((t) => t === "calendar")).toHaveLength(1);
  });

  it("Alt+] cycles the focused panel's tabs, round", () => {
    let l = plan;
    l = cycleTab(l, 1);
    expect(focused(l).active).toBe("timeline");
    l = cycleTab(cycleTab(l, 1), 1);
    expect(focused(l).active).toBe("week");
    expect(focused(cycleTab(l, -1)).active).toBe("graph");
  });

  it("closing a panel's last tab removes the panel; its share goes to the others", () => {
    const l = closeTab(plan, "tasks");
    expect(tabsOf(l)).toEqual(["main:week,timeline,graph>week", "side:selection>selection"]);
    const r = l.root as { sizes: number[] };
    expect(Math.round(r.sizes.reduce((a, b) => a + b))).toBe(100);
    // the last panel stays, empty
    const none = closeTab(closeTab(closeTab(closeTab(closeTab(l, "week"), "timeline"), "graph"), "selection"), "selection");
    expect(panels(none.root)).toHaveLength(1);
    expect(panels(none.root)[0].tabs).toEqual([]);
  });

  it("moving a tab: to another panel, or along the order with Alt+Shift+]", () => {
    const l = moveTab(plan, "graph", "tasks", 0);
    expect(tabsOf(l)).toEqual(["tasks:graph,tasks>graph", "main:week,timeline>week", "side:selection>selection"]);
    expect(l.focus).toBe("tasks");
    // Week (main's active) to the next panel: Selection's
    const m = moveTabBy(plan, 1);
    expect(tabsOf(m)).toEqual(["tasks:tasks>tasks", "main:timeline,graph>timeline", "side:selection,week>week"]);
  });

  it("closing a panel takes its tabs, focuses the one before, and keeps the last one", () => {
    const l = split(plan, "main", "right");
    const c = closePanel(l, "p4");
    expect(tabsOf(c)).toEqual(tabsOf(plan));
    expect(c.focus).toBe("main");
    const one = closeOtherPanels(plan);
    expect(closePanel(one, one.focus)).toBe(one);
  });

  it("splitting right makes an empty panel (for a new tab), and shares the space", () => {
    const l = split(plan, "main", "right");
    expect(tabsOf(l)).toEqual(["tasks:tasks>tasks", "main:week,timeline,graph>week", "p4:", "side:selection>selection"]);
    expect(l.focus).toBe("p4");
    const sizes = (l.root as { sizes: number[] }).sizes.map(Math.round);
    expect(sizes).toEqual([24, 25, 25, 26]);
    // down: a column inside the row
    const d = split(plan, "side", "down", "timeline");
    const r = d.root as { kids: { kind: string; dir?: string }[] };
    expect(r.kids[2]).toMatchObject({ kind: "split", dir: "col" });
    expect(tabsOf(d)).toEqual(["tasks:tasks>tasks", "main:week,graph>week", "side:selection>selection", "p4:timeline>timeline"]);
  });

  it("docking at the window's edge: a new panel beside everything, the tab moved there", () => {
    const l = dockEdge(plan, "left", "graph");
    expect(l.root.kind === "split" && l.root.dir).toBe("row");
    // the same direction as the root's own split: it joins it, a quarter wide
    expect(tabsOf(l)).toEqual(["p4:graph>graph", "tasks:tasks>tasks", "main:week,timeline>week", "side:selection>selection"]);
    expect(l.root.kind === "split" && Math.round(l.root.sizes[0])).toBe(25);
    expect(l.focus).toBe("p4");
    const d = dockEdge(plan, "down", "tasks");
    // the only tab of its panel: that panel goes, the new one spans the bottom
    expect(d.root.kind === "split" && d.root.dir).toBe("col");
    expect(tabsOf(d)).toEqual(["main:week,timeline,graph>week", "side:selection>selection", "p4:tasks>tasks"]);
  });

  it("reordering a tab in its own panel", () => {
    expect(tabsOf(moveTab(plan, "week", "main", 2))).toContain("main:timeline,graph,week>week");
    expect(tabsOf(moveTab(plan, "graph", "main", 0))).toContain("main:graph,week,timeline>graph");
  });

  it("resizing keeps a minimum and sums to 100", () => {
    expect(resize(plan, [], [30, 40, 30]).root).toMatchObject({ sizes: [30, 40, 30] });
    expect(resize(plan, [], [2, 70, 28])).toEqual(plan);
  });

  it("a stored layout read back: repeats and unknown views dropped, broken ones rejected", () => {
    const back = parseLayout(JSON.parse(JSON.stringify({ ...plan, root: { ...plan.root, kids: [...(plan.root as { kids: unknown[] }).kids, { kind: "panel", id: "x", tabs: ["week", "nope"], active: "nope" }], sizes: [20, 40, 20, 20] } })));
    expect(back && tabsOf(back)).toEqual(["tasks:tasks>tasks", "main:week,timeline,graph>week", "side:selection>selection"]);
    expect(parseLayout({ root: { kind: "split", dir: "row", sizes: [1], kids: [] } })).toBeNull();
    expect(parseLayout("junk")).toBeNull();
  });

  it("normalize: a split of one is its kid", () => {
    const l = normalize({ root: { kind: "split", dir: "row", sizes: [100], kids: [{ kind: "panel", id: "a", tabs: ["today"], active: "today" }] }, focus: "zz" });
    expect(l).toEqual({ root: { kind: "panel", id: "a", tabs: ["today"], active: "today" }, focus: "a" });
  });

  it("Selection pinned to a task: a tab of its own under Selection, kept when stored, closed like any other", () => {
    const pin = pinOf("w1");
    expect(isView(pin)).toBe(true);
    expect(isView("pin:")).toBe(false);
    const l = split(DEFAULT_LAYOUTS.plan, panelOf(DEFAULT_LAYOUTS.plan, "selection")!.id, "down", pin);
    expect(panelOf(l, pin)!.tabs).toEqual([pin]);
    expect(panelOf(l, "selection")!.tabs).toEqual(["selection"]);
    const back = parseLayout(JSON.parse(JSON.stringify(l)))!;
    expect(panelOf(back, pin)).toBeTruthy();
    expect(panelOf(closeTab(back, pin), pin)).toBeUndefined();
  });
});

describe("close every panel except this one", () => {
  it("the focused panel fills the window, with its tabs", async () => {
    const { closeOtherPanels, DEFAULT_LAYOUTS, panels, focused } = await import("@/lib/dock");
    const l = DEFAULT_LAYOUTS.today;
    const keep = focused(l);
    const out = closeOtherPanels(l);
    expect(panels(out.root)).toEqual([keep]);
    expect(out.focus).toBe(keep.id);
  });
});

describe("layouts stored before the pages were split", () => {
  const tabs = (x: unknown) => tabsOf(parseLayout(upgradeLayout(x))!);
  const setup = (main: string[], active: string) => ({
    root: { kind: "split", dir: "row", sizes: [70, 30], kids: [{ kind: "panel", id: "main", tabs: main, active }, { kind: "panel", id: "side", tabs: ["selection"], active: "selection" }] },
    focus: "main",
  });

  it("the old Setup layout: Routine and Dates are the Weekly routine and the Calendar, with their lists next to it", () => {
    expect(tabs(setup(["routine", "dates", "places", "plan-settings"], "dates"))).toEqual(["main:routine,calendar,events,markers,routines,text,places,plan-settings>calendar", "side:selection>selection"]);
  });

  it("a layout with only one of them gets only what was on it", () => {
    expect(tabs(setup(["places", "dates"], "places"))[0]).toBe("main:places,calendar,markers,text>places");
    expect(tabs(setup(["routine"], "routine"))[0]).toBe("main:routine,events,routines,text>routine");
  });

  it("two panels, one each: the Weekly routine and the Calendar, the lists beside what they came from, nothing twice", () => {
    const x = {
      root: { kind: "split", dir: "row", sizes: [50, 50], kids: [{ kind: "panel", id: "a", tabs: ["routine"], active: "routine" }, { kind: "panel", id: "b", tabs: ["dates", "week"], active: "dates" }] },
      focus: "a",
    };
    expect(tabs(x)).toEqual(["a:routine,events,routines,text>routine", "b:calendar,markers,week>calendar"]);
  });

  it("a layout without them is left as it was, and junk stays junk", () => {
    expect(tabs(plan)).toEqual(tabsOf(plan));
    expect(parseLayout(upgradeLayout(null))).toBeNull();
    expect(parseLayout(upgradeLayout({ root: 3 }))).toBeNull();
  });

  it("a retired view named in a current store reads as the Calendar", () => {
    expect(tabsOf(parseLayout(setup(["dates", "events"], "dates"))!)[0]).toBe("main:calendar,events>calendar");
  });
});
