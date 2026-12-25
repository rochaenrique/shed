import { describe, expect, it } from "vitest";
import { findEvents, hitRef, type EventPlan } from "./event-query";
import { refDate } from "./date-ref";
import { monthWeek } from "./date-span";
import { parseQuery } from "./task-query";
import { matches, type TaskRow } from "./task-rows";
import type { CalendarEvent } from "./schema";

const TODAY = "2026-12-21"; // Monday

const exam = (id: string, title: string, date: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title, category: "exam", start: "09:00", end: "11:00", date, ...extra });

const plan: EventPlan = {
  horizon: { start: "2026-12-01", end: "2027-03-31" },
  work: [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "so1", parent: "so", name: "Study", color: "#111111", demand: { kind: "fixed", hours: 2 } },
  ],
  events: [
    exam("alg", "Algebra", "2027-01-08"),
    exam("so-ex", "Operating systems", "2027-01-12", { projectId: "so" }),
    exam("net", "Networks", "2027-01-19"),
    exam("irm", "IRM", "2027-02-02"),
    { id: "lab", title: "Lab", category: "class", start: "16:00", end: "18:00", weekdays: [2] },
  ],
  eventChanges: [
    { id: "c1", eventId: "lab", date: "2027-01-13", cancel: true },
    { id: "c2", eventId: "lab", date: "2027-01-20", day: "2027-01-22" },
  ],
  holidays: [{ id: "h", from: "2026-12-23", to: "2027-01-06", categories: ["class"], label: "Christmas" }],
  markers: [{ id: "m", date: "2027-01-25", title: "Grades out", kind: "other" }],
  places: [{ name: "Madrid", home: true }],
  routines: [{ id: "br", name: "Brazil", place: "Brazil" }],
  ranges: [{ id: "r", routine: "br", from: "2026-12-22", to: "2027-01-10" }],
};

const titles = (q: string, today = TODAY) => findEvents(q, plan, today).hits.map((h) => `${h.title} ${h.date}`);

describe("event search", () => {
  it("first, second, last and next by category", () => {
    expect(titles("first exam")).toEqual(["Algebra 2027-01-08"]);
    expect(titles("next exam")).toEqual(["Algebra 2027-01-08"]);
    expect(titles("second exam")).toEqual(["Operating systems 2027-01-12"]);
    expect(titles("3rd exam")).toEqual(["Networks 2027-01-19"]);
    expect(titles("last exam")).toEqual(["IRM 2027-02-02"]);
    expect(titles("first exam in january")).toEqual(["Algebra 2027-01-08"]);
    expect(titles("last exam in january")).toEqual(["Networks 2027-01-19"]);
    expect(titles("ninth exam")).toEqual([]);
  });

  it("months, weeks of a month and ranges of days", () => {
    expect(titles("exams in january")).toHaveLength(3);
    expect(monthWeek(2027, 0, 1)).toBe("2027-01-04");
    expect(monthWeek(2027, 0, -1)).toBe("2027-01-25");
    expect(titles("exams in the second week of January")).toEqual(["Operating systems 2027-01-12"]);
    expect(titles("exams in the second/third week of January")).toEqual(["Operating systems 2027-01-12", "Networks 2027-01-19"]);
    expect(titles("exams week 3 of jan")).toEqual(["Networks 2027-01-19"]);
    expect(titles("exams jan 5-12")).toEqual(["Algebra 2027-01-08", "Operating systems 2027-01-12"]);
    expect(titles("exams jan 5–12")).toHaveLength(2);
    expect(titles("exams from jan 12 to feb 2")).toHaveLength(3);
    expect(titles("exams 8-12 january")).toHaveLength(2);
    expect(titles("exams this week")).toEqual([]);
    expect(titles("exams next month")).toHaveLength(3);
    expect(findEvents("exams week 2 of january", plan, TODAY).query.chips.map((c) => c.label)).toContain("week 2 of January (Jan 11–17)");
  });

  it("after and before what the plan names, and once I return", () => {
    expect(titles("exams once I return")).toEqual(["Operating systems 2027-01-12", "Networks 2027-01-19", "IRM 2027-02-02"]);
    expect(titles("first exam after I get back from Brazil")).toEqual(["Operating systems 2027-01-12"]);
    expect(titles("exams after Brazil")).toHaveLength(3);
    expect(titles("exams before Brazil")).toEqual([]);
    expect(titles("exams after Algebra")).toHaveLength(3);
    expect(titles("exams before Networks")).toEqual(["Algebra 2027-01-08", "Operating systems 2027-01-12"]);
    expect(titles("exams after the day before Algebra")).toHaveLength(4);
    expect(titles("exams the day before Operating systems")).toEqual([]);
    expect(titles("exams before Grades out")).toHaveLength(3);
    expect(findEvents("exams before Nothing", plan, TODAY).query.error).toMatch(/Nothing/);
    expect(titles("exams before Nothing")).toEqual([]);
    // no trip to return from: say so, about the whole phrase
    const home = { ...plan, ranges: [] };
    expect(findEvents("exams once I return", home, TODAY).query.error).toMatch(/No trip found/);
  });

  it("a year: in 2027, or bare after a category; after another word it is a name", () => {
    expect(titles("exam in 2027")).toHaveLength(4);
    expect(titles("exams 2027")).toHaveLength(4);
    expect(titles("last exam 2027")).toEqual(["IRM 2027-02-02"]);
    expect(titles("exams before 2027")).toEqual([]);
    expect(titles("class 2026")).toHaveLength(5);
    expect(titles("markers 2027")).toEqual(["Grades out 2027-01-25"]);
    // outside the plan: nothing, and it says which dates were asked
    const { query, hits } = findEvents("exam in 2028", plan, TODAY);
    expect(hits).toEqual([]);
    expect(query).toMatchObject({ from: "2028-01-01", to: "2028-12-31", words: [] });
    expect(query.chips.map((c) => c.label)).toEqual(["exam", "2028"]);
    const named = { ...plan, markers: [...plan.markers, { id: "r", date: "2027-02-10", title: "Report 2028", kind: "other" as const }, { id: "x", date: "2027-02-11", title: "Exam 2028 opens", kind: "other" as const }] };
    expect(findEvents("Report 2028", named, TODAY).hits.map((h) => h.id)).toEqual(["r"]);
    expect(findEvents("Exam 2028", named, TODAY).hits.map((h) => h.id)).toEqual(["x"]);
  });

  it("project, words, markers and left-out words", () => {
    expect(titles("#SO")).toEqual(["Operating systems 2027-01-12"]);
    expect(titles("exams -Networks in january")).toHaveLength(2);
    expect(titles("algeb")).toEqual(["Algebra 2027-01-08"]);
    expect(titles("markers")).toEqual(["Grades out 2027-01-25"]);
    expect(findEvents("lunch", plan, TODAY).query.structured).toBe(false);
  });

  it("shows changes and holidays as they are, and picks skip what doesn't happen", () => {
    const labs = findEvents("class before jan 28", plan, TODAY).hits.map((h) => [h.date, h.note]);
    expect(labs).toEqual([
      ["2026-12-23", "off: Christmas"],
      ["2026-12-30", "off: Christmas"],
      ["2027-01-06", "off: Christmas"],
      ["2027-01-13", "cancelled"],
      ["2027-01-22", "moved from Jan 20"],
      ["2027-01-27", undefined],
    ]);
    expect(titles("first class")).toEqual(["Lab 2027-01-22"]);
    // only the origin asked: it says where it went
    expect(findEvents("class jan 20", plan, TODAY).hits[0].note).toBe("moved to Jan 22");
  });

  it("a task-only word matches no event", () => {
    expect(titles("overdue exam")).toEqual([]);
    expect(findEvents("due next week", plan, TODAY).query.applies).toBe(false);
  });

  it("gives a date reference to follow the pick", () => {
    const [h] = findEvents("class jan 27", plan, TODAY).hits;
    expect(hitRef(h, plan)).toEqual({ kind: "event", id: "lab", on: "2027-01-27" });
    const [one] = findEvents("first exam", plan, TODAY).hits;
    expect(hitRef(one, plan)).toEqual({ kind: "event", id: "alg" });
    expect(refDate(plan, hitRef(h, plan), TODAY)).toMatchObject({ date: "2027-01-27" });
  });

  it("stays quick over two years", () => {
    const long = { ...plan, horizon: { start: "2026-12-01", end: "2028-12-31" } };
    const t = performance.now();
    for (let i = 0; i < 20; i++) findEvents("events", long, TODAY);
    expect((performance.now() - t) / 20).toBeLessThan(150);
    expect(findEvents("class", long, TODAY, { limit: 8 })).toMatchObject({ more: true });
  });
});

