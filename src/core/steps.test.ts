import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry, type LogEntry } from "./log";
import type { Steps, Work } from "./schema";
import { mark, newStepId, readSteps, startsAgain, stepsNow, stepsText } from "./steps";
import { formatHours, parseHours, parseWorkText, workToText } from "./text-format";
import { prepareModel } from "./schedule";

const D = "2026-12-07";
let clock = 1;
const at = (e: LogEntry): LogEntry => ({ ...e, id: `e${clock}`, at: clock++ });
const list: Steps = { items: [{ id: "slides", name: "Slides", max: 40 }, { id: "ex", name: "Exercises" }] };
const task = (extra: Partial<Work> = {}): Work => ({ id: "r", name: "Review", color: "#888888", demand: { kind: "fixed", hours: 4 }, steps: structuredClone(list), ...extra });
const put = (step: string, value: number, id = "r") => at(mark(id, { id: step, max: 40 }, value, D));
const worked = (id = "r", block = "10:00") => at(entry({ kind: "checkin", workId: id, date: D, hours: 1, block }));

describe("progress you mark yourself", () => {
  it("counts items the same, a bar by how far it is; by their time once each has one", () => {
    const log = [put("slides", 30)];
    expect(stepsNow([task()], log, "r")!.part).toBeCloseTo(0.375);
    const timed = task();
    timed.steps!.items[0].hours = 3;
    expect(stepsNow([timed], log, "r")!.part).toBeCloseTo(0.375);
    timed.steps!.items[1].hours = 1;
    expect(stepsNow([timed], log, "r")!.part).toBeCloseTo((3 * 0.75) / 4);
    expect(stepsNow([{ ...task(), steps: undefined }], log, "r")).toBeNull();
  });

  it("the last mark counts, a mark taken back doesn't; a finished task shows complete and keeps its marks", () => {
    const log = [put("slides", 30), put("slides", 35)];
    expect(stepsNow([task()], log, "r")!.items[0].value).toBe(35);
    expect(stepsNow([task()], [...log, at(entry({ kind: "remove", target: log[1].id }))], "r")!.items[0].value).toBe(30);
    const done = at(entry({ kind: "done", workId: "r", date: D }));
    expect(stepsNow([task()], [...log, done], "r")).toMatchObject({ part: 1, all: true, finished: true });
    expect(stepsNow([task()], [...log, done, at(entry({ kind: "remove", target: done.id }))], "r")!.items[0].value).toBe(35);
  });

  it("a bar goes by what the length counts, and follows it; each its own maximum else", () => {
    const w = task({ demand: { kind: "derived", items: [{ id: "i0", label: "slides", units: 60, hoursPerUnit: 0.05 }], difficulty: 1, volume: 1 } });
    w.steps!.items[0].counted = true;
    expect(stepsNow([w], [put("slides", 30)], "r")!.items[0]).toMatchObject({ max: 60, value: 30 });
    expect(stepsNow([task({ steps: w.steps })], [], "r")!.items[0].max).toBe(40);
  });

  it("goes quiet after three check-ins with nothing marked, and a mark wakes it", () => {
    const log = [put("slides", 5), worked(), worked("r", "12:00")];
    expect(stepsNow([task()], log, "r")!.stale).toBe(false);
    log.push(worked("r", "15:00"));
    expect(stepsNow([task()], log, "r")!.stale).toBe(true);
    expect(stepsNow([task()], [...log, put("slides", 6)], "r")!.stale).toBe(false);
    // time from before there was a list says nothing about it
    expect(stepsNow([task({ steps: { ...list, since: "2026-12-08" } })], log.slice(1), "r")!.stale).toBe(false);
  });

  it("repeating: a list starts again each time, one bar carries on, and either can be told otherwise", () => {
    const rep = (steps: Steps) => task({ steps, repeat: { every: 7 } });
    const one: Steps = { items: [list.items[0]] };
    const log = [put("slides", 10, "r@2026-12-07")];
    const next = (s: Steps) => stepsNow([rep(s)], log, "r@2026-12-14")!.items[0].value;
    expect([startsAgain(list), startsAgain(one)]).toEqual([true, false]);
    expect([next(list), next(one), next({ ...list, again: false }), next({ ...one, again: true })]).toEqual([0, 10, 10, 0]);
    expect(stepsNow([rep(list)], log, "r@2026-12-07")!.items[0].value).toBe(10);
  });

  it("is nothing to the planner", () => {
    const lp = (w: Work) => prepareModel({ ...emptyPlan(D), work: [w] }, [], { now: { date: D, minute: 0 } }).model.lp;
    expect(lp(task())).toBe(lp({ ...task(), steps: undefined }));
  });

  it("round-trips in the plan's text, whatever its names; renamed ones keep their marks", () => {
    const names = ["Slides", "Read, twice", "Chapter (2)", "Say \"hi\"", "C# (part 1) again", "", "a: b"];
    const steps: Steps = { items: names.map((name, i) => ({ id: `s${i}`, name, ...((!name || i % 2) && { max: 10 + i }), ...(i % 3 === 0 && { hours: 0.5 }) })), again: true, since: D };
    const text = workToText([task({ steps })]);
    const back = parseWorkText(text, [task({ steps })], [], () => "n");
    if (!back.ok) throw new Error(back.errors.join());
    const said = structuredClone(steps);
    said.items[3].name = "Say 'hi'";
    expect(back.value[0].steps).toEqual(said);
    const renamed = parseWorkText(text.replace("Slides", "Lecture slides"), [task({ steps })], [], () => "n");
    if (!renamed.ok) throw new Error(renamed.errors.join());
    expect(renamed.value[0].steps!.items[0]).toMatchObject({ id: "s0", name: "Lecture slides" });
    expect(stepsText(list, formatHours)).toBe("Slides (0/40), Exercises");
    expect(readSteps("Slides (soon)", task(), undefined, parseHours)).toContain("neither");
  });

  it("an item taken off and added again has the id it had", () => {
    expect(newStepId([], "Ejercicio 3")).toBe("ejercicio-3");
    expect(newStepId([{ id: "slides", name: "x" }], "Slides")).toBe("slides-2");
  });
});
