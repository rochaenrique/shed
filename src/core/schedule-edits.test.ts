import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { parseScheduleCommand, readDates } from "./schedule-command";
import { generatedWork } from "./generate";
import { applyEdit, moveDayProblem, previewEdits, scheduleDays, type ScheduleEdit } from "./schedule-edits";
import type { PlanInput } from "./schema";

const TODAY = "2026-12-01"; // Tuesday
let n = 0;
const id = () => `n${++n}`;

// SO Tue + Fri 09:00-11:00 (Tue theory, Fri lab), IRM Thu 09:00-11:00; rules make prep and review
function plan(): PlanInput {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2026-12-31";
  p.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  p.work = [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "irm", name: "IRM", color: "#222222", demand: { kind: "fixed", hours: 0 } },
  ];
  p.events = [
    { id: "so-t", title: "SO", category: "class", project: "SO", start: "09:00", end: "11:00", weekdays: [1], kind: "theory" },
    { id: "so-f", title: "SO", category: "class", project: "SO", start: "09:00", end: "11:00", weekdays: [4], kind: "lab" },
    { id: "irm", title: "IRM", category: "class", project: "IRM", start: "09:00", end: "11:00", weekdays: [3] },
  ];
  p.series = [
    { id: "s1", project: "SO", rules: [{ kind: "theory", generates: { name: "review", hours: 1, from: 0, to: 2 } }] },
    { id: "s2", project: "IRM", rules: [{ generates: { name: "prep", hours: 0.5, from: -1, to: -1 } }] },
  ];
  return p;
}

const cmd = (t: string, p = plan()) => {
  const r = parseScheduleCommand(t, p, TODAY);
  return r.ok ? r.edits : r.error;
};

describe("schedule dates", () => {
  it.each([
    ["Dec 8", "2026-12-08", "2026-12-08"],
    ["8 dic", "2026-12-08", "2026-12-08"],
    ["Dec 22 - Jan 7", "2026-12-22", "2027-01-07"],
    ["Dec 9-12", "2026-12-09", "2026-12-12"],
    ["9-12 dic", "2026-12-09", "2026-12-12"],
    ["Dec 22..Jan 7", "2026-12-22", "2027-01-07"],
    ["2026-12-15", "2026-12-15", "2026-12-15"],
    ["Fri", "2026-12-04", "2026-12-04"],
    ["tomorrow", "2026-12-02", "2026-12-02"],
    ["Jan 10", "2027-01-10", "2027-01-10"],
  ])("%s", (t, from, to) => {
    expect(readDates(t.split(" "), TODAY)).toEqual({ from, to });
  });
});