describe("the same dates in the task search", () => {
  const row = (name: string, deadline: string): TaskRow => ({
    w: { id: name, name, color: "#111111", demand: { kind: "fixed", hours: 1 } },
    project: null,
    status: "next",
    done: false,
    deadline,
    overdue: false,
    left: 1,
    today: 0,
    shortfall: 0,
    next: null,
    toPick: false,
    path: [],
  });
  const rows = [row("A", "2027-01-05"), row("B", "2027-01-08"), row("C", "2027-01-15")];
  const find = (q: string) => rows.filter((r) => matches(r, q, "words", TODAY, plan)).map((r) => r.w.name);

  it("a year and relative dates, and names that hold those words", () => {
    const at = [...rows, row("Report 2028", "2026-12-23"), row("Trip in 2028", "2026-12-23"), row("Call next friday", "2026-12-23"), row("D", "2028-05-01"), row("E", "2027-01-01")];
    const names = (q: string) => at.filter((r) => matches(r, q, "words", TODAY, plan)).map((r) => r.w.name);
    expect(names("Report 2028")).toEqual(["Report 2028"]);
    expect(names("Trip in 2028")).toEqual(["Trip in 2028"]);
    expect(names("in 2028")).toEqual(["Trip in 2028", "D"]);
    expect(names("due in 2028")).toEqual(["D"]);
    expect(names("due next friday")).toEqual(["E"]);
    expect(names("next friday")).toEqual(["Call next friday", "E"]);
    expect(names("due in 2 days")).toEqual(["Report 2028", "Trip in 2028", "Call next friday"]);
  });

  it("after, before, the day before, months and weeks", () => {
    expect(find("after Algebra")).toEqual(["C"]);
    expect(find("before Algebra")).toEqual(["A"]);
    expect(find("by Algebra")).toEqual(["A", "B"]);
    expect(find("due the day before Operating systems")).toEqual([]);
    expect(find("due the day before Algebra + 1 day")).toEqual(["B"]);
    expect(find("after Brazil")).toEqual(["C"]);
    expect(find("january")).toEqual(["A", "B", "C"]);
    expect(find("due week 2 of january")).toEqual(["C"]);
    expect(parseQuery("after Algebra", TODAY, "words", plan).chips[0].label).toBe("after Algebra (from Jan 9) (due or planned)");
  });
});
