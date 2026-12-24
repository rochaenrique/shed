import { describe, expect, it } from "vitest";
import { dayPlan } from "@/test/day-plan";
import { editMarker, readDays, remindBefore, removeMarker, replaceMarkers } from "./setup-markers";

const plan = () => {
  const d = dayPlan();
  d.markers = [{ id: "m", date: "2026-12-15", title: "Grades", kind: "other" }];
  d.reminders = [{ id: "r", on: "m", offsets: [1] }];
  d.work = [
    { id: "essay", name: "Essay", color: "#60a5fa", deadline: "2026-12-15", deadlineMarker: "m", demand: { kind: "fixed", hours: 2 } },
    { id: "read", name: "Read", color: "#60a5fa", deadline: "2026-12-15", demand: { kind: "fixed", hours: 1 } },
  ];
  return d;
};

describe("markers and reminders", () => {
  it("days before, as typed: weeks too, the largest first, and nothing twice", () => {
    expect(readDays("1, 2w 0d 1 x 900")).toEqual([14, 1, 0]);
  });

  it("the tasks that follow a marker move with it; the others stay", () => {
    const d = plan();
    editMarker(d, "m", (x) => void (x.date = "2026-12-18"));
    expect(d.work.map((w) => w.deadline)).toEqual(["2026-12-18", "2026-12-15"]);
  });

  it("a deleted marker leaves its date with the tasks and takes its reminders, by hand or in the text", () => {
    for (const go of [(d: ReturnType<typeof plan>) => removeMarker(d, "m"), (d: ReturnType<typeof plan>) => replaceMarkers(d, [])]) {
      const d = plan();
      go(d);
      expect(d.work[0].deadline).toBe("2026-12-15");
      expect(d.work[0]).not.toHaveProperty("deadlineMarker");
      expect([d.markers, d.reminders]).toEqual([[], []]);
    }
  });

  it("reminds before a task too; no days, no reminder", () => {
    const d = plan();
    remindBefore(d, "read", [7, 1]);
    remindBefore(d, "m", [2]);
    expect(d.reminders.map((r) => [r.on, r.offsets])).toEqual([["m", [2]], ["read", [7, 1]]]);
    remindBefore(d, "m", []);
    expect(d.reminders.map((r) => r.on)).toEqual(["read"]);
  });
});
