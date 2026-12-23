import type { Schedule } from "@/core/schedule";
import type { BlockTime } from "./use-block-time";
import { describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { actionRows, currentTaskRows, eventActionRows, paletteRows, type PaletteCtx } from "./palette-rows";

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

describe("a task's fields from its actions (Tab): the value typed is the row", () => {
  const rows = (text: string, id = "a") => {
    const s = setup();
    s.draft.work = s.inputs.work = [
      { id: "p", name: "Thesis", color: "#88f", demand: { kind: "fixed", hours: 0 } },
      { id: "a", name: "Essay", parent: "p", color: "#88f", deadline: "2026-12-20", demand: { kind: "fixed", hours: 4 } },
    ];
    const back = vi.fn();
    return { ...s, back, list: actionRows(s.inputs.work.find((w) => w.id === id)!, null, text, s.ctx, back) };
  };
  it.each([
    ["2h", "Length: 2h", { demand: { kind: "fixed", hours: 2 } }],
    ["due fri", "Deadline: Fri Dec 11", { deadline: "2026-12-11" }],
    ["priority 3", "Priority: ×3", { priority: 3 }],
    ["morning", "Time of day: morning", { when: "morning" }],
    ["max 2h", "Max per day: 2h", { maxPerDay: 2 }],
    ["due dec 14", "Deadline: Mon Dec 14", { deadline: "2026-12-14" }],
  ])("%s", (text, label, change) => {
    const t = rows(text);
    expect(t.list[0].label).toBe(label);
    t.list[0].onPick!();
    expect(t.draft.work[1]).toMatchObject(change);
    expect(t.back).toHaveBeenCalled();
    expect(t.ctx.say).toHaveBeenCalled();
  });
  it("none takes a field away", () => {
    const t = rows("due none");
    expect(t.list[0].label).toBe("Deadline: none");
    t.list[0].onPick!();
    expect(t.draft.work[1]).not.toHaveProperty("deadline");
  });
  it("a value that can't be read says why and changes nothing; a bare day still offers deadline and start", () => {
    const t = rows("priority 9");
    t.list.at(-1)!.onPick!();
    expect(t.ctx.say).toHaveBeenCalledWith(expect.stringMatching(/0.2 to 3/));
    expect(t.draft.work[1].priority).toBeUndefined();
    expect(rows("fri").list.map((r) => r.label)).toEqual(["Deadline: Fri Dec 11", "Start: Fri Dec 11"]);
  });
  it("a project takes a priority, but not a length (its parts have it)", () => {
    expect(rows("priority 2", "p").list[0].label).toBe("Priority: ×2");
    const [no] = rows("2h", "p").list;
    expect(no.meta).toMatch(/gets its time from its parts/);
  });
});

describe("$: the current task, without naming it", () => {
  const start = (text: string, ids = ["a"]) => {
    const s = setup();
    s.draft.work = s.inputs.work = [
      { id: "p", name: "Thesis", color: "#88f", demand: { kind: "fixed", hours: 0 } },
      { id: "a", name: "Essay", parent: "p", color: "#88f", deadline: "2026-12-20", demand: { kind: "fixed", hours: 4 } },
      { id: "b", name: "Reading", parent: "p", color: "#88f", priority: 2, demand: { kind: "fixed", hours: 1 } },
      { id: "r", name: "Review", color: "#88f", repeat: { every: 7 }, demand: { kind: "fixed", hours: 1 } },
    ];
    const setQuery = vi.fn();
    const w = (id: string) => s.inputs.work.find((x) => x.id === id) ?? { ...s.inputs.work[3], id };
    const list = currentTaskRows(ids.map((id) => ({ w: w(id), row: null })), text, { ...s.ctx, setQuery });
    return { ...s, setQuery, list, labels: list.map((r) => String(r.label)) };
  };
  it("lists the fields first, with what they are now; picking one starts its line", () => {
    const t = start("");
    expect(t.labels.slice(0, 4)).toEqual(["Deadline…", "Start…", "Length…", "Priority…"]);
    expect(t.list[0].meta).toBe("now Dec 20 · type due fri");
    expect(t.labels).toContain("Rename the task");
    t.list[3].onPick!();
    expect(t.setQuery).toHaveBeenCalledWith("$priority ");
  });
  it.each([["p2", { priority: 2 }], ["priority 2", { priority: 2 }], ["2h", { demand: { kind: "fixed", hours: 2 } }], ["due fri", { deadline: "2026-12-11" }]])("$%s sets it at once and closes", (text, change) => {
    const t = start(text);
    t.list[0].onPick!();
    expect(t.draft.work[1]).toMatchObject(change);
    expect(t.ctx.close).toHaveBeenCalled();
  });
  it("on several selected tasks: all of them", () => {
    const t = start("p3", ["a", "b"]);
    expect(t.list[0].meta).toBe("now different on each");
    t.list[0].onPick!();
    expect(t.draft.work.map((w) => w.priority)).toEqual([undefined, 3, 3, undefined]);
    expect(start("", ["a", "b"]).labels).toContain("Delete the task");
  });
  it("on an occurrence of a repeating task: every one of them", () => {
    const t = start("p2", ["r@2026-12-14"]);
    expect(t.list[0].group).toBe("Every “Review”");
    t.list[0].onPick!();
    expect(t.draft.work[3].priority).toBe(2);
    // its dates are where the repeating starts and stops: not from here
    expect(start("", ["r@2026-12-14"]).labels).not.toContain("Deadline…");
  });
  it("on a task an event makes: a typed field says it is set on the event, instead of an empty list", () => {
    const { ctx } = setup();
    const list = currentTaskRows([{ w: { id: "gone@2026-12-14#0", name: "Prep", color: "#88f", demand: { kind: "fixed", hours: 1 } }, row: null }], "p2", ctx);
    expect(list[0].label).toBe("“Prep” can't be changed on its own");
    expect(list[0].meta).toMatch(/set on the event/);
  });
  it("with none selected it says so", () => {
    expect(start("p2", []).labels).toEqual(["No task is selected"]);
  });
});

describe("the colour line and the Colour rules command", () => {
  const keys = (text: string, ctx: PaletteCtx) => paletteRows("commands", text, ctx).map((r) => r.key);
  it("a command's name finds the command; a kind is still coloured", () => {
    const { inputs, ctx } = setup();
    for (const t of ["Colour rules", "color rules", "colour ru"]) {
      expect(keys(t, ctx).some((k) => k.startsWith("col-"))).toBe(false);
      expect(keys(t, ctx)).toContain("c-jump-colours");
    }
    expect(keys("colour sport", ctx).some((k) => k.startsWith("col-"))).toBe(true);
    expect(keys("colour exam red", ctx).some((k) => k.startsWith("col-"))).toBe(true);
    // a kind really called that
    inputs.events[0].kind = "rules";
    expect(keys("colour rules", ctx).some((k) => k.startsWith("col-"))).toBe(true);
  });
});

describe("commands among tasks (no >)", () => {
  const titles = (q: string, scope: "all" | "commands" = "all") => paletteRows(scope, q, setup().ctx).map((r) => String(r.label));
  it("one that takes something away is never a near miss: Enter on a search for \"water\" can't delete later ones", () => {
    const cut = "Remove the selected occurrence and every later one";
    expect(titles("water")).not.toContain(cut);
    expect(titles("every later")).toContain(cut);
    expect(titles("remove later", "commands")).toContain(cut);
    expect(titles("delete the task")).toContain("Delete the task");
  });
});

describe("$ on the task's block", () => {
  const p = emptyPlan("2026-12-07");
  p.work = [{ id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 5 } }];
  const sched = { buckets: [{ id: "a", name: "Alpha" }], days: [{ date: "2026-12-08", sessions: [{ bucketIndex: 0, start: 14, duration: 1 }] }] } as unknown as Schedule;
  const change = vi.fn(async () => true);
  const rows = (text: string) => currentTaskRows([{ w: p.work[0], row: null }], text, { inputs: p, sched, blockTime: { change } as unknown as BlockTime, log: [], today: "2026-12-07", update: () => {}, record: () => {}, close: () => {}, say: () => {}, onFind: () => {} });
  it("a change or an end is the block's, alone, and says so", () => {
    for (const [text, end, said] of [["+30m", 930, "until 15:30 (1h30, 30m longer)"], ["-15m", 885, "until 14:45 (45m, 15m shorter)"], ["until 16:00", 960, "until 16:00 (2h, 1h longer)"]] as const) {
      const r = rows(text);
      expect(r).toHaveLength(1);
      expect(r[0].label).toBe(`This block: ${said}`);
      expect(r[0].meta).toContain("only this block, not the task");
      r[0].onPick();
      expect(change).toHaveBeenLastCalledWith("a", { date: "2026-12-08", start: 840, end: 900 }, { date: "2026-12-08", start: 840, end });
    }
  });
  it("a plain length is still the task's, with the block's offered under it", () => {
    const r = rows("1h30");
    expect(r[0].label).toMatch(/^Length/);
    expect(r[0].meta).toContain("the whole task, not one block");
    expect(r[1].key).toBe("cur-block");
    expect(rows("length 1h30").some((x) => x.key === "cur-block")).toBe(false);
  });
  it("\"block 1h30\" is the block's length, alone; other words after \"block\" still search the commands", () => {
    const r = rows("block 1h30");
    expect(r.map((x) => x.label)).toEqual(["This block: until 15:30 (1h30, 30m longer)"]);
    r[0].onPick();
    expect(change).toHaveBeenLastCalledWith("a", { date: "2026-12-08", start: 840, end: 900 }, { date: "2026-12-08", start: 840, end: 930 });
    expect(rows("block +30m")[0].label).toBe("This block: until 15:30 (1h30, 30m longer)");
    expect(rows("block done").some((x) => x.key === "cur-block")).toBe(false);
  });
});
