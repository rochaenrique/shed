import { describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { resolveDateRefs } from "@/core/date-ref";
import type { PlanInput } from "@/core/schema";
import { examDialog, examOf, examToSay, linkedWork, linkWork, runExamCommand, setNeedsNone, unlinkWork, workChoices } from "./exam-work";

const TODAY = "2027-01-11";
const plan = (): PlanInput => {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2027-03-01";
  const w = (id: string, name: string, more = {}) => ({ id, name, color: "#fff", demand: { kind: "fixed", hours: 2 }, ...more });
  p.work = [w("so", "SO"), w("notes", "Notes", { parent: "so" }), w("other", "Essay", { deadline: "2027-01-15" })] as PlanInput["work"];
  p.markers = [
    { id: "past", date: "2027-01-11", title: "Today's", kind: "exam" },
    { id: "m", date: "2027-02-01", title: "Calculus final", kind: "exam" },
    { id: "d", date: "2027-01-20", title: "Grades", kind: "other" },
  ];
  p.events = [{ id: "e", title: "SO final", category: "exam", date: "2027-01-20", start: "10:00", end: "12:00", projectId: "so" }];
  return p;
};

describe("exams with no work linked", () => {
  it("the next one is said, until work is linked to it; then the one after", () => {
    const p = plan();
    expect(examToSay(p, TODAY)).toMatchObject({ exam: { id: "e" }, more: 1, says: "SO final is in 9 days (Jan 20), with no work linked to it." });
    linkWork(p, examOf(p, { kind: "event", id: "e" }, TODAY)!, "notes");
    expect(linkedWork(p, { kind: "event", id: "e" })).toEqual([{ id: "notes", name: "Notes" }]);
    expect(examToSay(p, TODAY)).toMatchObject({ exam: { id: "m" }, more: 0 });
  });

  it("linked work is due the day before, moves with the exam, and keeps its date when unlinked", () => {
    const p = plan();
    linkWork(p, examOf(p, { kind: "event", id: "e" }, TODAY)!, "other");
    p.events[0].date = "2027-01-25";
    const moved = resolveDateRefs(p, TODAY).input;
    expect(moved.work.find((w) => w.id === "other")!.deadline).toBe("2027-01-24");
    unlinkWork(moved, "other");
    expect(linkedWork(moved, { kind: "event", id: "e" })).toEqual([]);
    expect(moved.work.find((w) => w.id === "other")).toMatchObject({ deadline: "2027-01-24" });
  });

  it("work in its project that is due by it counts; another project's doesn't", () => {
    const p = plan();
    expect(examToSay(p, TODAY)!.exam.id).toBe("e");
    p.work[1].deadline = "2027-01-18";
    expect(examToSay(p, TODAY)!.exam.id).toBe("m");
  });

  it("one that needs none isn't said again; linking work to it forgets that", () => {
    const p = plan();
    setNeedsNone(p, "e", true);
    expect(examToSay(p, TODAY)!.exam.id).toBe("m");
    linkWork(p, examOf(p, { kind: "event", id: "e" }, TODAY)!, "notes");
    expect(p.noExamWork).toBeUndefined();
  });

  it("the choices have its project's tasks first, without the ones linked", () => {
    const p = plan();
    const exam = examOf(p, { kind: "event", id: "e" }, TODAY)!;
    const { rows, group } = workChoices(p, null, [], exam, TODAY);
    expect(rows.map((r) => [r.w.name, group(r)])).toEqual([["Notes", "In SO"], ["Essay", "No project"]]);
    linkWork(p, exam, "notes");
    expect(workChoices(p, null, [], exam, TODAY).rows.map((r) => r.w.name)).toEqual(["Essay"]);
  });

  it("the commands act on the next one with nothing linked, and say so when there is none", () => {
    const p = plan();
    const say = vi.fn();
    const update = (m: (d: PlanInput) => void) => m(p);
    runExamCommand("exam-link", { inputs: p, update, say }, TODAY);
    expect(examDialog.get()).toEqual({ kind: "event", id: "e" });
    examDialog.open(null);
    runExamCommand("exam-none", { inputs: p, update, say }, TODAY);
    runExamCommand("exam-none", { inputs: p, update, say }, TODAY);
    expect(p.noExamWork).toEqual(["e", "m"]);
    runExamCommand("exam-none", { inputs: p, update, say }, TODAY);
    expect(say).toHaveBeenLastCalledWith("Every exam ahead has work linked, or needs none.");
  });
});
