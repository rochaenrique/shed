import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { addTimetable, readClassRules, readRecurring, readTimetable, recurringText, setRecurring } from "./recurring";

it("a pasted timetable: each subject a project with its classes and rules, and nothing twice", () => {
  const d = emptyPlan("2026-12-07");
  const t = readTimetable("Monday 9-11 SO\nTuesday 9-10 IRM\nWednesday 9-10 SO");
  expect([t.subjects, t.errors, t.classes.length]).toEqual([["SO", "IRM"], [], 3]);
  const { rules, error } = readClassRules("prep 15m day before evening; review 45m until next");
  expect([rules.length, error]).toEqual([2, undefined]);
  expect(readClassRules("dance")).toMatchObject({ rules: [], error: expect.any(String) });
  const term = { from: "2026-12-07", to: "2027-01-31" };
  addTimetable(d, t, term, rules);
  addTimetable(d, t, term, rules);
  expect([d.work.map((w) => w.name), d.events.length, d.series.map((s) => [s.project, s.rules.length])]).toEqual([["SO", "IRM"], 3, [["SO", 2], ["IRM", 2]]]);

  // as text and back: the same, and a new name makes a project
  const text = recurringText(d);
  const r = readRecurring(text.replaceAll("IRM", "FIS"), d);
  if (!r.ok) throw new Error(r.errors.join());
  setRecurring(d, r.value);
  expect(recurringText(d)).toBe(text.replaceAll("IRM", "FIS"));
  expect(d.work.map((w) => w.name)).toEqual(["SO", "IRM", "FIS"]);
});
