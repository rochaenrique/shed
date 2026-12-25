import { describe, expect, it } from "vitest";
import { applyCapture, describeCapture, isInbox, parseCapture } from "./capture";
import { resolveDateRefs } from "./date-ref";
import { emptyPlan } from "./examples";
import { dueBeforeExam } from "./project-link";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { freeTime, isTight } from "./free-time";

const TODAY = "2026-12-21"; // a Monday
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2027-02-28";
  p.work = [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "so1", parent: "so", name: "Unit 1", color: "#111111", demand: { kind: "fixed", hours: 2 } },
  ] as PlanInput["work"];
  p.events = [
    { id: "ex", title: "Calculus final", category: "exam", start: "18:00", end: "20:00", date: "2027-01-14", projectId: "so" },
    { id: "din", title: "Dinner", category: "meal", start: "20:00", end: "20:45", weekdays: [0, 1, 2, 3, 4, 5, 6] },
  ];
  p.markers = [{ id: "m1", title: "SO oral", date: "2027-01-20", kind: "exam", projectId: "so" }];
  patch(p);
  return PlanInputSchema.parse(p);
}
const read = (line: string, p = plan()) => parseCapture(line, TODAY, p.work, { plan: p })!;
let n = 0;
const add = (p: PlanInput, line: string) => applyCapture(p, read(line, p), () => `t${++n}`, "#ffffff");
const moved = (p: PlanInput, id: string) => resolveDateRefs(p, TODAY).input.work.find((w) => w.id === id)!.deadline;

describe("typed: before an exam", () => {
  it("is due the day before an event, and moves with it", () => {
    const p = plan();
    expect(read("Flashcards 3h before Calculus final", p)).toMatchObject({ name: "Flashcards", hours: 3, due: { date: "2027-01-13", name: "Calculus final" } });
    const w = add(p, "Flashcards 3h before Calculus final");
    expect(w).toMatchObject({ deadline: "2027-01-13", deadlineRef: { kind: "event", id: "ex", days: -1 } });
    p.events[0].date = "2027-01-10";
    expect(moved(p, w.id)).toBe("2027-01-09");
  });

  it("the same for a marker, by the start of its name, with the length after it", () => {
    const p = plan();
    const w = add(p, "Flashcards before SO or 3h");
    expect(w).toMatchObject({ name: "Flashcards", demand: { hours: 3 }, deadline: "2027-01-19", deadlineRef: { kind: "marker", id: "m1", days: -1 } });
    p.markers[0].date = "2027-02-01";
    expect(moved(p, w.id)).toBe("2027-01-31");
  });

  it("says so when a task has the exam's name, and 'before' a task stays a link", () => {
    const p = plan((x) => void x.work.push({ id: "c", name: "Calculus final", color: "#333333", demand: { kind: "fixed", hours: 1 } }));
    const c = read("Notes 1h before Calculus final", p);
    expect(c.before).toBeUndefined();
    expect(describeCapture(c)).toContain("the day before Calculus final (the exam, not the task)");
    expect(read("Notes 1h before Unit 1", p).before?.id).toBe("so1");
  });

  it("isn't taken from a routine meal, from a part of another event's name, or beside a day of its own", () => {
    expect(read("Call mum before Dinner")).toMatchObject({ name: "Call mum before Dinner" });
    const p = plan((x) => void x.markers.push({ id: "bed", title: "Bed delivery", date: "2027-01-05", kind: "deadline" }));
    expect(read("Read before bed", p).due).toBeUndefined();
    expect(read("Read fri before Calculus final", p).due).toBeUndefined();
    expect(isInbox(read("Read before Calculus final", p))).toBe(false);
  });
});

describe("one press: due before the project's next exam", () => {
  it("offers the eve of the next one still ahead", () => {
    const p = plan();
    expect(dueBeforeExam(p, "so1", TODAY)).toMatchObject({ date: "2027-01-13", ref: { kind: "event", id: "ex", days: -1 } });
    // the day of the final, its eve is gone: the oral is next
    expect(dueBeforeExam(p, "so1", "2027-01-14")).toMatchObject({ date: "2027-01-19", ref: { id: "m1" } });
    expect(dueBeforeExam(p, "so1", "2027-03-01")).toBeNull();
  });
});

describe("room before a deadline", () => {
  const day = (p: PlanInput) => {
    p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
    p.events = []; // a meal would come out of the 4h
  };
  it("names a packed stretch before an exam, though the weeks after it are empty", async () => {
    // 24 days to Jan 13 at 4h: 96h, of which 93h are due by then
    const p = plan((x) => {
      day(x);
      x.work = [
        { id: "a", name: "Study", color: "#111111", demand: { kind: "fixed", hours: 93 }, deadline: "2027-01-13" },
        { id: "b", name: "Later", color: "#222222", demand: { kind: "fixed", hours: 10 }, deadline: "2027-02-20" },
      ] as PlanInput["work"];
    });
    const f = freeTime(p, await schedule(p, createNodeSolver()), new Map(), { date: TODAY, minute: 0 });
    expect(f.critical).toMatchObject({ date: "2027-01-13", free: 3 });
    expect(f.rooms.at(-1)!.free).toBeGreaterThan(100);
  });

  it("counts a later deadline's work against an earlier date, and isn't tight when there is room", async () => {
    const p = plan((x) => {
      day(x);
      // by Dec 30: 40h of capacity, 37h due by then
      x.work = [{ id: "a", name: "A", color: "#111111", demand: { kind: "fixed", hours: 2 }, deadline: "2026-12-24" }, { id: "b", name: "B", color: "#222222", demand: { kind: "fixed", hours: 35 }, deadline: "2026-12-30" }] as PlanInput["work"];
    });
    const free = async () => freeTime(p, await schedule(p, createNodeSolver()), new Map(), { date: TODAY, minute: 0 }).critical!;
    expect(await free()).toMatchObject({ date: "2026-12-30", free: 3 });
    expect(isTight(await free())).toBe(true);
    p.work[1].demand = { kind: "fixed", hours: 10 };
    expect(isTight(await free())).toBe(false);
  });
});
