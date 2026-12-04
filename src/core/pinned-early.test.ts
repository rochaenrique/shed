import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07";
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours }, ...extra }) as Work;

describe("a fixed block before what it waits for is done", () => {
  it("is kept, and the schedule says so for that day", async () => {
    const p: PlanInput = { ...emptyPlan(START), work: [task("a", 12), task("b", 1, { after: ["a"] })] };
    p.locks = [{ workId: "b", date: START, hours: 1 }];
    const s = await schedule(p, createNodeSolver(), []);
    const b = s.buckets.find((x) => x.id === "b")!;
    expect(s.alloc[s.buckets.indexOf(b)][0]).toBe(1);
    expect(b.pinnedEarly).toEqual([{ date: START, before: "a" }]);
    expect(s.buckets.find((x) => x.id === "a")!.pinnedEarly).toEqual([]);
  });

  it("is fine once what it waits for is done by then", async () => {
    const p: PlanInput = { ...emptyPlan(START), work: [task("a", 1), task("b", 1, { after: ["a"] })] };
    p.locks = [{ workId: "b", date: "2026-12-09", hours: 1 }];
    const s = await schedule(p, createNodeSolver(), []);
    expect(s.buckets.find((x) => x.id === "b")!.pinnedEarly).toEqual([]);
  });
});

describe("time checked in today and the min session", () => {
  it("doesn't top up today's check-in to a session and then plan what's left again", async () => {
    const { entry } = await import("./log");
    // a 2h task, done in one go (no mixing), 45m checked in today: 1h15 left, planned once
    const p: PlanInput = { ...emptyPlan(START), work: [task("a", 2, { mixing: 0 }), task("b", 1, { mixing: 0 })], replanFrom: START };
    p.locks = [{ workId: "b", date: START, hours: 1 }]; // leaves no room for "a" after the check-in today
    const log = [entry({ kind: "checkin", workId: "a", date: START, hours: 0.75, block: "09:00", outcome: "done" })];
    const s = await schedule(p, createNodeSolver(), log, { now: { date: START, minute: 10 * 60 } });
    const a = s.buckets.findIndex((x) => x.id === "a");
    expect(s.buckets[a].allocated).toBeCloseTo(2);
    expect(s.alloc[a][0]).toBeCloseTo(0.75);
  });
});
