import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import type { LogEntry } from "./log";
import { prepareModel, schedule, scheduleStaged, type Schedule } from "./schedule";
import { APP_COARSE } from "./coarse";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { movedParts, readPart, waitTotal } from "./part-wait";
import { parseWorkText, workToText } from "./text-format";
import { badDependency, flattenDeps, openWaits, removeWork } from "./work";

/** "Exams once 50% of the review is in": a wait for part of a task (Work.afterPart, DESIGN §3.6). */
const solver = createNodeSolver();
const START = "2026-12-07";
const now = { date: START, minute: 8 * 60 };
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours }, ...extra });
const part = (id: string, hours: number, first?: true): Partial<Work> => ({ after: [id], afterPart: { [id]: { hours, ...(first && { first }) } } });
const plan = (...work: Work[]): PlanInput => {
  const p = emptyPlan(START);
  return { ...p, horizon: { ...p.horizon, end: "2026-12-20" }, work };
};
const row = (s: Schedule, id: string) => s.alloc[s.buckets.findIndex((b) => b.id === id)];
/** hours of `ids` in by the end of the day `id` starts; and by the end of the one before */
const inBy = (s: Schedule, ids: string[], id: string) => {
  const d = row(s, id).findIndex((h) => h > 1e-9);
  const upTo = (n: number) => ids.reduce((t, x) => t + row(s, x).slice(0, n).reduce((a, b) => a + b, 0), 0);
  return { d, by: upTo(d + 1), before: upTo(d) };
};

