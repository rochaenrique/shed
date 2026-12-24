import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { calendarBase, calendarDay, calendarSpan, exceptionText, occurrenceOn, routineBand, ruleOfDay } from "./calendar";
import { applyChanges, changesDone, daysEdits, everyWeekday, previewOf, readChange, reminderOf, testInstead, whyNotOn, type DaysChange } from "./calendar-edits";
import { datesWeek } from "./dates-week";

const MON = "2026-12-07";
const TUE = "2026-12-08";
/** A class on Tuesdays that makes a task, lunch every weekday, a trip with its own routine on Thursday and Friday, and an exam marked on Friday. */
function plan(): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = "2026-12-20";
  p.events = [
    { id: "irm", title: "IRM", category: "class", project: "IRM", weekdays: [1], start: "10:00", end: "12:00", generates: [{ id: "pre", name: "Prepare", hours: 1, from: -1, to: -1, edge: "start" }] },
    { id: "lunch", title: "Lunch", category: "food", weekdays: [0, 1, 2, 3, 4], start: "11:30", end: "12:30", flex: { from: "11:00", to: "12:30" } },
  ] as PlanInput["events"];
  p.work = [{ id: "p", name: "IRM", color: "#123456", demand: { kind: "fixed", hours: 0 } }] as PlanInput["work"];
  p.routines = [{ id: "trip", name: "Lisbon" }];
  p.ranges = [{ id: "r", routine: "trip", from: "2026-12-10", to: "2026-12-11" }];
  p.markers = [{ id: "m", title: "Final", date: "2026-12-11", kind: "exam" }];
  p.colorRules = [{ id: "c", by: "kind", match: "exam", color: "#ff0000" }];
  return p;
}
const dayOf = (p: PlanInput, date: string) => calendarDay(p, date, calendarBase(p, undefined, MON, ...calendarSpan(p)));
const after = (p: PlanInput, edits: Parameters<typeof applyChanges>[1]) => {
  const d = structuredClone(p);
  applyChanges(d, edits);
  return d;
};

describe("the Calendar's days", () => {
  it("shows whole weeks, one more on each side of the plan", () => expect(calendarSpan(plan())).toEqual(["2026-11-30", "2026-12-27"]));

  it("a day has the band of its routine, named where it begins, and the colour of what is on it", () => {
    const p = plan();
    expect(routineBand(p, dayOf(p, MON))).toBeNull();
    expect(routineBand(p, dayOf(p, "2026-12-10"))).toMatchObject({ name: "Lisbon", start: true });
    expect(routineBand(p, dayOf(p, "2026-12-11"))).toMatchObject({ name: "Lisbon", start: false });
    expect(ruleOfDay(p.colorRules, dayOf(p, "2026-12-11"))?.color).toBe("#ff0000");
    expect(ruleOfDay(p.colorRules, dayOf(p, TUE))).toBeUndefined();
  });

  it("an event says what it is and what it makes; replaced by a test, what it usually is", () => {
    const p = plan();
    expect(occurrenceOn(p, dayOf(p, TUE), "irm")).toMatchObject({ about: "Project IRM · every Tue", status: null, removed: [], tasks: [{ id: `irm@${TUE}#pre:IRM` }] });
    const test = testInstead("irm", TUE, "10:00", { title: " IRM test ", category: "exam", hours: 1.5 });
    expect(test).toMatchObject({ kind: "replace", title: "IRM test", start: "10:00", end: "11:30" });
    const d = after(p, [test]);
    expect(occurrenceOn(d, dayOf(d, TUE), "irm")).toMatchObject({ status: "Replaced: usually IRM 10:00–12:00.", tasks: [] });
    expect(occurrenceOn(p, dayOf(p, MON), "irm")).toBeNull();
  });

  it("moved to another day, both days say so", () => {
    const p = plan();
    expect(whyNotOn(p, "irm", TUE, TUE, "")).toBe("Pick a day.");
    expect(whyNotOn(p, "irm", TUE, TUE, TUE)).toBeNull();
    expect(whyNotOn(p, "irm", TUE, TUE, "2027-02-01")).toContain("outside the plan");
    const d = after(p, [{ kind: "day", eventId: "irm", date: TUE, to: "2026-12-09" }]);
    expect(occurrenceOn(d, dayOf(d, TUE), "irm")?.status).toBe("Moved to Wed Dec 9.");
    expect(occurrenceOn(d, dayOf(d, "2026-12-09"), "irm")).toMatchObject({ status: "Moved here from Tue Dec 8.", about: "Project IRM · every Tue" });
  });
});

