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

describe("a fixed block that was checked in", () => {
  it("is one block on the day, not the fixed one and the checked-in one side by side", async () => {
    const { entry } = await import("./log");
    // a Focus time range fixed 09:30–10:30, then that hour checked in done
    const p: PlanInput = { ...emptyPlan(START), work: [task("a", 5)], replanFrom: START };
    p.locks = [{ workId: "a", date: START, hours: 1, start: "09:30" }];
    const log = [entry({ kind: "checkin", workId: "a", date: START, hours: 1, block: "09:30", outcome: "done" })];
    const s = await schedule(p, createNodeSolver(), log, { now: { date: START, minute: 11 * 60 + 10 } });
    const at930 = s.days[0].sessions.filter((x) => Math.round(x.start * 60) === 9 * 60 + 30);
    expect(at930).toHaveLength(1);
    expect(at930[0]).toMatchObject({ done: true, duration: 1 });
    // and the day counts that hour once
    expect(s.alloc[0][0]).toBeCloseTo(1);
    expect(s.days[0].sessions.reduce((n, x) => n + x.duration, 0)).toBeCloseTo(1);
  });

  it("keeps the part of a fixed block the check-in doesn't cover", async () => {
    const { entry } = await import("./log");
    const p: PlanInput = { ...emptyPlan(START), work: [task("a", 5)], replanFrom: START };
    p.locks = [{ workId: "a", date: START, hours: 2, start: "09:00" }];
    const log = [entry({ kind: "checkin", workId: "a", date: START, hours: 1, block: "09:00", outcome: "done" })];
    const s = await schedule(p, createNodeSolver(), log, { now: { date: START, minute: 10 * 60 } });
    const mine = s.days[0].sessions.map((x) => [Math.round(x.start * 60), Math.round(x.duration * 60), !!x.done, !!x.pinned]);
    expect(mine).toContainEqual([9 * 60, 60, true, false]);
    expect(mine).toContainEqual([10 * 60, 60, false, true]);
  });
});
