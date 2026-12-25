import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { readFieldRef } from "./date-ref";
import { refChoices, type ChoiceContext } from "./ref-choices";
import type { PlanInput, Work } from "./schema";

const TODAY = "2026-12-08"; // a Tuesday
const task = (id: string, name: string, extra: Partial<Work> = {}): Work => ({ id, name, color: "#60a5fa", demand: { kind: "fixed", hours: 2 }, ...extra });
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2027-01-31";
  p.markers = [
    { id: "calc", date: "2026-12-20", title: "Calculus exam", kind: "exam" },
    { id: "party", date: "2026-12-12", title: "Party", kind: "other" },
    { id: "gone", date: "2026-12-01", title: "Old exam", kind: "exam" },
  ];
  p.events = [
    { id: "lab", title: "Lab", category: "class", start: "14:00", end: "16:00", weekdays: [1] },
    { id: "phys", title: "Physics final", category: "exam", start: "18:00", end: "20:00", date: "2026-12-18" },
    { id: "chem", title: "Chemistry seminar", category: "", start: "10:00", end: "11:00", date: "2027-01-08", projectId: "c" },
  ];
  p.work = [
    task("c", "Chemistry", { demand: { kind: "fixed", hours: 0 } }),
    task("notes", "Notes", { parent: "c" }),
    task("essay", "Essay", { deadline: "2026-12-30" }),
    task("review", "Review", { deadline: "2026-12-29", deadlineRef: { kind: "task", id: "essay", days: -1 } }),
    task("some", "Someday"),
  ];
  patch(p);
  return p;
}
const ask = (text: string, extra: Partial<ChoiceContext> = {}, limit?: number) => refChoices(text, { input: plan(), today: TODAY, field: "deadline", ...extra }, limit);
const names = (text: string, extra: Partial<ChoiceContext> = {}) => ask(text, extra).list.map((c) => c.name);

describe("names to pick for a deadline or start", () => {
  it("lists a name by its start, with its date and the day it would give", () => {
    expect(ask("the day before cal").list).toEqual([
      { kind: "marker", id: "calc", name: "Calculus exam", what: "exam", at: "2026-12-20", ref: { kind: "marker", id: "calc", days: -1 }, date: "2026-12-19", text: "the day before Calculus exam" },
    ]);
  });

  it("matches any word of the name", () => {
    expect(names("the day before final")).toEqual(["Physics final"]);
    expect(names("final phy")).toEqual(["Physics final"]);
    expect(names("before xam")).toEqual([]);
  });

  it("lists what comes next before any letter: exams first, then by date, what repeats and tasks last", () => {
    for (const t of ["", "the day before ", "the day before", "2 days before"]) expect(names(t).slice(0, 4)).toEqual(["Physics final", "Calculus exam", "Party", "Chemistry seminar"]);
    expect(names("")).not.toContain("Old exam");
    expect(names("")).not.toContain("Someday");
    // by name, what is past is there, last
    expect(names("exam")).toEqual(["Calculus exam", "Old exam"]);
  });

  it("puts the task's own project on top", () => {
    expect(names("the day before", { ids: ["notes"] })[0]).toBe("Chemistry seminar");
  });

  it("gives an event's start as the time, and only names the occurrence of one that repeats", () => {
    expect(ask("lab").list[0]).toMatchObject({ ref: { kind: "event", id: "lab", on: "2026-12-08" }, date: "2026-12-08", time: "14:00" });
    // the day before today's Lab is past: the next one's
    const next = ask("the day before next lab").list[0];
    expect(next).toMatchObject({ ref: { kind: "event", id: "lab", on: "2026-12-15", days: -1 }, date: "2026-12-14", text: "the day before next Lab" });
    expect(next.time).toBeUndefined();
    // a start is a day
    expect(ask("lab", { field: "start" }).list[0].time).toBeUndefined();
  });

  it("lists a class replaced by an exam under the exam's name, with the exams", () => {
    const input = plan((p) => p.eventChanges.push({ id: "m", eventId: "lab", date: "2026-12-15", title: "Lab midterm", category: "exam", start: "09:00" }));
    const row = { name: "Lab midterm", what: "exam", ref: { kind: "event", id: "lab", on: "2026-12-15", days: -1 }, date: "2026-12-14", text: "the day before Lab on 2026-12-15" };
    expect(names("the day before", { input }).slice(0, 2)).toEqual(["Lab midterm", "Physics final"]);
    expect(ask("the day before midterm", { input }).list).toMatchObject([row]);
    // the name Tab fills in reads as that occurrence
    expect(readFieldRef(row.text, { input, today: TODAY, due: true })).toMatchObject({ ok: true, ref: row.ref, date: row.date });
    // the plain one is still there while it is another day, and isn't listed twice when it is the same
    expect(ask("lab", { input }).list.map((c) => c.date)).toEqual(["2026-12-15", "2026-12-08"]);
    expect(ask("lab", { input, today: "2026-12-09" }).list).toMatchObject([{ name: "Lab midterm", time: "09:00" }]);
  });

  it("keeps an occurrence moved to another day, by its usual day", () => {
    const input = plan((p) => p.eventChanges.push({ id: "mv", eventId: "lab", date: "2026-12-08", day: "2026-12-10" }));
    expect(ask("lab", { input }).list).toMatchObject([{ at: "2026-12-10", date: "2026-12-10", ref: { kind: "event", id: "lab", on: "2026-12-08" } }]);
  });

  it("leaves out the task itself, what has no date, and what would make a circle", () => {
    expect(names("rev", { ids: ["essay"] })).toEqual([]);
    expect(names("rev", { ids: ["notes"] })).toEqual(["Review"]);
    expect(names("rev", { ids: ["notes", "essay"] })).toEqual([]);
    expect(names("essay", { ids: ["essay"] })).toEqual([]);
    expect(names("some")).toEqual([]);
  });

  it("says when nothing has the name, but not for a day or a sum being typed", () => {
    expect(ask("the day before zebra")).toEqual({ list: [], none: "zebra" });
    expect(ask("fri").none).toBeUndefined();
    expect(ask("Physics final + 1 week")).toEqual({ list: [] });
  });
});