describe("waiting for part of a task", () => {
  it("lets it start the day that much is in, with more of the first still to come", async () => {
    // 2h a day at most: 8h of review take four days, half of it two
    const work = [task("review", 8, { maxPerDay: 2, deadline: "2026-12-10" }), task("exams", 4, { ...part("review", 4), deadline: "2026-12-10", maxPerDay: 2 })];
    const s = await schedule(plan(...work), solver, [], { now });
    const at = inBy(s, ["review"], "exams");
    expect(s.buckets.every((b) => b.shortfall < 0.01)).toBe(true);
    expect(at.by).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(s.buckets[1].doneDay!).toBeLessThanOrEqual(3);
    expect(row(s, "review").slice(at.d + 1).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    // waiting for all of it, there would be no time
    const all = await schedule(plan(work[0], { ...work[1], afterPart: undefined }), solver, [], { now });
    expect(all.buckets[1].shortfall).toBeGreaterThan(1);
  });

  it("never starts before, and that day comes after what opened it", async () => {
    const s = await schedule(plan(task("review", 8, { maxPerDay: 2 }), task("exams", 3, part("review", 3))), solver, [], { now });
    const at = inBy(s, ["review"], "exams");
    expect(at.by).toBeGreaterThanOrEqual(3 - 1e-6);
    if (at.before < 3) {
      const day = s.days[at.d];
      const of = (i: number) => day.sessions.filter((x) => x.bucketIndex === i);
      expect(Math.min(...of(1).map((x) => x.start))).toBeGreaterThanOrEqual(Math.max(...of(0).map((x) => x.start + x.duration)) - 1e-6);
    }
    expect(s.buckets[1].waitedOn).toBe("review");
    expect(s.buckets[1].waitedPart?.hours).toBe(3);
    expect(s.explanation.join(" ")).toContain("after 3h of review");
  });

  it("more than the task has is all of it: the same plan as a whole wait", () => {
    const lp = (p: PlanInput) => prepareModel(p, [], { now }).model.lp;
    expect(lp(plan(task("a", 4), task("b", 2, part("a", 9))))).toBe(lp(plan(task("a", 4), task("b", 2, { after: ["a"] }))));
  });

  it("half of a project is half of all its hours together, whichever task they are of", async () => {
    const work = [task("p", 0), task("x", 3, { parent: "p", maxPerDay: 1.5 }), task("y", 3, { parent: "p", maxPerDay: 1.5 }), task("exams", 3, part("p", 3))];
    for (const s of [await schedule(plan(...work), solver, [], { now }), (await scheduleStaged(plan(...work), solver, [], { now })).first]) {
      const at = inBy(s, ["x", "y"], "exams");
      expect(at.by).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(s.buckets.every((b) => b.shortfall < 0.01)).toBe(true);
    }
  });

  it("logged hours count: with the part already in, it may start at once", async () => {
    const p = plan(task("review", 8, { maxPerDay: 1 }), task("exams", 2, { ...part("review", 2), deadline: "2026-12-10" }));
    const log: LogEntry[] = [
      { kind: "checkin", id: "1", ts: 1, workId: "review", date: "2026-12-07", hours: 1 },
      { kind: "checkin", id: "2", ts: 2, workId: "review", date: "2026-12-08", hours: 1 },
    ] as unknown as LogEntry[];
    const s = await schedule(p, solver, log, { now: { date: "2026-12-09", minute: 480 } });
    expect(row(s, "exams")[2] + row(s, "exams")[3]).toBeCloseTo(2);
    expect(s.buckets[1].shortfall).toBeLessThan(0.01);
  });

  it("goes first once it may start, when asked; and the other is still done by its deadline", async () => {
    const work = (first?: true) => plan(task("review", 16, { deadline: "2026-12-18" }), task("exams", 6, { ...part("review", 4, first), deadline: "2026-12-18" }));
    const [usual, first] = [await schedule(work(), solver, [], { now }), await schedule(work(true), solver, [], { now })];
    expect(first.buckets[1].doneDay!).toBeLessThan(usual.buckets[1].doneDay!);
    expect(first.buckets[0].shortfall).toBeLessThan(0.01);
    expect(first.buckets[1].shortfall).toBeLessThan(0.01);
  });

  it("the instant plan keeps to it too, with whole and part waits on the same task", async () => {
    const p = plan(task("review", 8, { maxPerDay: 2 }), task("exams", 3, part("review", 4)), task("rest", 2, { after: ["review"] }), task("early", 1, part("review", 1)));
    const s = await scheduleStaged(p, solver, [], { now });
    expect(s.instant).toBe(true);
    expect(inBy(s.first, ["review"], "exams").by).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(inBy(s.first, ["review"], "rest").by).toBeCloseTo(8);
    expect(inBy(s.first, ["review"], "early").by).toBeGreaterThanOrEqual(1);
    const { sched } = await s.refine();
    if (sched) expect(inBy(sched, ["review"], "exams").by).toBeGreaterThanOrEqual(4 - 1e-6);
  });

  it("holds far away too, where days are weeks", async () => {
    const p = plan(task("review", 30, { start: "2027-02-01", deadline: "2027-03-20" }), task("exams", 10, { ...part("review", 15), deadline: "2027-03-31" }));
    p.horizon.end = "2027-04-30";
    const s = await schedule({ ...p, coarse: "always" }, solver, [], { now, coarse: APP_COARSE });
    expect(s.buckets.every((b) => b.shortfall < 0.01)).toBe(true);
    // (a far cell is a share: what waits gets at most that share of it, DESIGN §4)
    expect(inBy(s, ["review"], "exams").d).toBeGreaterThan(s.days.findIndex((d) => d.date === "2027-02-01"));
  });

  it("a loop with a part in it is still a loop; taking the task out takes the part too", () => {
    const work = [task("a", 4), task("b", 2, part("a", 2))];
    expect(badDependency(work, "a", "b")).toBe(true);
    expect(flattenDeps(work).partial).toEqual([{ preds: ["a"], succs: ["b"], hours: 2, first: false }]);
    expect(flattenDeps(work).edges).toEqual([]);
    const { work: rest } = removeWork([...work, task("c", 1)], "a");
    expect(rest[0].afterPart).toBeUndefined();
  });

  it("is still waited for until that much is logged", () => {
    const work = [task("a", 4), task("b", 2, part("a", 2))];
    expect(openWaits(work, () => false, () => 1).get("b")).toEqual(["a"]);
    expect(openWaits(work, () => false, () => 2).get("b")).toBeUndefined();
    expect(openWaits(work, (id) => id === "a", () => 1).get("b")).toBeUndefined();
  });

  it("is typed as a percentage, a half or hours; and a percentage is hours from then on", () => {
    expect(readPart("50%", 4)).toEqual({ hours: 2, percent: 50 });
    expect(readPart("half", 3)).toEqual({ hours: 1.5, percent: 50 });
    expect(readPart("33%", 4)).toEqual({ hours: 1.25, percent: 33 });
    expect(readPart("1h30", null)).toEqual({ hours: 1.5 });
    for (const all of ["", "all", "100%", "120%"]) expect(readPart(all, 4)).toBeNull();
    for (const bad of ["0%", "soon", "-2h"]) expect(typeof readPart(bad, 4)).toBe("string");
    expect(typeof readPart("50%", null)).toBe("string");
    const work = [task("p", 0), task("x", 3, { parent: "p" }), task("y", 5, { parent: "p" }), task("w", 1, { demand: { kind: "rate", hours: 2, per: "week" } })];
    expect(waitTotal(work, "p")).toBe(8);
    expect(waitTotal(work, "w")).toBeNull();
  });

  it("a new length is told, not followed", () => {
    const work = [task("a", 8), task("b", 2, { after: ["a"], afterPart: { a: { hours: 2, percent: 50 } } }), task("c", 2, part("a", 2))];
    expect(movedParts(work)).toEqual([{ id: "b", on: "a", hours: 2, percent: 50, now: 4 }]);
    expect(movedParts([task("a", 4), work[1]])).toEqual([]);
  });

  it("round-trips in the plan's text, and reads what a person would type", () => {
    const work = [task("Reading", 4), task("Maths", 6), task("Exams", 2, { after: ["Reading", "Maths"], afterPart: { Reading: { hours: 2, percent: 50, first: true }, Maths: { hours: 1.5 } } })];
    const text = workToText(work);
    expect(text).toContain("after: 2h (50%) of Reading then first, 1h30 of Maths");
    let n = 0;
    const read = (t: string, old: Work[] = work) => parseWorkText(t, old, ["#888888"], () => `n${++n}`);
    const back = read(text);
    expect(back.ok && back.value[2]).toEqual(work[2]);
    // the hours stay what they were, whatever the length is by then
    const longer = read(text.replace("time: 4h", "time: 8h"));
    expect(longer.ok && longer.value[2].afterPart!.Reading).toEqual({ hours: 2, percent: 50, first: true });
    const typed = read("Reading\n  time: 4h\nExams\n  time: 1h\n  after: 50% of reading", []);
    expect(typed.ok && Object.values(typed.value[1].afterPart!)).toEqual([{ hours: 2, percent: 50 }]);
    // a task that is called that is meant itself
    const named = read("2h of Reading\n  time: 4h\nExams\n  time: 1h\n  after: 2h of Reading", []);
    expect(named.ok && named.value[1].afterPart).toBeUndefined();
    const bad = read("Reading\n  time: 4h\nExams\n  time: 1h\n  after: 0% of Reading", []);
    expect(!bad.ok && bad.errors[0]).toContain("Line 5");
  });
});
