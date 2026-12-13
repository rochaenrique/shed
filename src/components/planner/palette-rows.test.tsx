import { describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { eventActionRows, type PaletteCtx } from "./palette-rows";

// Mon Dec 7; the big ride is on Saturdays
const TODAY = "2026-12-07";
function setup() {
  const inputs = emptyPlan(TODAY);
  inputs.horizon.end = "2026-12-31";
  inputs.events = [{ id: "ride", title: "Big ride", category: "sport", start: "08:00", end: "12:00", weekdays: [5] }];
  const draft: PlanInput = structuredClone(inputs);
  const ctx: PaletteCtx = {
    inputs,
    log: [],
    today: TODAY,
    update: (m) => void m(draft),
    record: vi.fn(),
    close: vi.fn(),
    say: vi.fn(),
    onFind: vi.fn(),
  };
  return { inputs, draft, ctx };
}

describe("an event's actions in the palette (Tab on it): another day", () => {
  it("offers it without an argument, and says what to type", () => {
    const { inputs, ctx } = setup();
    const rows = eventActionRows(inputs.events[0], "", ctx, () => {});
    const hint = rows.find((r) => r.key === "ev-day-hint")!;
    expect(hint.label).toBe("Move it to another day, Sat Dec 12 only");
    hint.onPick!();
    expect(ctx.say).toHaveBeenCalledWith(expect.stringMatching(/Type its new day, like sun/));
  });

  it("a typed weekday is the closest one to it; Enter moves it, keeping its time", () => {
    const { inputs, draft, ctx } = setup();
    const [row] = eventActionRows(inputs.events[0], "sun", ctx, () => {});
    expect(row.label).toBe("Move it to Sun Dec 13, Sat Dec 12 only");
    row.onPick!();
    expect(draft.eventChanges).toMatchObject([{ eventId: "ride", date: "2026-12-12", day: "2026-12-13" }]);
    expect(draft.eventChanges[0].start).toBeUndefined();
  });

  it("a day and a time; a day it can't go to says why", () => {
    const { inputs, draft, ctx } = setup();
    const [row] = eventActionRows(inputs.events[0], "fri 15-19", ctx, () => {});
    expect(row.label).toBe("Move it to Fri Dec 11 at 15:00–19:00, Sat Dec 12 only");
    row.onPick!();
    expect(draft.eventChanges).toMatchObject([{ date: "2026-12-12", day: "2026-12-11", start: "15:00", end: "19:00" }]);
    const [no] = eventActionRows(inputs.events[0], "Dec 19", ctx, () => {});
    expect(no.meta).toMatch(/already happens on Sat/);
  });

  it("once moved, its next one is on the new day, and back to normal is offered there", () => {
    const { inputs, ctx } = setup();
    inputs.eventChanges = [{ id: "m", eventId: "ride", date: "2026-12-12", day: "2026-12-13" }];
    const rows = eventActionRows(inputs.events[0], "", ctx, () => {});
    expect(rows.find((r) => r.key === "ev-restore")?.label).toBe("Back to normal, Sun Dec 13");
  });
});

describe("task commands: on the selection, or on a task named after them", () => {
  const withTasks = () => {
    const s = setup();
    s.inputs.work = [
      { id: "thesis", name: "Thesis", color: "#88f" },
      { id: "ch1", name: "Chapter one", parent: "thesis", color: "#88f" },
    ] as PlanInput["work"];
    return s;
  };

  it("\"project of chapter\" lists the task; picking runs the command on it, not the selection", async () => {
    const { MENU_EVENT } = await import("@/lib/desktop-events");
    const { takeCommandTarget } = await import("./commands");
    const { paletteRows } = await import("./palette-rows");
    const { ctx } = withTasks();
    const got: [string, string | null][] = [];
    const on = (e: Event) => got.push([(e as CustomEvent<string>).detail, takeCommandTarget()]);
    window.addEventListener(MENU_EVENT, on);
    const row = paletteRows("commands", "project of chap", ctx).find((r) => r.key === "on-task-project-ch1")!;
    expect(row.label).toBe("Open the task's project: Chapter one");
    row.onPick();
    window.removeEventListener(MENU_EVENT, on);
    expect(got).toEqual([["task-project", "ch1"]]);
  });

  it("a command row says what it acts on; with nothing selected, picking it starts its line", async () => {
    const { setCommandTarget } = await import("./commands");
    const { paletteRows } = await import("./palette-rows");
    const { ctx } = withTasks();
    const setQuery = vi.fn();
    setCommandTarget(() => ({ id: "ch1", name: "Chapter one" }));
    const row = paletteRows("commands", "open the task's project", { ...ctx, setQuery }).find((r) => r.key === "c-task-project")!;
    expect(row.meta).toMatch(/^on Chapter one/);
    setCommandTarget(() => null);
    const none = paletteRows("commands", "open the task's project", { ...ctx, setQuery }).find((r) => r.key === "c-task-project")!;
    none.onPick();
    expect(setQuery).toHaveBeenCalledWith(">project of ");
  });
});
