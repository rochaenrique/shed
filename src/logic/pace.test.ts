import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { addPaceTime, paceOf, pacesOf } from "./pace";

const D = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;
const task = (id: string, hours: number, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours }, ...more });
const slides: Partial<Work> = { steps: { items: [{ id: "s", name: "Slides", max: 100 }] } };
const plan = (...work: Work[]): PlanInput => ({ ...emptyPlan(D(7)), work });
let at = 0;
const mark = (workId: string, value: number, day: number, step = "s"): LogEntry => entry({ kind: "step", workId, step, value, date: D(day), at: ++at });
const time = (workId: string, hours: number, day: number): LogEntry => entry({ kind: "checkin", workId, hours, date: D(day), block: "day", outcome: "done", at: ++at });
const done = (workId: string, day: number): LogEntry => entry({ kind: "done", workId, date: D(day), at: ++at });

describe("a task's pace", () => {
  const w = task("Read", 2, slides);
  const log = [time("Read", 0.5, 7), mark("Read", 18, 7), time("Read", 1, 8), mark("Read", 40, 8)];
  it("behind: what it needs more, how much faster, and the time to add", () => {
    const p = paceOf(plan(w), log, "Read")!;
    // 40 in 1h30: 100 in 3h45
    expect(p.so).toBe("40 of 100 slides, 1h30 of 2h used.");
    expect(p.says).toBe("Behind: at your pace it needs 1h45 more than planned. To finish in the 30m left, go 4.5× as fast.");
    expect(p.add).toMatchObject({ id: "Read", hours: 1.75, label: "Add 1h45" });
    expect(p.line.end).toBeCloseTo(3.75);
    expect(p.speeds!.days.map((d) => d.text)).toEqual(["36", "22"]);
    expect(p.speeds!.needed!.text).toBe("120");
    const d = plan(structuredClone(w));
    addPaceTime(d, log, p.add!);
    expect(d.work[0].demand).toMatchObject({ kind: "fixed", hours: 3.75 });
    expect(paceOf(d, log, "Read")!.state).toBe("on");
  });
  it("ahead, on pace, a little slow, no time left, and with no length", () => {
    const p = (hours: number, more: Partial<Work> = {}) => paceOf(plan(task("Read", hours, { ...slides, ...more })), log, "Read")!;
    expect(p(6).says).toBe("Ahead: at your pace it's done 2h15 early.");
    expect(p(6).add).toBeNull();
    expect(p(4 - 0.25).says).toMatch(/^On pace/);
    expect(p(3.25).says).toContain("To finish in the 1h45 left, work at 130% of this pace.");
    expect(p(1.5).says).toContain("The time it had is used up.");
    expect(p(1, { noLength: true }).says).toBe("At your pace, about 2h15 more.");
    expect(p(1, { noLength: true }).add).toBeNull();
  });
  it("says nothing with one mark, under half an hour, everything ticked, finished, or on a repeating task", () => {
    const of = (l: LogEntry[], more: Partial<Work> = {}) => paceOf(plan({ ...w, ...more }), l, "Read");
    expect(of([time("Read", 1, 7), mark("Read", 10, 7)])).toBeNull();
    expect(of([time("Read", 0.25, 7), mark("Read", 10, 7), mark("Read", 12, 7)])).toBeNull();
    expect(of([...log, mark("Read", 100, 9)])).toBeNull();
    expect(of([...log, done("Read", 9)])).toBeNull();
    expect(of(log, { repeat: { weekdays: [0] } as never })).toBeNull();
  });
  it("what was marked before any time isn't this pace; time after the last mark counts as used", () => {
    const p = paceOf(plan(w), [mark("Read", 50, 6), time("Read", 1, 7), mark("Read", 60, 7)], "Read")!;
    // 10 in an hour, 40 to go
    expect(p.line.end).toBeCloseTo(5);
    const q = paceOf(plan(w), [...log, time("Read", 3, 9)], "Read")!;
    expect(q.line.end).toBeCloseTo(4.5);
  });
  it("a list goes by its items, or by their time", () => {
    const list = task("Read", 4, { steps: { items: [{ id: "a", name: "A", hours: 3 }, { id: "b", name: "B", hours: 1 }] } });
    const l = [time("Read", 1.5, 7), mark("Read", 0, 7, "a"), mark("Read", 1, 7, "b")];
    expect(paceOf(plan(list), l, "Read")!.line.end).toBeCloseTo(6);
    expect(paceOf(plan(list), l, "Read")!.speeds).toBeNull();
  });
});

describe("a project's pace", () => {
  const work = [task("Exam", 0), task("Read", 2, { ...slides, parent: "Exam" }), task("Cards", 2, { ...slides, parent: "Exam" }), task("Old", 3, { parent: "Exam" }), task("Mock", 1, { parent: "Exam" })];
  const log = [time("Read", 1.5, 7), mark("Read", 20, 7), mark("Read", 40, 7), time("Cards", 1, 8), mark("Cards", 20, 8), mark("Cards", 40, 8), time("Old", 3, 9), done("Old", 9)];
  it("joins its tasks in hours, and names the one that costs the most", () => {
    const p = paceOf(plan(...work), log, "Exam")!;
    // Read 3h45 and Cards 2h30 at their own pace, Old took its 3h, Mock as planned: 10h15 of 8h
    expect(p.says).toBe("Behind: at your pace it needs about 2h15 more than planned, 1h45 of it for Read.");
    expect(p.note).toBe("By the pace of 2 tasks; 1 with nothing marked is taken as planned.");
    expect(p.add).toMatchObject({ id: "Read", hours: 1.75, label: "Add 1h45 to Read" });
    // 0.8 + 0.8 + 3 of 8
    expect(p.so).toBe("57% done, 5h30 of 8h used.");
    expect(p.line.points.map((q) => q.x)).toEqual([1.5, 2.5, 5.5]);
    expect(p.tasks.map((t) => t.short)).toEqual(["+1h45", "+30m"]);
  });
  it("none until one of its tasks has one; Review lists projects and loose tasks, the furthest behind first", () => {
    expect(paceOf(plan(...work), [time("Old", 1, 7)], "Exam")).toBeNull();
    const loose = task("Loose", 2, slides);
    const l = [...log, time("Loose", 1, 7), mark("Loose", 5, 7), mark("Loose", 10, 7)];
    expect(pacesOf(plan(...work, loose), l).map((x) => x.name)).toEqual(["Loose", "Exam"]);
    expect(pacesOf(plan(task("Mock", 1)), l)).toEqual([]);
  });
});
