import { beforeAll, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import type { AgendaRow } from "@/core/today";
import { gridFromWeekday } from "@/core/week-grid";
import { fromNowIndex, hourRange, inRange, pickedInto, rangeFromNow } from "./range-pick";
import { changeRange, choicesFor, letShedDecide, notHere, onlyThis, openedWith, rangeChanges, rangeNow, rangePanel, rangesOn, restoreCheck, restoreOpened, retimeRange, rowsOn, switchTask, takeBackRange, type ChangingRange } from "./time-range-panel";

const D = "2026-12-07"; // Monday
function plan(): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-13";
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9); // 09:00-17:00
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = [
    { id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 20 }, deadline: "2026-12-11" },
    { id: "b", name: "Beta", color: "#222222", demand: { kind: "fixed", hours: 12 }, deadline: "2026-12-12" },
    { id: "set", name: "Call", color: "#333333", demand: { kind: "fixed", hours: 1 }, setTime: { date: D, start: "10:00" } },
  ];
  return p;
}
const inputs = plan();
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(inputs, createNodeSolver())));

const at = { id: "r", date: D, start: 13 * 60, end: 15 * 60 };
/** Changes made to a copy of the plan, with the days they say they were on. */
function changing() {
  const d = structuredClone(inputs);
  const applied: string[] = [];
  const p: ChangingRange = { sched, log: [], update: (m) => void m(d), also: (x, date) => void (x.replanFrom = date), onApplied: (date) => void applied.push(date) };
  return { d, applied, p };
}

describe("the time range panel", () => {
  it("shows what's there, and offers the others, best first", () => {
    const panel = rangePanel(inputs, sched, [], at);
    const here = panel.here.map((x) => x.workId);
    expect(panel.freeMin).toBe(120);
    expect([...panel.shown]).toEqual(here);
    const find = { q: "", mode: "words", show: "all", project: "", today: D } as const;
    const others = choicesFor(inputs, rowsOn(inputs, sched, [], D), panel, D, find).map((r) => r.w.id);
    expect(others).toEqual(["a", "b"].filter((x) => !here.includes(x)));
    expect(choicesFor(inputs, rowsOn(inputs, sched, [], D), panel, D, { ...find, q: "nothing like it" })).toEqual([]);
  });

  it("says what a press on a task would change, or that it can't", () => {
    const panel = rangePanel(inputs, sched, [], at);
    const inside = [...panel.shown][0];
    expect(switchTask(panel, inside)).toEqual({ do: "off", workId: inside });
    expect(notHere(panel, inside)).toEqual({ do: "off", workId: inside });
    expect(onlyThis(panel, inside)).toEqual({ do: "only", workId: inside });
    expect(letShedDecide(panel, inside)).toEqual({ do: "auto", workId: inside });
    for (const press of [switchTask, notHere, onlyThis, letShedDecide]) expect(press(panel, "unknown")).toBeNull();
    // a task at its set time stays
    const morning = rangePanel(inputs, sched, [], { ...at, start: 9 * 60, end: 12 * 60 });
    expect([switchTask(morning, "set"), notHere(morning, "set"), onlyThis(morning, "set")]).toEqual([null, null, null]);
  });

  it("a press makes it a range of the plan; Restore takes it back to exactly the plan before", () => {
    const { d, p, applied } = changing();
    const opened = openedWith(inputs, [], sched, D);
    expect(restoreCheck(inputs, opened, "r", [])).toEqual({ same: true, changed: false });
    changeRange(p, at, { do: "only", workId: "b" });
    expect(rangesOn(d, sched, D)).toEqual([{ id: "r", start: "13:00", end: "15:00", kind: "tasks", text: "Beta", range: at }]);
    expect([d.replanFrom, applied]).toEqual([D, [D]]);
    expect(restoreCheck(d, opened, "r", [])).toEqual({ same: true, changed: true });
    restoreOpened(p, opened, "r", D, [], true);
    expect([d.slots ?? [], d.locks, d.replanFrom]).toEqual([[], inputs.locks, undefined]);
  });

  it("no work here, and a range taken back", () => {
    const { d, p, applied } = changing();
    changeRange(p, at, { do: "none", on: true });
    const [r] = rangesOn(d, sched, D);
    expect([r.kind, r.text]).toEqual(["clear", "No work here"]);
    takeBackRange(p, r.range);
    expect([rangesOn(d, sched, D), applied]).toEqual([[], [D, D]]);
  });

  it("once it's in the plan its times are the plan's, and new ones change it there", () => {
    const { d, p } = changing();
    const later = { ...at, end: 16 * 60 };
    expect(retimeRange({ ...p, inputs: d }, later)).toBe(false);
    changeRange(p, at, { do: "only", workId: "b" });
    expect(retimeRange({ ...p, inputs: structuredClone(d) }, at)).toBe(false);
    expect(retimeRange({ ...p, inputs: structuredClone(d) }, later)).toBe(true);
    expect(rangeNow(d.slots, at)).toEqual(later);
    expect(rangeNow(undefined, at)).toBe(at);
  });

  it("tells how each task's time in it changed", () => {
    const item = (workId: string, minutes: number) => ({ workId, minutes }) as Parameters<typeof rangeChanges>[0][number];
    expect(rangeChanges([item("a", 60), item("b", 60)], [item("a", 30), item("c", 90)]).map((c) => [c.workId, c.how])).toEqual([["a", "shrinks"], ["b", "leaves"], ["c", "enters"]]);
  });
});

describe("a range chosen from the day's rows", () => {
  const r = (start: number, end: number, kind = "session") => ({ kind, start, end }) as AgendaRow;

  it("grows by the blocks ticked and gives an end block back", () => {
    const one = pickedInto(null, D, r(600, 660))!;
    expect(one).toMatchObject({ date: D, start: 600, end: 660 });
    const two = pickedInto(one, D, r(720, 780))!;
    expect(two).toEqual({ ...one, end: 780 });
    expect(pickedInto(two, D, r(600, 660))).toEqual({ ...one, start: 660, end: 780 });
    expect(pickedInto(two, D, r(720, 780))).toEqual({ ...one, end: 720 });
    expect(pickedInto(two, D, r(670, 700))).toBe(two);
    expect(pickedInto(one, D, r(600, 660))).toBeNull();
    expect([inRange(two, D, r(700, 710)), inRange(two, D, r(780, 800)), inRange(two, "2026-12-08", r(700, 710))]).toEqual([true, false, false]);
  });

  it("starts at the next quarter and ends at the next event", () => {
    const rows = [r(600, 660), r(840, 900), r(900, 960, "event")];
    expect(rangeFromNow(rows, D, 790)).toMatchObject({ start: 795, end: 900 });
    expect(rangeFromNow(rows.slice(0, 2), D, 790)).toMatchObject({ start: 795, end: 915 });
    expect([fromNowIndex(rows, 790), fromNowIndex(rows.slice(0, 2), 790), fromNowIndex([], 790)]).toEqual([2, 1, -1]);
    expect(hourRange(D, D, 790)).toMatchObject({ start: 795, end: 855 });
    expect(hourRange(D, "2026-12-06", 790)).toMatchObject({ start: 540, end: 600 });
  });
});
