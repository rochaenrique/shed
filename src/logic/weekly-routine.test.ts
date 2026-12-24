import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { CalendarEvent, PlanInput } from "@/core/schema";
import { addDayReminder, addWeeklyTime, categoryLike, changeEvent, markedTime, paintFree, projectNames, remindersOnWeekday, repeatingEvents, repeatsHow, routineDay, setRepeats, shadedCells, toggleFlag } from "./weekly-routine";

const event = (id: string, start: string, end: string, more: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title: id, category: "class", weekdays: [0], start, end, ...more });
function plan(events: CalendarEvent[]): PlanInput {
  const d = emptyPlan("2026-12-07");
  d.horizon = { start: "2026-12-07", end: "2100-01-31" };
  d.events = events;
  return d;
}
const monday = (d: PlanInput) => routineDay(d, repeatingEvents(d), 0);

describe("a day of the grid", () => {
  it("fixed events that overlap go side by side; a flexible one over them, a marker beside none", () => {
    const d = plan([event("b", "10:00", "12:00"), event("a", "09:00", "11:00"), event("c", "11:00", "12:00"), event("lunch", "11:30", "12:30", { flex: { earlier: 15, later: 30 } }), event("flag", "09:00", "09:15", { marker: true, kind: "lab" })]);
    const day = monday(d);
    expect(day.lanes).toBe(2);
    expect(day.blocks.map((b) => [b.event.id, b.lane, b.over])).toEqual([["a", 0, false], ["flag", 0, false], ["b", 1, false], ["c", 0, false], ["lunch", 0, true]]);
    expect(day.blocks.map((b) => b.hover).slice(1, 2)).toEqual(["flag 09:00–09:15 · marker · lab"]);
    expect(day.blocks.at(-1)!.hover).toBe("lunch 11:30–12:30 · flexible (−15m / +30m)");
    expect(routineDay(d, repeatingEvents(d), 1).blocks).toEqual([]);
  });

  it("leaves out single dates, cycles and what ends before the grid starts; every N days is on each day", () => {
    const d = plan([
      event("night", "02:00", "06:00"),
      event("once", "09:00", "10:00", { weekdays: undefined, date: "2026-12-07" }),
      event("cycle", "09:00", "10:00", { weekdays: undefined, everyDays: 4, cycle: { name: "Bike", day: 0 } }),
      event("third", "09:00", "10:00", { weekdays: undefined, everyDays: 3 }),
    ]);
    expect([0, 5].map((x) => routineDay(d, repeatingEvents(d), x).blocks.map((b) => b.hover))).toEqual([["third 09:00–10:00 · every 3 days, so not on each of these"], ["third 09:00–10:00 · every 3 days, so not on each of these"]]);
  });

  it("one that follows others is where the day puts it, whatever its dates and changes", () => {
    const d = plan([event("ride", "09:00", "10:00", { from: "2030-01-01" }), event("shower", "20:00", "20:15", { weekdays: [0, 1], follows: { match: "ride" } })]);
    expect(monday(d).followers.map((f) => [f.start, f.after, f.hover])).toEqual([[600, true, "shower 10:00–10:15 · after ride"]]);
    expect(routineDay(d, repeatingEvents(d), 1).followers.map((f) => [f.start, f.after, f.hover])).toEqual([[1200, false, "shower 20:00–20:15 · its own time (no ride this day)"]]);
  });

  it("another routine's grid says which events are shared", () => {
    const d = plan([event("lunch", "13:00", "14:00")]);
    expect(routineDay(d, repeatingEvents(d), 0, { inputs: d, current: "trip" }).blocks[0]).toMatchObject({ shared: true, hover: expect.stringContaining("shared by every routine") });
  });

  it("shades the work window, or what is outside it", () => {
    const day = "0".repeat(18) + "1".repeat(4) + "0".repeat(26);
    expect(shadedCells(day, "window")).toEqual([[18, 22]]);
    expect(shadedCells(day, "off")).toEqual([[0, 18], [22, 48]]);
  });
});

describe("what a drag on the grid does", () => {
  it("marks a time, from either end; one cell is an hour, not past midnight", () => {
    expect(markedTime({ d0: 2, d1: 2, r0: 9, r1: 6 })).toEqual({ day: 2, start: "09:00", end: "11:00" });
    expect(markedTime({ d0: 0, d1: 0, r0: 6, r1: 6 })).toEqual({ day: 0, start: "09:00", end: "10:00" });
    expect(markedTime({ d0: 0, d1: 0, r0: 35, r1: 35 })).toEqual({ day: 0, start: "23:30", end: "24:00" });
  });

  it("paints free time: the hours become a grid, and follow it", () => {
    const d = plan([]);
    d.capacity.weekday = [2, 2, 0, 0, 0, 0, 0];
    paintFree(d, { d0: 1, d1: 0, r0: 7, r1: 6 }, false);
    expect(d.capacity.weekday).toEqual([1, 1, 0, 0, 0, 0, 0]);
    expect(d.capacity.weekGrid![0].indexOf("1")).toBe(20);
  });
});

describe("times of the week", () => {
  it("a time in a project makes the project; an event only takes its time", () => {
    const d = plan([]);
    const t = { name: "SO", inProject: true, day: 1, start: "09:00", end: "10:00", category: " class ", kind: "lab", place: "" };
    addWeeklyTime(d, "x", t);
    addWeeklyTime(d, "y", { ...t, name: "Gym", inProject: false, category: "", place: "gym" });
    expect(d.events).toEqual([
      { id: "x", title: "SO", category: "class", weekdays: [1], start: "09:00", end: "10:00", project: "SO", kind: "lab" },
      { id: "y", title: "Gym", category: "", weekdays: [1], start: "09:00", end: "10:00", place: "gym" },
    ]);
    expect(projectNames(d.work)).toEqual(["SO"]);
    d.events[0].category = "lab";
    expect([categoryLike(d.events, "SO"), categoryLike(d.events, "IRM")]).toEqual(["lab", "class"]);
  });

  it("changes how one repeats, and its fields (an empty one is gone)", () => {
    const d = plan([event("a", "09:00", "10:00", { place: "uni" })]);
    setRepeats(d, d, "a", "every");
    expect([repeatsHow(d.events[0]), d.events[0].everyDays, d.events[0].weekdays]).toEqual(["every", 2, undefined]);
    setRepeats(d, d, "a", "cycle");
    expect(repeatsHow(d.events[0])).toBe("cycle");
    setRepeats(d, d, "a", "weekdays");
    changeEvent(d, "a", { place: undefined, title: "A" });
    changeEvent(d, "gone", { title: "?" });
    expect(d.events).toEqual([{ id: "a", title: "A", category: "class", weekdays: [0, 1, 2, 3, 4], start: "09:00", end: "10:00" }]);
    toggleFlag(d, "a");
    expect(d.events[0].marker).toBe(true);
    toggleFlag(d, "a");
    expect(d.events[0].marker).toBeUndefined();
  });

  it("a reminder on one weekday", () => {
    const d = plan([]);
    addDayReminder(d, "r", 3);
    expect([remindersOnWeekday(d.work, 3), remindersOnWeekday(d.work, 2)]).toEqual([[{ id: "r", name: "New reminder", minutes: 5 }], []]);
  });
});
