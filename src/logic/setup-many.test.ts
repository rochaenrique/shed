import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { manyFields } from "./setup-many";

const plan = (): PlanInput => {
  const p = emptyPlan("2027-01-11");
  p.work = [
    { id: "so", name: "SO", color: "#fff", demand: { kind: "fixed", hours: 0 }, priority: 1 },
    { id: "t", name: "Notes", color: "#fff", parent: "so", deadline: "2027-01-30", demand: { kind: "fixed", hours: 2 }, priority: 1 },
  ] as PlanInput["work"];
  p.events = [
    { id: "a", title: "Lab", category: "class", weekdays: [1], start: "09:00", end: "11:00" },
    { id: "b", title: "Lunch", category: "meal", weekdays: [0], start: "12:00", end: "13:00", place: "uni" },
  ];
  p.places = [{ name: "home", home: true }, { name: "uni" }];
  p.markers = [
    { id: "m", date: "2027-02-01", title: "Grades", kind: "other" },
    { id: "n", date: "2027-02-02", title: "Final", kind: "exam" },
  ];
  p.reminders = [{ id: "r", on: "t", offsets: [7, 1] }];
  return p;
};
const field = (p: PlanInput, rows: Parameters<typeof manyFields>[1], id: string) => manyFields(p, rows).find((f) => f.id === id)!;

describe("what several rows are given together", () => {
  it("events: the value they share, or that it differs; given to all", () => {
    const p = plan();
    const rows = [{ kind: "event", id: "a" }, { kind: "event", id: "b" }] as const;
    expect(manyFields(p, [...rows]).map((f) => [f.id, f.value])).toEqual([["category", null], ["project", ""], ["place", null]]);
    field(p, [...rows], "project").give(p, "so");
    field(p, [...rows], "place").give(p, "");
    expect(p.events.map((e) => [e.projectId, e.place])).toEqual([["so", undefined], ["so", undefined]]);
  });

  it("a marker and a reminder share their project and the days before; the days are read as they are typed one by one", () => {
    const p = plan();
    const rows = [{ kind: "marker", id: "m" }, { kind: "reminder", id: "r" }] as const;
    expect(manyFields(p, [...rows]).map((f) => f.id)).toEqual(["project", "remind"]);
    const remind = field(p, [...rows], "remind");
    expect(remind.wrong!("soon")).toBeTruthy();
    expect(remind.wrong!("")).toBeNull();
    remind.give(p, "2w, 1");
    expect(p.reminders.map((r) => [r.on, r.offsets])).toEqual([["t", [14, 1]], ["m", [14, 1]]]);
  });

  it("one with no fields among them: nothing to set", () => {
    expect(manyFields(plan(), [{ kind: "event", id: "a" }, undefined])).toEqual([]);
  });
});
