import type { Schedule } from "@/core/schedule";
import type { BlockTime } from "@/logic/block-time";
import { describe, expect, it, vi } from "vitest";
import { MENU_EVENT } from "@/lib/desktop-events";
import { findSettings } from "@/logic/settings";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { actionRows, currentTaskRows, eventActionRows, paletteRows, type PaletteCtx } from "@/logic/palette-rows";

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
    const { takeCommandTarget } = await import("@/logic/commands");
    const { paletteRows } = await import("@/logic/palette-rows");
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
    const { setCommandTarget } = await import("@/logic/commands");
    const { paletteRows } = await import("@/logic/palette-rows");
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

describe("names to pick while a deadline or start is typed", () => {
  const open = (text: string, ids = ["a"], dollar = true) => {
    const s = setup();
    s.inputs.horizon.end = "2027-01-31";
    s.inputs.events.push(
      { id: "calc", title: "Calculus exam", category: "exam", start: "18:00", end: "20:00", date: "2027-01-14" },
      { id: "phys", title: "Physics final", category: "exam", start: "09:00", end: "11:00", date: "2026-12-18" },
      { id: "lab", title: "Lab", category: "class", start: "14:00", end: "16:00", weekdays: [1] },
    );
    s.inputs.work = [
      { id: "a", name: "Essay", color: "#88f", demand: { kind: "fixed", hours: 4 } },
      { id: "b", name: "Reading", color: "#88f", demand: { kind: "fixed", hours: 1 } },
    ];
    Object.assign(s.draft, structuredClone(s.inputs));
    const setQuery = vi.fn();
    const back = vi.fn();
    const ctx = { ...s.ctx, setQuery };
    const w = (id: string) => s.inputs.work.find((x) => x.id === id)!;
    const list = dollar ? currentTaskRows(ids.map((id) => ({ w: w(id), row: null })), text, ctx) : actionRows(w(ids[0]), null, text, ctx, back);
    return { ...s, ctx, setQuery, back, list, labels: list.map((r) => String(r.label)) };
  };
  it("$due the day before cal: its date and the deadline it gives; Enter follows it", () => {
    const t = open("due the day before cal");
    expect(t.labels[0]).toBe("Calculus exam · Jan 14 18:00 → due Jan 13");
    expect(t.list[0].meta).toBe("exam");
    t.list[0].onPick();
    expect(t.draft.work[0]).toMatchObject({ deadline: "2027-01-13", deadlineRef: { kind: "event", id: "calc", days: -1 } });
    expect(t.draft.work[0].deadlineTime).toBeUndefined();
    expect(t.ctx.close).toHaveBeenCalled();
  });
  it("Tab only fills in the name, keeping what was typed before it", () => {
    const t = open("due the day before final");
    t.list[0].complete!();
    expect(t.setQuery).toHaveBeenCalledWith("$due the day before Physics final");
    expect(t.draft.work[0].deadline).toBeUndefined();
    // the same in the actions of a task (Tab on it), whose box has no "$"
    const u = open("deadline 2 days before final", ["a"], false);
    u.list[0].complete!();
    expect(u.setQuery).toHaveBeenCalledWith("deadline 2 days before Physics final");
    u.list[0].onPick();
    expect(u.back).toHaveBeenCalled();
  });
  it("before any letter: what comes next, exams first", () => {
    for (const text of ["due", "due the day before", "start"]) expect(open(text).labels.slice(0, 2).map((x) => x.split(" · ")[0]), text).toEqual(["Physics final", "Calculus exam"]);
  });
  it("the event's own day is at its start; a repeating one keeps the occurrence shown", () => {
    // the whole name typed follows whichever is next; the row under it, that one
    const t = open("due lab");
    expect(t.labels.slice(0, 2)).toEqual(["Deadline: Dec 8 14:00, following Lab", "Lab · Dec 8 14:00 → due Dec 8 14:00"]);
    expect(t.list[0].meta).toBe("always its next one");
    const p = open("due la");
    expect(p.labels[0]).toBe("Lab · Dec 8 14:00 → due Dec 8 14:00");
    p.list[0].onPick();
    expect(p.draft.work[0]).toMatchObject({ deadline: "2026-12-08", deadlineTime: "14:00", deadlineRef: { kind: "event", id: "lab", on: "2026-12-08" } });
  });
  it("a start takes one too, without a time", () => {
    const t = open("start the day after final");
    expect(t.labels[0]).toBe("Physics final · Dec 18 09:00 → starts Dec 19");
    t.list[0].onPick();
    expect(t.draft.work[0]).toMatchObject({ start: "2026-12-19", startRef: { kind: "event", id: "phys", days: 1 } });
  });
  it("several selected tasks get it together", () => {
    const t = open("due the day before cal", ["a", "b"]);
    t.list[0].onPick();
    expect(t.draft.work.map((w) => w.deadline)).toEqual(["2027-01-13", "2027-01-13"]);
  });
  it("a name nothing has says so", () => {
    const t = open("due the day before zebra");
    expect(t.list.find((r) => r.key === "field-deadline")!.meta).toMatch(/nothing is called “zebra”/);
  });
  it("a day with a time sets both", () => {
    const t = open("due fri 18:00");
    expect(t.labels[0]).toBe("Deadline: Fri Dec 11 18:00");
    t.list[0].onPick();
    expect(t.draft.work[0]).toMatchObject({ deadline: "2026-12-11", deadlineTime: "18:00" });
  });
});

describe("next week, typed alone in a task's actions", () => {
  it("is its Sunday as a deadline, as \"due next week\" is, and its Monday as a start", () => {
    const s = setup();
    s.inputs.work = [{ id: "a", name: "Essay", color: "#88f", demand: { kind: "fixed", hours: 4 } }];
    s.draft.work = structuredClone(s.inputs.work);
    const rows = (text: string) => actionRows(s.inputs.work[0], null, text, s.ctx, () => {});
    expect(rows("next week").map((r) => r.label)).toEqual(["Deadline: Sun Dec 20", "Start: Mon Dec 14"]);
    expect(rows("due next week")[0].label).toBe("Deadline: Sun Dec 20");
    rows("next week")[0].onPick();
    expect(s.draft.work[0].deadline).toBe("2026-12-20");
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

describe("settings in the palette", () => {
  const found = (scope: "all" | "commands", text: string) => paletteRows(scope, text, setup().ctx).filter((r) => r.group === "Settings").map((r) => r.label);
  it("each is found by its name, with > or without; by its other words with >", () => {
    for (const s of findSettings("")) {
      expect(found("commands", s.name), s.name).toContain(s.name);
      expect(found("all", s.name), s.name).toContain(s.name);
    }
    expect(found("commands", "garage")).toEqual(["Behind Focus", "In Pomodoro", "Moves only when I log work", "In the corner when I log"]);
    // among tasks, only by name
    expect(found("all", "garage")).toEqual([]);
  });

  it("picking one closes the palette and goes to it", () => {
    const { ctx } = setup();
    const sent: string[] = [];
    const on = (e: Event) => sent.push((e as CustomEvent<string>).detail);
    window.addEventListener(MENU_EVENT, on);
    paletteRows("commands", "min session", ctx).find((r) => r.group === "Settings")!.onPick();
    window.removeEventListener(MENU_EVENT, on);
    expect(ctx.close).toHaveBeenCalled();
    expect(sent).toEqual(["setting-min-session"]);
  });
});
