import { afterEach, describe, expect, it, vi } from "vitest";
import { entry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import type { PlannedBlock } from "@/core/task-rows";
import { dayPlan } from "@/test/day-plan";
import { answerQuestion, openQuestion } from "./questions";
import { blockToFix, endedUp, endedUpAt, fixAt, removeFromPlan, stepTask, taskDetails } from "./task-details";
import { taskInfoLookup } from "./task-info";

const TODAY = "2026-12-08";
const about = (id: string, log = [] as Parameters<typeof taskDetails>[2], plan = dayPlan()) => taskDetails(plan, null, log, id, TODAY, 600);
const block = (date: string, o: Partial<PlannedBlock> = {}): PlannedBlock => ({ workId: "w", date, start: 600, end: 690, pinned: false, outside: false, ...o });
afterEach(() => answerQuestion(false));

describe("what the panel says of a task", () => {
  it("its place in the tree, its project and its length", () => {
    const t = about("letters");
    expect(t).toMatchObject({ name: "Send the letters", generated: false, isParent: false, hours: 1, done: false });
    expect(t.place).toMatch(/^.+ · \d of \d$/);
    expect(t.project).toBe(taskInfoLookup(dayPlan())("letters").project);
    expect(about("admin")).toMatchObject({ isParent: true, hours: null, project: null });
  });

  it("done: the time it took, a group's with its tasks' time", () => {
    const log = [entry({ kind: "checkin", workId: "letters", date: TODAY, hours: 1.5, block: "day", outcome: "done" }), entry({ kind: "done", workId: "admin", date: TODAY }), entry({ kind: "done", workId: "taxes", date: TODAY })];
    expect(about("admin", log).facts).toEqual([{ label: "Completed", text: "1h30 spent (with its tasks)" }, { label: "Status", text: "done" }]);
    expect(about("taxes", log).facts[0]).toEqual({ label: "Completed", text: "no time logged" });
  });

  it("one the plan doesn't hold is generated, and repeats show as repeating", () => {
    expect(about("plants@2026-12-10")).toMatchObject({ generated: true, place: null, hours: null });
    expect(about("plants").repeating).toBe(true);
  });
});

describe("its edits", () => {
  it("one step in the tree moves it past its sibling", () => {
    const d = dayPlan();
    const before = about("letters", [], d).place!;
    stepTask(d, "letters", -1);
    expect(about("letters", [], d).place).not.toBe(before);
  });

  it("an occurrence goes at once, for its date only; a task asks first", async () => {
    const d = dayPlan();
    const onGone = vi.fn();
    const p = { inputs: d, update: (m: (x: PlanInput) => unknown) => void m(d), onGone };
    await removeFromPlan(p, "plants@2026-12-10", "Water the plants");
    expect(d.dismissed).toEqual(["plants@2026-12-10"]);
    expect(onGone).toHaveBeenCalledTimes(1);
    const no = removeFromPlan(p, "plants", "Water the plants");
    expect(openQuestion()?.title).toBe("Delete “Water the plants”?");
    answerQuestion(false);
    await no;
    expect(d.work.some((w) => w.id === "plants")).toBe(true);
    const yes = removeFromPlan(p, "plants", "Water the plants");
    answerQuestion(true);
    await yes;
    expect(d.work.some((w) => w.id === "plants")).toBe(false);
    expect(onGone).toHaveBeenCalledTimes(2);
  });

  it("offers to fix the block picked, else the next one at what's left, an hour at most", () => {
    expect(blockToFix({ blocks: [], left: null }, undefined, TODAY)).toEqual({ date: TODAY, start: "17:00", hours: 1 });
    expect(blockToFix({ blocks: [block("2026-12-10")], left: 0.6 }, undefined, TODAY)).toEqual({ date: "2026-12-10", start: "10:00", hours: 0.75 });
    const at = blockToFix({ blocks: [block("2026-12-10")], left: 5 }, { date: "2026-12-09", start: 480, end: 600 }, TODAY);
    expect(at).toEqual({ date: "2026-12-09", start: "08:00", hours: 2 });
    const d = dayPlan();
    fixAt(d, null, { workId: "letters", ...at }, TODAY);
    expect(about("letters", [], d).fixed).toMatchObject([{ workId: "letters", date: "2026-12-09", start: "08:00", hours: 2 }]);
  });
});

it("where it ended up: near blocks by day and time, far ones by month", () => {
  const items = endedUp([block("2026-12-09", { pinned: true }), block("2027-03-02", { rough: true }), block("2027-03-09", { rough: true })]);
  expect(items.map((x) => endedUpAt(x, TODAY))).toEqual([
    { text: "Tomorrow 10:00–11:30", date: "2026-12-09", rough: false, outside: false, pinned: true },
    { text: "~3h in Mar 2027", date: "2027-03-02", rough: true, outside: false, pinned: false },
  ]);
});
