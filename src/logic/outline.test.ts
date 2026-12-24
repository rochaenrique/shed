import { describe, expect, it } from "vitest";
import type { PlanInput, Work } from "@/core/schema";
import type { Schedule, ScheduleBucket } from "@/core/schedule";
import { dayPlan } from "@/test/day-plan";
import { addTaskNear, dropTasks, findInOutline, firstLoose, generatedPerProject, inFolded, outlineOf, outlineRow, ownTimeText, restoreRemoved, stepOf } from "./outline";
import { stepTasks } from "./task-edits";

const w = (id: string, parent?: string, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }), ...more });
const group = (id: string, parent?: string) => w(id, parent, { demand: { kind: "fixed", hours: 0 } });
// a loose task first, though Tasks lists it last; Thesis > [Read, Write > [Draft, Edit]], Admin > [Taxes]
const work: Work[] = [w("Milk"), group("Thesis"), w("Read", "Thesis"), group("Write", "Thesis"), w("Draft", "Write"), w("Edit", "Write", { after: ["Draft"] }), group("Admin"), w("Taxes", "Admin")];
const bucket = (id: string, demand: number, allocated: number, more: Partial<ScheduleBucket> = {}) => ({ id, name: id, mode: "fixed", demand, allocated, shortfall: demand - allocated, ...more }) as ScheduleBucket;
const row = (o: ReturnType<typeof outlineOf>, id: string) => outlineRow(o, o.byId.get(id)!, new Map([["Read", "{}"], ["Draft", "{}"]]));
const none = new Set<string>();

describe("the outline of Tasks", () => {
  it("lists projects first and loose tasks last, under No project", () => {
    const o = outlineOf(work, undefined, null, []);
    expect(o.ordered.map((x) => x.id)).toEqual(["Thesis", "Read", "Write", "Draft", "Edit", "Admin", "Taxes", "Milk"]);
    expect(firstLoose(o, none)).toBe("Milk");
    expect(firstLoose(o, new Set(["Milk"]))).toBeUndefined();
  });

  it("sums a group's hours, and says why a task has none", () => {
    const list = [...work, w("Later", "Admin"), w("Spare", "Admin"), w("Idea", "Admin", { status: "backlog" }), w("Call", "Admin", { reminder: { minutes: 10 }, repeat: { every: 7 } }), w("Swim", undefined, { repeat: { every: 3 }, demand: { kind: "fixed", hours: 0.5 } })];
    const results = [bucket("Read", 2, 2), bucket("Draft", 3, 1), bucket("Edit", 1, 1), bucket("Spare", 0, 4, { mode: "share", shortfall: 0 })];
    const o = outlineOf(list, results, { afterEnd: [{ workId: "Later", label: "Later", date: "2027-01-20", reason: "due" }] } as unknown as Schedule, []);
    expect(row(o, "Read").summary).toBe("2h");
    expect(row(o, "Write")).toMatchObject({ summary: "2h / 4h", miss: 2, isParent: true, depth: 1, nextBlock: "" });
    expect(row(o, "Thesis").summary).toBe("4h / 6h");
    expect(row(o, "Later").summary).toBe("not planned · due Jan 20, after the plan ends");
    expect(row(o, "Spare").summary).toBe("gets 4h");
    expect(row(o, "Idea")).toMatchObject({ summary: "backlog", off: "backlog" });
    expect(row(o, "Call").summary).toMatch(/^reminder · .+ · 10m$/);
    expect(row(o, "Swim").summary).toBe("30m each");
    // no schedule yet: nothing to say
    expect(row(outlineOf(work, undefined, null, []), "Read").summary).toBe("");
  });

  it("crosses out a group once all its parts are done, and leaves out what is in it", () => {
    const done = (workId: string, date: string) => ({ id: `d-${workId}`, at: 1, kind: "done" as const, workId, date });
    const o = outlineOf(work, [], null, [done("Draft", "2026-12-08"), done("Edit", "2026-12-09")]);
    expect(row(o, "Write").done).toBe("2026-12-09");
    expect(row(o, "Thesis").done).toBeNull();
    expect([...o.doneRows].sort()).toEqual(["Draft", "Edit", "Write"]);
    // no next block for a done one
    expect(row(o, "Draft").nextBlock).toBe("");
    expect(row(o, "Read").nextBlock).toBe("{}");
  });

  it("names what a task waits for by its path when two share a name", () => {
    const o = outlineOf([...work, w("d2", "Admin", { name: "Draft" })], undefined, null, []);
    expect(row(o, "Edit").waitsFor).toBe("Thesis/Write/Draft");
  });

  it("finds a task by its own words and its groups', one of them its own", () => {
    const o = outlineOf(work, undefined, null, []);
    expect(findInOutline(o, "thesis", none)).toEqual(["Thesis"]);
    expect(findInOutline(o, "thesis draft", none)).toEqual(["Draft"]);
    expect(findInOutline(o, "draft", new Set(["Draft"]))).toEqual([]);
    expect(findInOutline(o, " ", none)).toEqual([]);
    expect(inFolded(o, o.byId.get("Draft")!, (id) => id === "Thesis")).toBe(true);
    expect(inFolded(o, o.byId.get("Thesis")!, (id) => id === "Thesis")).toBe(false);
  });

  it("counts what a project's events and repeats make", () => {
    const plan = dayPlan();
    const plants = generatedPerProject(plan, "2026-12-08").get("plants")!;
    // every 3 days from Monday the 7th to the 20th
    expect(plants).toMatchObject({ count: 5, hours: 2.5, repeat: expect.any(String), next: { start: "2026-12-07" } });
  });

  it("says a group's own time", () => {
    expect(ownTimeText(group("g"))).toBeNull();
    expect(ownTimeText(w("g", undefined, { demand: { kind: "fixed", hours: 2 } }))).toBe("2h");
    expect(ownTimeText(w("g", undefined, { demand: { kind: "share", weight: 1 } }))).toBe("own");
  });
});

