import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import type { PlanInput, Work } from "./schema";
import { fieldProblem, fieldText, readField, typedField, type TaskField } from "./task-fields";

const TODAY = "2027-01-13"; // Wednesday
function plan(): PlanInput {
  const p = emptyPlan(TODAY);
  p.markers = [{ id: "m", title: "Exam", kind: "exam", date: "2027-01-20" }];
  p.work = [
    { id: "g", name: "Thesis", color: "#fff", demand: { kind: "fixed", hours: 0 } },
    { id: "a", name: "Essay", color: "#fff", parent: "g", demand: { kind: "fixed", hours: 4, min: 2 } },
    { id: "r", name: "Gym", color: "#fff", demand: { kind: "rate", hours: 3, per: "week" } },
    { id: "s", name: "Reading", color: "#fff", demand: { kind: "share", weight: 1 } },
    { id: "n", name: "Pills", color: "#fff", reminder: {}, demand: { kind: "fixed", hours: 0 } },
  ];
  return p;
}
const set = (field: TaskField, text: string, id = "a") => {
  const p = plan();
  const w = p.work.find((x) => x.id === id)!;
  const r = readField(field, text, { input: p, today: TODAY }, id);
  if (!r.ok) return r.error;
  r.apply(w);
  return w;
};

describe("a task's fields, typed", () => {
  it("reads a day, or what it follows", () => {
    expect(set("deadline", "fri")).toMatchObject({ deadline: "2027-01-15" });
    expect(set("deadline", "the day before Exam")).toMatchObject({ deadline: "2027-01-19", deadlineRef: { days: -1 } });
    expect(set("start", "Jan 18")).toMatchObject({ start: "2027-01-18" });
    expect(set("deadline", "blah")).toEqual(expect.any(String));
  });
  it("reads a length, keeping a range's floor and a rate's week", () => {
    expect(set("length", "2h30")).toMatchObject({ demand: { kind: "fixed", hours: 2.5, min: 2 } });
    expect(set("length", "30m * 5")).toMatchObject({ demand: { hours: 2.5 } });
    expect(set("length", "2h", "r")).toMatchObject({ demand: { kind: "rate", hours: 2, per: "week" } });
    expect(set("length", "5m")).toMatch(/at least 15m/);
    expect(set("length", "none")).toMatch(/needs a length/);
  });
  it("reads priority, time of day and session rules; none takes them away", () => {
    expect(set("priority", "2")).toMatchObject({ priority: 2 });
    expect(set("priority", "7")).toMatch(/0.2 to 3/);
    expect(set("when", "18-22")).toMatchObject({ when: "18:00-22:00" });
    expect(set("when", "Morning")).toMatchObject({ when: "morning" });
    expect(set("minSession", "45m")).toMatchObject({ minSession: 0.75 });
    expect(set("maxPerDay", "2h")).toMatchObject({ maxPerDay: 2 });
    expect(set("maxPerDay", "24h")).not.toHaveProperty("maxPerDay");
    const w: Work = { ...plan().work[1], priority: 2, deadline: "2027-01-15" };
    for (const f of ["priority", "deadline"] as const) {
      const r = readField(f, "none", { input: plan(), today: TODAY });
      expect(r).toMatchObject({ ok: true, said: null });
      if (r.ok) r.apply(w);
      expect(w).not.toHaveProperty(f);
    }
  });
  it("says why a task can't have a field", () => {
    const { work } = plan();
    const why = (f: TaskField, id: string) => fieldProblem(f, work.find((x) => x.id === id)!, work);
    expect(why("length", "g")).toMatch(/parts/);
    expect(why("length", "s")).toMatch(/no single length/);
    expect(why("priority", "g")).toBeNull();
    expect(why("deadline", "n")).toMatch(/reminder/);
    expect(why("length", "a")).toBeNull();
  });
  it("knows which field a line is about: by its word, or by its shape", () => {
    expect(typedField("due fri")).toEqual({ field: "deadline", value: "fri" });
    expect(typedField("priority 3")).toEqual({ field: "priority", value: "3" });
    expect(typedField("max per day 2h")).toEqual({ field: "maxPerDay", value: "2h" });
    expect(typedField("min 30m")).toEqual({ field: "minSession", value: "30m" });
    expect(typedField("time of day evening")).toEqual({ field: "when", value: "evening" });
    expect(typedField("18-22")).toEqual({ field: "when", value: "18-22" });
    for (const t of ["2h", "1h30", "90 min"]) expect(typedField(t)).toEqual({ field: "length", value: t });
    for (const t of ["fri", "2", "delete", "status", "Exam"]) expect(typedField(t)).toBeNull();
  });
  it("writes a value back as it could be typed", () => {
    const [, a] = plan().work;
    expect([fieldText("length", a), fieldText("priority", a), fieldText("maxPerDay", { ...a, maxPerDay: 1.5 })]).toEqual(["4h", "", "1h30"]);
  });
});
