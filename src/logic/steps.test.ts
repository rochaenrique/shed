import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { addBar, addStep, jumps, moveStep, placeStep, removeStep, rowMarksOf, setAgain, setMark, setStepMax, stepsNow, stepsToAsk, typedMarks, typedStep } from "./steps";

const D = "2026-12-07";
const task = (extra: Partial<Work> = {}): Work => ({ id: "r", name: "Review", color: "#888888", demand: { kind: "fixed", hours: 4 }, ...extra });
const plan = (...work: Work[]): PlanInput => ({ ...emptyPlan(D), work });
const ms = (h: number, m = 0) => new Date(2026, 11, 7, h, m).getTime();
const did = (n: number, at: number): LogEntry => ({ ...entry({ kind: "checkin", workId: "r", date: D, hours: 1, block: `s:${n}` }), id: `c${n}`, at });
const listed = () => {
  const w = task();
  for (const t of ["Slides 0/40", "Exercises", "Summary"]) addStep(w, typedStep(t)!, D);
  return w;
};

describe("the checklist, as it's edited", () => {
  it("reads a bar or an item from what's typed", () => {
    expect(typedStep(" Slides 0/40 ")).toEqual({ name: "Slides", max: 40 });
    expect(typedStep("pages x120")).toEqual({ name: "pages", max: 120 });
    expect(typedStep("Exercise 3")).toEqual({ name: "Exercise 3" });
    expect(typedStep("  ")).toBeNull();
  });
  it("a bar in one press: what the length counts, once; else out of 100", () => {
    const w = task({ demand: { kind: "derived", items: [{ id: "i0", label: "slides", units: 40, hoursPerUnit: 0.05 }], difficulty: 1, volume: 1 } });
    addBar(w, D);
    addBar(w, D);
    expect(w.steps!.items).toEqual([{ id: "slides", name: "slides", max: 40, counted: true }, { id: "item", name: "", max: 100 }]);
    setStepMax(w, "slides", 30);
    expect(w.steps!.items[0]).toEqual({ id: "slides", name: "slides", max: 30 });
  });
  it("moves, removes and says when it starts again; the last item gone, the list is", () => {
    const w = listed();
    moveStep(w, "summary", -1);
    expect(w.steps!.items.map((s) => s.id)).toEqual(["slides", "summary", "exercises"]);
    placeStep(w, "exercises", "slides");
    expect(w.steps!.items.map((s) => s.id)).toEqual(["exercises", "slides", "summary"]);
    placeStep(w, "exercises", "summary");
    expect(w.steps!.items.map((s) => s.id)).toEqual(["slides", "summary", "exercises"]);
    setAgain(w, false);
    expect(w.steps!.again).toBe(false);
    setAgain(w, true);
    expect("again" in w.steps!).toBe(false);
    for (const id of ["slides", "summary", "exercises"]) removeStep(w, id);
    expect(w.steps).toBeUndefined();
  });
});

describe("saying how far it is", () => {
  const s = (log: LogEntry[] = []) => stepsNow([listed()], log, "r")!;
  const at30 = setMark("r", { id: "slides", max: 40 }, 30, D);
  const says = (text: string, log: LogEntry[] = []) => {
    const r = typedMarks(s(log), text);
    return typeof r === "string" ? "no" : r.map((x) => `${x.step.id}=${x.value}`).join();
  };
  it.each([
    ["30", "slides=30"],
    ["30/40", "slides=30"],
    ["50%", "slides=20"],
    ["99", "slides=40"],
    ["slides 12", "slides=12"],
    ["sum", "summary=1"],
    ["Exercises", "exercises=1"],
    ["all", "slides=40,exercises=1,summary=1"],
    ["", "slides=1"],
    ["chapter", "no"],
  ])("%s", (text, out) => expect(says(text)).toBe(out));
  it("+5 and -5 go from where it is", () => expect([says("+5", at30), says("-5", at30)]).toEqual(["slides=35", "slides=25"]));
  it("offers jumps that fit the bar", () => expect([jumps(4), jumps(40), jumps(100)]).toEqual([[1], [1, 5, 10], [5, 10, 25]]));
});

describe("the line after a check-in", () => {
  const p = plan(listed());
  it("asks for ten minutes, about the last one, and not once it's dropped", () => {
    const log = [did(1, ms(10))];
    expect(stepsToAsk(p, log, D, 10 * 60 + 5, null)).toMatchObject({ id: "c1", workId: "r", name: "Review" });
    expect(stepsToAsk(p, log, D, 10 * 60 + 11, null)).toBeNull();
    expect(stepsToAsk(p, log, D, 10 * 60 + 5, "c1")).toBeNull();
    expect(stepsToAsk(plan(task()), log, D, 10 * 60 + 5, null)).toBeNull();
    expect(stepsToAsk(p, [...log, entry({ kind: "done", workId: "r", date: D })], D, 605, null)).toBeNull();
  });
  it("asks three times in a row, then no more until something is marked", () => {
    const log = [1, 2, 3].map((n) => did(n, ms(9 + n)));
    expect(stepsToAsk(p, log, D, 12 * 60 + 1, null)).not.toBeNull();
    const four = [...log, did(4, ms(13))];
    expect(stepsToAsk(p, four, D, 13 * 60 + 1, null)).toBeNull();
    const marked = { ...setMark("r", { id: "slides", max: 40 }, 5, D)[0], at: ms(13, 1) };
    expect(stepsToAsk(p, [...four, marked, did(5, ms(14))], D, 14 * 60 + 1, null)).not.toBeNull();
  });
});

describe("on rows", () => {
  it("says the time done and what's marked; nothing when there is neither", () => {
    const log = [did(1, ms(10)), ...setMark("r", { id: "slides", max: 40 }, 30, D)];
    expect(rowMarksOf(plan(listed()), null, log)("r")).toEqual({ color: "#888888", time: 0.25, ring: { part: 0.25, stale: false }, says: "time 25% · marked 25%" });
    expect(rowMarksOf(plan(task()), null, [])("r")).toBeNull();
    expect(rowMarksOf(plan(task()), null, [did(1, ms(10))])("r")).toMatchObject({ ring: null, says: "time 25%" });
    expect(rowMarksOf(plan(task({ noLength: true })), null, [did(1, ms(10))])("r")).toBeNull();
  });
});
