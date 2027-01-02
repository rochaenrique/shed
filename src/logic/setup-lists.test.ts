import { describe, expect, it } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { routineRows } from "./routines";
import { addHoliday, addKnown, changeRows, clearPaint, cycleRows, eventRows, holidayRows, knownRows, markerRows, paintedCount, rangeRows, reminderRows, routineLines } from "./setup-lists";

const plan = (): PlanInput => {
  const p = emptyPlan("2027-01-11");
  p.horizon.end = "2027-03-01";
  p.events = [
    { id: "exam", title: "SO final", category: "exam", date: "2027-01-20", start: "22:00", end: "01:00", endDay: 1 },
    { id: "lab", title: "Lab", category: "class", weekdays: [1, 3], start: "09:00", end: "11:00" },
    { id: "bike", title: "Bike", category: "sport", everyDays: 4, anchor: "2027-01-11", cycle: { name: "Training", day: 1 }, start: "08:00", end: "09:00" },
    { id: "lunch", title: "Lunch", category: "meal", weekdays: [0], start: "12:00", end: "13:00" },
  ];
  p.eventChanges = [
    { id: "c2", eventId: "lab", date: "2027-01-21", start: "10:00" },
    { id: "c1", eventId: "gone", date: "2027-01-14", cancel: true },
  ];
  p.markers = [{ id: "m", date: "2027-02-01", title: "Grades", kind: "other", time: "10:00" }];
  p.reminders = [
    { id: "r1", on: "m", offsets: [1] },
    { id: "r2", on: "nothing", offsets: [7, 1] },
  ];
  p.holidays = [{ id: "h", from: "2027-02-15", to: "2027-02-16", categories: ["class", "sport"], label: "" }];
  p.routines = [{ id: "trip", name: "Trip" }];
  p.ranges = [{ id: "g", routine: "trip", from: "2027-01-25", to: "2027-01-28", label: "Lisbon" }];
  p.capacity.exceptions = [
    { id: "x", from: "2027-01-30", to: "2027-01-30", op: "set", value: 0, label: "" },
    { id: "paint-1", from: "2027-01-31", to: "2027-01-31", op: "set", value: 2, label: "" },
  ];
  return p;
};
const said = (rows: { title: string; meta: string }[]) => rows.map((r) => `${r.title} | ${r.meta}`);

describe("the Setup lists", () => {
  it("events: those that repeat by weekday and time, then dates; a search by words, or by when they happen", () => {
    expect(said(eventRows("", plan()))).toEqual([
      "Lunch | meal · Mon 12:00–13:00",
      "Lab | class · Tue Thu 09:00–11:00",
      "Bike | sport · day 2 of 4 (Training) 08:00–09:00",
      "SO final | exam · Jan 20 22:00–01:00 +1 day",
    ]);
    expect(eventRows("mea", plan()).map((r) => r.key)).toEqual(["lunch"]);
    expect(eventRows("exams in january 2027", plan()).every((r) => r.key === "exam")).toBe(true);
  });

  it("markers and changes, each in its line", () => {
    const p = plan();
    expect(said(markerRows("", p))).toEqual(["Grades | other · Feb 1 10:00"]);
    // the marker's own reminder is with the marker
    expect(said(reminderRows("", p))).toEqual(["(a removed task) | 7, 1 days before its deadline"]);
    expect(said(changeRows("", p))).toEqual(["? cancelled | Jan 14", "Lab 10:00–11:00 | Jan 21"]);
    expect(said(holidayRows("sport", p))).toEqual(["Holiday (no class, sport) | Feb 15 – Feb 16"]);
    expect(said(knownRows("", p))).toEqual(["Change | off · Jan 30"]);
    expect(markerRows("holiday", p)).toEqual([]);
  });

  it("painted days are counted, not listed, and cleared together", () => {
    const p = plan();
    expect(paintedCount(p)).toBe(1);
    clearPaint(p);
    expect(p.capacity.exceptions.map((e) => e.id)).toEqual(["x"]);
  });

  it("routines, their ranges and the cycles", () => {
    const p = plan();
    expect(said(routineLines("", routineRows(p)))).toEqual(["Default | days no range covers", "Trip | 1 range"]);
    expect(said(rangeRows("lisbon", p))).toEqual(["Trip · Lisbon | Jan 25 – Jan 28"]);
    expect(cycleRows("", p).map((r) => [r.key, r.title])).toEqual([["cycle-bike", "Training"]]);
  });

  it("a new one starts today, or with a plan still to come", () => {
    const p = plan();
    p.horizon.start = addDays(todayISO(), 5);
    addHoliday(p, p, "new");
    expect(p.holidays[1]).toMatchObject({ from: p.horizon.start, to: p.horizon.start, categories: ["exam"] });
    p.horizon.start = addDays(todayISO(), -5);
    addKnown(p, p, "k");
    expect(p.capacity.exceptions.at(-1)).toMatchObject({ from: todayISO(), to: addDays(todayISO(), 1), value: 0 });
  });
});