describe("what is done in the outline", () => {
  const plan = (): PlanInput => ({ ...dayPlan(), work: structuredClone(work) });

  it("adds a task to the project of the selected one, else to none", () => {
    const d = plan();
    addTaskNear(d, "new", "Draft");
    expect(d.work.find((x) => x.id === "new")!.parent).toBe("Thesis");
    addTaskNear(d, "loose", "Milk");
    expect(d.work.find((x) => x.id === "loose")!.parent).toBeUndefined();
  });

  it("steps into the group next door, which opens and is named; within its own it only moves", () => {
    const step = stepOf(work, ["Taxes"], -1, none)!;
    expect(step.into).toEqual({ name: "Thesis", open: new Set(["Thesis"]) });
    const d = plan();
    stepTasks(d, ["Taxes"], -1, none);
    expect(d.work.find((x) => x.id === "Taxes")!.parent).toBe("Thesis");
    expect(stepOf(work, ["Read"], 1, none)).toEqual({ into: null });
    expect(stepOf(work, ["Milk"], 1, none)).toBeNull();
  });

  it("drops rows above, inside or below another", () => {
    const d = plan();
    dropTasks(d, ["Taxes"], "Write", "after");
    dropTasks(d, ["Milk"], "Write", "before");
    expect(d.work.filter((x) => x.parent === "Thesis").map((x) => x.id)).toEqual(["Read", "Milk", "Write", "Taxes"]);
  });

  it("brings removed occurrences back, and keeps no empty list", () => {
    const d: PlanInput = { ...plan(), dismissed: ["a@1", "a@2"] };
    restoreRemoved(d, ["a@1"]);
    expect(d.dismissed).toEqual(["a@2"]);
    restoreRemoved(d, ["a@2"]);
    expect("dismissed" in d).toBe(false);
  });
});