describe("what is changed there", () => {
  it("a change typed says what it does before it is applied, and what isn't one says why", () => {
    const p = plan();
    expect(readChange("  ", p, MON)).toBeNull();
    expect(readChange("blah", p, MON)).toMatchObject({ ok: false });
    const r = readChange("no class Dec 8", p, MON);
    expect(r).toMatchObject({ ok: true, preview: { removed: [{ id: `irm@${TUE}#pre:IRM` }], added: [] } });
    expect(p.holidays).toEqual([]);
    expect(changesDone(p, [])).toBe("0 changes");
  });

  const change: DaysChange = { label: " Christmas ", routine: "", newRoutine: "", without: [], time: "same", hours: 2, marker: false };
  it("some days: nothing picked is no change, else one for each thing that differs", () => {
    expect(daysEdits(MON, TUE, change)).toEqual([]);
    // a new routine without its name isn't one yet; a marker needs a name
    expect(daysEdits(MON, TUE, { ...change, routine: "new" })).toEqual([]);
    expect(daysEdits(MON, TUE, { ...change, label: "", marker: true })).toEqual([]);
    expect(daysEdits(MON, TUE, { ...change, routine: "trip", without: ["class"], time: "away", marker: true })).toEqual([
      { kind: "follow-routine", from: MON, to: TUE, routine: "trip", label: "Christmas" },
      { kind: "holiday", from: MON, to: TUE, categories: ["class"], label: "Christmas" },
      { kind: "hours", from: MON, to: TUE, hours: 0, label: "Christmas" },
      { kind: "marker", date: MON, title: "Christmas", markerKind: "holiday" },
    ]);
    // back to Default takes the ranges off: there is none to name
    expect(daysEdits(MON, TUE, { ...change, routine: "default" })).toEqual([{ kind: "follow-routine", from: MON, to: TUE, routine: "default" }]);
  });

  it("this day's hours, or those of every such weekday of its routine", () => {
    const p = plan();
    const one = after(p, [{ kind: "hours", from: MON, to: MON, hours: 1.5, label: "" }]);
    expect(dayOf(one, MON).exceptions.map(exceptionText)).toEqual(["1.5h"]);
    expect(previewOf(p, [{ kind: "hours", from: MON, to: MON, hours: 0, label: "" }]).hours).toBeLessThan(0);
    expect(everyWeekday(dayOf(p, "2026-12-10"), 3)).toEqual({ kind: "routine-hours", routine: "trip", weekday: 3, hours: 3 });
    expect(everyWeekday(dayOf(p, MON), 3)).toMatchObject({ routine: "default", weekday: 0 });
  });

  it("a marker's reminder is one of the choices, or its own days", () => {
    const p = plan();
    expect(reminderOf(p, "m")).toEqual({ at: 0 });
    p.reminders = [{ id: "r", on: "m", offsets: [7, 1] }] as PlanInput["reminders"];
    expect(reminderOf(p, "m")).toEqual({ at: 4 });
    p.reminders[0].offsets = [4, 2];
    expect(reminderOf(p, "m")).toEqual({ at: -1, own: "4d, 2d before" });
  });
});

describe("one week at clock times", () => {
  it("has each day's events with their colours; a hidden category is left out", () => {
    const p = plan();
    const tue = (hidden: string[]) => datesWeek(p, MON, new Set(hidden))[1].blocks.map((b) => [b.title, b.event?.color, b.event?.flex]);
    // the project's colour, as no rule matches
    expect(tue([])).toEqual(expect.arrayContaining([["IRM", "#123456", false], ["Lunch", expect.any(String), true]]));
    expect(tue(["food"])).toEqual([["IRM", "#123456", false]]);
  });

  it("starts in the small hours only on a day a night flight lands", () => {
    const p = plan();
    p.events.push({ id: "fly", title: "Flight", category: "travel", date: "2026-12-10", start: "22:00", end: "05:00", endDay: 1 } as PlanInput["events"][number]);
    expect(datesWeek(p, MON, new Set()).map((d) => d.smallHours)).toEqual([false, false, false, false, true, false, false]);
    expect(datesWeek(p, MON, new Set())[4].blocks.find((b) => b.eventId === "fly")?.event?.at).toBe("until 05:00");
  });
});
