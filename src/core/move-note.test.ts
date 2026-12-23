import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { moveNote } from "./move-note";
import { moveToProject } from "./projects";
import type { PlanInput, Work } from "./schema";
import { placeWorkSet } from "./work";

const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...extra });
const g = (id: string, name: string, extra: Partial<Work> = {}) => w(id, { name, demand: { kind: "fixed", hours: 0 }, ...extra });
const series = (project: string, place: string) => ({ id: project, project, place, rules: [] });

// Chores is at Home, Physics at Uni; Errands says no place
const plan = (...tasks: Work[]): PlanInput => ({
  ...emptyPlan("2026-12-21"),
  places: [{ name: "Home", home: true }, { name: "Uni" }, { name: "Library" }],
  series: [series("Chores", "Home"), series("Physics", "Uni")],
  work: [g("c", "Chores"), g("p", "Physics"), g("e", "Errands"), g("m", "Mornings", { when: "morning" }), ...tasks],
});
const move = (before: PlanInput, ids: string[], parent: string | undefined) => moveNote(before, { ...before, work: placeWorkSet(before.work, ids, parent) });

describe("what a move leaves at odds (moveNote)", () => {
  it("a task with its own place, into a project at another one", () => {
    const p = plan(w("t", { places: ["library"] }));
    expect(move(p, ["t"], "c")).toBe("Moved to Chores. It keeps its own place, Library; Chores is at Home.");
    // the project select's own way of moving says the same
    const d = structuredClone(p);
    moveToProject(d, "t", "c");
    expect(moveNote(p, d)).toBe("Moved to Chores. It keeps its own place, Library; Chores is at Home.");
  });

  it("nothing to say when nothing is at odds", () => {
    // the project's own place, one of several, no place, a project with no place, out of every project
    expect(move(plan(w("t", { places: ["Home"] })), ["t"], "c")).toBeNull();
    expect(move(plan(w("t", { places: ["Library", "Home"] })), ["t"], "c")).toBeNull();
    expect(move(plan(w("t")), ["t"], "c")).toBeNull();
    expect(move(plan(w("t", { places: ["Library"] })), ["t"], "e")).toBeNull();
    expect(move(plan(w("t", { places: ["Library"], parent: "c" })), ["t"], undefined)).toBeNull();
  });

  it("nor when it stays in its project, was only edited, or is new", () => {
    const p = plan(g("sub", "Kitchen", { parent: "c" }), w("t", { places: ["Library"], parent: "c" }));
    expect(move(p, ["t"], "sub")).toBeNull();
    expect(moveNote(p, { ...p, work: p.work.map((x) => (x.id === "t" ? { ...x, places: ["Uni"] } : x)) })).toBeNull();
    expect(moveNote(plan(), plan(w("t", { places: ["Library"], parent: "c" })))).toBeNull();
  });

  it("a task at a set time with no place of its own goes where the project is, and that's said", () => {
    const p = plan(w("t", { setTime: { date: "2026-12-24", start: "18:00" } }));
    expect(move(p, ["t"], "p")).toBe("Moved to Physics. It keeps its own time, Thu Dec 24 18:00, and is now at Uni, as Physics is.");
    // already there: nothing changes for it
    expect(move(plan(w("t", { parent: "q", setTime: { date: "2026-12-24", start: "18:00" } }), g("q", "Physics")), ["t"], "p")).toBeNull();
  });

  it("a time of day of its own against the project's, when they don't meet", () => {
    expect(move(plan(w("t", { when: "evening" })), ["t"], "m")).toBe("Moved to Mornings. It keeps its own time of day, evening; Mornings is planned in the morning.");
    expect(move(plan(w("t", { when: "08:00-20:00" })), ["t"], "m")).toBeNull();
    expect(move(plan(w("t", { setTime: { date: "2026-12-24", start: "18:00" } })), ["t"], "m")).toBe("Moved to Mornings. It keeps its own time, Thu Dec 24 18:00; Mornings is planned in the morning.");
  });

  it("the days it may be planned on, by where you are", () => {
    const p = plan(g("h", "House", { where: ["home"] }), w("t", { where: ["Madrid"] }), w("u", { where: ["Home", "Madrid"] }));
    expect(move(p, ["t"], "h")).toBe("Moved to House. It keeps its own days, at Madrid; House is planned on days at home.");
    expect(move(p, ["u"], "h")).toBeNull();
  });

  it("by id: twins, a part that moved with its group, and several at once", () => {
    // two projects with one name and a task named like another
    const p = plan(w("t1", { name: "Read", places: ["Library"], parent: "e" }), w("t2", { name: "Read", parent: "e" }));
    expect(move(p, ["t2"], "c")).toBeNull();
    expect(move(p, ["t1"], "c")).toContain("It keeps its own place, Library");
    expect(move(p, ["t1", "t2"], "c")).toBe("Moved 2 tasks to Chores. “Read” keeps its own place, Library; Chores is at Home.");
    const parts = plan(g("G", "Report"), w("a", { name: "Draft", places: ["Library"], parent: "G" }));
    expect(move(parts, ["G"], "c")).toBe("Moved to Chores. “Draft” keeps its own place, Library; Chores is at Home.");
    const many = plan(w("a", { places: ["Library"] }), w("b", { places: ["Uni"] }), w("d"));
    expect(move(many, ["a", "b", "d"], "c")).toBe("Moved 3 tasks to Chores. 2 of them keep a place or time of their own; Chores is at Home.");
  });
});