describe("schedule commands", () => {
  it("a holiday by category, with a label", () => {
    expect(cmd("no class, commute Dec 22 - Jan 7: Christmas", (() => {
      const p = plan();
      p.events.push({ id: "bus", title: "Bus", category: "commute", start: "08:00", end: "08:45", weekdays: [0, 1, 2, 3, 4] });
      return p;
    })())).toEqual([{ kind: "holiday", from: "2026-12-22", to: "2027-01-07", categories: ["class", "commute"], label: "Christmas" }]);
  });

  it("away and short days", () => {
    expect(cmd("away Dec 24 - Dec 26")).toEqual([{ kind: "hours", from: "2026-12-24", to: "2026-12-26", hours: 0, label: "" }]);
    expect(cmd("only 2h30 Dec 9-11")).toEqual([{ kind: "hours", from: "2026-12-09", to: "2026-12-11", hours: 2.5, label: "" }]);
  });

  it("cancels a project's classes on a date, picking the event that happens then", () => {
    expect(cmd("no SO Dec 18")).toEqual([{ kind: "cancel", eventId: "so-f", date: "2026-12-18", scope: "one" }]);
    expect(cmd("cancel IRM Dec 9-17")).toEqual([
      { kind: "cancel", eventId: "irm", date: "2026-12-10", scope: "one" },
      { kind: "cancel", eventId: "irm", date: "2026-12-17", scope: "one" },
    ]);
  });

  it("hours on a day, said several ways", () => {
    const fri = [{ kind: "hours", from: "2026-12-04", to: "2026-12-04", hours: 3, label: "" }];
    expect(cmd("hours on Fri: 3h")).toEqual(fri);
    expect(cmd("Fri's hours 3h")).toEqual(fri);
    expect(cmd("change today's hours to 2h30")).toEqual([{ kind: "hours", from: TODAY, to: TODAY, hours: 2.5, label: "" }]);
  });

  it("work during a class at a share or for a length", () => {
    expect(cmd("SO Dec 18 work 50%")).toEqual([{ kind: "free", eventId: "so-f", date: "2026-12-18", from: undefined, share: 0.5 }]);
    expect(cmd("SO Dec 18 work during it from 10:00 at 30m")).toEqual([{ kind: "free", eventId: "so-f", date: "2026-12-18", from: "10:00", minutes: 30 }]);
    expect(typeof cmd("SO Dec 18 work 0%")).toBe("string");
    // said the other way round, today unless a date is
    expect(cmd("work during SO at 50% Dec 18")).toEqual([{ kind: "free", eventId: "so-f", date: "2026-12-18", share: 0.5 }]);
    expect(cmd("work 30m during SO Dec 15")).toEqual([{ kind: "free", eventId: "so-t", date: "2026-12-15", minutes: 30 }]);
    expect(cmd("work during SO")).toEqual([{ kind: "free", eventId: "so-t", date: TODAY }]);
    expect(typeof cmd("work during SO tomorrow")).toBe("string"); // Wed: no SO
    const d = plan();
    applyEdit(d, { kind: "free", eventId: "so-f", date: "2026-12-18", share: 0.5 }, id);
    expect(d.eventChanges[0]).toMatchObject({ eventId: "so-f", date: "2026-12-18", free: "09:00", freeShare: 0.5 });
  });

  it("a class becomes a 1h test", () => {
    expect(cmd("SO Dec 18 is a 1h test")).toEqual([{ kind: "replace", eventId: "so-f", date: "2026-12-18", title: "SO test", category: "exam", start: "09:00", end: "10:00" }]);
    expect(cmd("SO Dec 15 exam 90m: SO midterm")).toEqual([{ kind: "replace", eventId: "so-t", date: "2026-12-15", title: "SO midterm", category: "exam", start: "09:00", end: "10:30" }]);
  });

  it("other hours once, and from a date on", () => {
    expect(cmd("IRM Dec 10 10:00-12:00")).toEqual([{ kind: "time", eventId: "irm", date: "2026-12-10", start: "10:00", end: "12:00", scope: "one" }]);
    expect(cmd("IRM from Dec 14 11:00-13:00")).toEqual([{ kind: "time", eventId: "irm", date: "2026-12-17", start: "11:00", end: "13:00", scope: "following" }]);
    expect(cmd("IRM room TIT41 from Dec 14")).toEqual([{ kind: "place", eventId: "irm", date: "2026-12-17", place: "TIT41" }]);
  });

  it("markers, one-off events and the plan's range", () => {
    expect(cmd("exam Jan 20 SO final")).toEqual([{ kind: "marker", date: "2027-01-20", title: "SO final", markerKind: "exam" }]);
    expect(cmd("Dec 12 19:00-23:00 Dinner")).toEqual([{ kind: "event", date: "2026-12-12", start: "19:00", end: "23:00", title: "Dinner", category: "" }]);
    expect(cmd("plan ends Jan 31")).toEqual([{ kind: "horizon", end: "2027-01-31" }]);
  });

  it("explains what it can't do", () => {
    expect(cmd("no XYZ Dec 8")).toMatch(/No category, event or project called “XYZ”/);
    expect(cmd("SO Dec 16 is a test")).toMatch(/doesn't happen on 2026-12-16/);
    expect(cmd("whatever")).toMatch(/Can't find a date/);
  });
});

describe("schedule edits", () => {
  const apply = (p: PlanInput, ...edits: ScheduleEdit[]) => {
    for (const e of edits) applyEdit(p, e, id);
    return p;
  };

  it("previews the tasks a cancelled class takes with it and the time it frees", () => {
    const { preview } = previewEdits(plan(), [{ kind: "cancel", eventId: "so-t", date: "2026-12-08", scope: "one" }], id);
    expect(preview.removed.map((x) => x.name)).toEqual(["Review ↻ Tue Dec 8"]);
    expect(preview.added).toEqual([]);
    expect(preview.hours).toBe(2);
  });

  it("a test in the slot: 1h, generates nothing, the rest of the slot is free", () => {
    const { after, preview } = previewEdits(plan(), [{ kind: "replace", eventId: "so-t", date: "2026-12-08", title: "SO test", category: "exam", start: "09:00", end: "10:00" }], id);
    expect(preview.removed.map((x) => x.name)).toEqual(["Review ↻ Tue Dec 8"]);
    expect(preview.hours).toBe(1);
    const day = scheduleDays(after, "2026-12-08", "2026-12-08")[0];
    expect(day.occurrences[0]).toMatchObject({ title: "SO test", status: "replaced", start: "09:00", end: "10:00" });
  });

  it("this and following: splits the weekday at the date and keeps the past as it was", () => {
    const p = apply(plan(), { kind: "time", eventId: "irm", date: "2026-12-17", start: "11:00", end: "13:00", scope: "following" });
    const irm = p.events.filter((e) => e.title === "IRM");
    expect(irm.map((e) => `${e.start} ${e.from ?? "-"} ${e.to ?? "-"}`)).toEqual(["09:00 - 2026-12-16", "11:00 2026-12-17 -"]);
    const days = scheduleDays(p, "2026-12-10", "2026-12-17");
    expect(days.flatMap((d) => d.occurrences.filter((o) => o.title === "IRM").map((o) => `${d.date} ${o.start}`))).toEqual(["2026-12-10 09:00", "2026-12-17 11:00"]);
  });

  it("cancel from a date on ends that weekday; a holiday shows on the day", () => {
    const p = apply(plan(), { kind: "cancel", eventId: "so-f", date: "2026-12-18", scope: "following" }, { kind: "holiday", from: "2026-12-08", to: "2026-12-08", categories: ["class"], label: "Inmaculada" });
    const days = scheduleDays(p, "2026-12-08", "2026-12-25");
    expect(days.find((d) => d.date === "2026-12-08")!.occurrences[0].status).toBe("holiday");
    expect(days.filter((d) => d.occurrences.some((o) => o.eventId === "so-f")).map((d) => d.date)).toEqual(["2026-12-11"]);
  });

  it("hours for a range, then one day back to normal", () => {
    const p = apply(plan(), { kind: "hours", from: "2026-12-14", to: "2026-12-18", hours: 0, label: "Trip" }, { kind: "normal-hours", date: "2026-12-16" });
    expect(p.capacity.exceptions.map((x) => `${x.from} ${x.to}`)).toEqual(["2026-12-14 2026-12-15", "2026-12-17 2026-12-18"]);
    const days = scheduleDays(p, "2026-12-14", "2026-12-17");
    expect(days.map((d) => d.hours)).toEqual([0, 0, 6, 0]);
  });

  it("markers with a reminder, and removing them", () => {
    const p = apply(plan(), { kind: "marker", date: "2027-01-20", title: "SO final", markerKind: "exam", remind: [7, 1] });
    expect(p.reminders[0]).toMatchObject({ on: p.markers[0].id, offsets: [7, 1] });
    apply(p, { kind: "remove-marker", id: p.markers[0].id });
    expect(p.markers).toEqual([]);
    expect(p.reminders).toEqual([]);
  });
});

describe("another day for one occurrence", () => {
  // IRM is on Thursdays (Dec 10); its prep is due the day before
  const apply = (p: PlanInput, ...edits: ScheduleEdit[]) => {
    for (const e of edits) applyEdit(p, e, id);
    return p;
  };
  const toWed: ScheduleEdit = { kind: "day", eventId: "irm", date: "2026-12-10", to: "2026-12-09" };

  it("typed in the command box: a weekday is the closest one to where it is", () => {
    expect(cmd("move IRM Thu to Fri")).toEqual([{ kind: "day", eventId: "irm", date: "2026-12-03", to: "2026-12-04" }]);
    expect(cmd("move IRM Thu to Wed")).toEqual([{ kind: "day", eventId: "irm", date: "2026-12-03", to: "2026-12-02" }]);
    expect(cmd("move IRM Dec 10 to Dec 14 10:00-12:00")).toEqual([{ kind: "day", eventId: "irm", date: "2026-12-10", to: "2026-12-14", start: "10:00", end: "12:00" }]);
    expect(cmd("move IRM Thu")).toMatch(/Say where it goes/);
    expect(cmd("move IRM Dec 9 to Dec 11")).toMatch(/doesn't happen on 2026-12-09/);
    // the one moved to Wednesday is found there
    expect(cmd("move IRM Dec 9 to Dec 14", apply(plan(), toWed))).toEqual([{ kind: "day", eventId: "irm", date: "2026-12-09", to: "2026-12-14" }]);
  });

  it("moves the time it takes and its tasks, which keep their ids", () => {
    const { after, preview } = previewEdits(plan(), [toWed], id);
    expect(preview).toEqual({ added: [], removed: [], hours: 0 });
    expect(after.eventChanges).toMatchObject([{ eventId: "irm", date: "2026-12-10", day: "2026-12-09" }]);
    const [wed, thu] = scheduleDays(after, "2026-12-09", "2026-12-10");
    expect(thu.occurrences.find((o) => o.eventId === "irm")).toMatchObject({ status: "cancelled", movedTo: "2026-12-09" });
    expect(wed.occurrences.find((o) => o.eventId === "irm")).toMatchObject({ status: "moved", movedFrom: "2026-12-10", start: "09:00", end: "11:00" });
    expect([wed.hours, thu.hours]).toEqual([4, 6]);
    const prep = generatedWork(after).find((w) => w.id.startsWith("irm@2026-12-10#"))!;
    expect(prep).toMatchObject({ deadline: "2026-12-08", name: "Prep ↻ Wed Dec 9" });
    // onto Friday, over the SO lab: both stay there (as with other hours), the overlap counted once
    expect(previewEdits(plan(), [{ ...toWed, to: "2026-12-11" }], id).preview.hours).toBe(2);
  });

  it("changes made on the new day go to its change; back to normal from either day", () => {
    // other hours there: this one only, still moved
    const p = apply(plan(), toWed, { kind: "time", eventId: "irm", date: "2026-12-09", start: "14:00", end: "16:00", scope: "following" });
    expect(p.events).toHaveLength(3);
    expect(p.eventChanges).toMatchObject([{ date: "2026-12-10", day: "2026-12-09", start: "14:00", end: "16:00" }]);
    apply(p, { kind: "time", eventId: "irm", date: "2026-12-09", start: "09:00", end: "11:00", scope: "one" });
    expect(p.eventChanges).toMatchObject([{ date: "2026-12-10", day: "2026-12-09" }]);
    expect(p.eventChanges[0].start).toBeUndefined();
    // on to Monday, then back to Thursday: as usual again
    apply(p, { kind: "day", eventId: "irm", date: "2026-12-09", to: "2026-12-14" });
    expect(p.eventChanges).toMatchObject([{ date: "2026-12-10", day: "2026-12-14" }]);
    apply(p, { kind: "day", eventId: "irm", date: "2026-12-14", to: "2026-12-10" });
    expect(p.eventChanges).toEqual([]);
    expect(apply(plan(), toWed, { kind: "restore", eventId: "irm", date: "2026-12-09" }).eventChanges).toEqual([]);
    // cancelled from the new day: gone from both
    const c = apply(plan(), toWed, { kind: "cancel", eventId: "irm", date: "2026-12-09", scope: "one" });
    expect(c.eventChanges).toMatchObject([{ date: "2026-12-10", cancel: true }]);
    expect(c.eventChanges[0].day).toBeUndefined();
    expect(scheduleDays(c, "2026-12-09", "2026-12-09")[0].occurrences.some((o) => o.eventId === "irm")).toBe(false);
  });

  it("not onto a day it already has, nor outside the plan", () => {
    const p = apply(plan(), toWed);
    expect(moveDayProblem(p, "irm", "2026-12-10", "2026-12-17")).toMatch(/already happens on Thu/);
    expect(moveDayProblem(p, "irm", "2026-12-17", "2026-12-09")).toMatch(/already moved to Wed/);
    expect(moveDayProblem(p, "irm", "2026-12-10", "2027-01-05")).toMatch(/outside the plan/);
    expect(moveDayProblem(p, "irm", "2026-12-09", "2026-12-10")).toBeNull();
    // refused edits change nothing
    apply(p, { kind: "day", eventId: "irm", date: "2026-12-17", to: "2026-12-09" });
    expect(p.eventChanges).toHaveLength(1);
  });
});
