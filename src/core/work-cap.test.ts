import { describe, expect, it } from "vitest";
import { compileCapacity } from "./compile";
import { emptyPlan } from "./examples";
import type { PlanInput } from "./schema";
import { parseWeekText, weekToText } from "./text-format";
import { gridFromWeekday } from "./week-grid";

// Mon 2026-11-30: a 09:00-21:00 window (12h), a 2h class and a 45m lunch
function plan(cap?: (number | null)[]): PlanInput {
  const p = emptyPlan("2026-11-30");
  p.horizon.end = "2026-12-06";
  p.capacity.weekGrid = gridFromWeekday([12, 0, 0, 0, 0, 0, 0], 9);
  p.capacity.weekday = [12, 0, 0, 0, 0, 0, 0];
  if (cap) p.capacity.workCap = cap;
  p.events = [
    { id: "c", title: "Class", category: "class", weekdays: [0], start: "10:00", end: "12:00" },
    { id: "l", title: "Lunch", category: "meal", weekdays: [0], start: "13:00", end: "13:45" },
  ];
  return p;
}
const mon = (p: PlanInput) => compileCapacity(p)[0];

describe("work hours: how much, inside the window", () => {
  it("caps the day's work at the work hours, inside what the window and events leave", () => {
    expect(mon(plan()).concrete).toBeCloseTo(9.25);
    expect(mon(plan([5, null, null, null, null, null, null])).concrete).toBe(5);
    // a cap above what's left changes nothing
    expect(mon(plan([10, null, null, null, null, null, null])).concrete).toBeCloseTo(9.25);
  });

  it("known changes still have the final say", () => {
    const p = plan([5, null, null, null, null, null, null]);
    p.capacity.exceptions = [{ id: "x", from: "2026-11-30", to: "2026-11-30", op: "set", value: 7, label: "" }];
    expect(mon(p).concrete).toBe(7);
  });

  it("is written ', at most 5h' on the week's lines", () => {
    const cap = plan([5, null, null, null, null, null, 2]).capacity;
    const text = weekToText(cap);
    expect(text.split("\n")[0]).toBe("Mon 09:00-21:00, at most 5h");
    expect(text.split("\n")[6]).toBe("Sun off, at most 2h");
    const r = parseWeekText(text);
    expect(r.ok && r.value.workCap).toEqual([5, null, null, null, null, null, 2]);
    const hoursOnly = parseWeekText("Mon 8h, at most 5h\nTue 6h");
    expect(hoursOnly.ok && hoursOnly.value).toMatchObject({ weekday: [8, 6, 0, 0, 0, 0, 0], workCap: [5, null, null, null, null, null, null] });
  });
});
