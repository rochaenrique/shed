import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";
import { dayOverview } from "./today";

const DAY = "2026-12-07";
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours }, ...extra }) as Work;

describe("a block ticked before it's over (log.ts free)", () => {
  it("counts for the task but holds no time: the rest of the day plans as if it were free", async () => {
    // a's 1h, ticked done at 12:29 for 12:30–13:30 (before it began)
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("a", 1), task("b", 3)], replanFrom: DAY };
    const now = { date: DAY, minute: 12 * 60 + 29 };
    const log = [entry({ kind: "checkin", workId: "a", date: DAY, hours: 1, block: "12:30", outcome: "done", free: true })];
    const s = await schedule(p, createNodeSolver(), log, { now });
    const ai = s.buckets.findIndex((x) => x.id === "a");
    // the hour counts for a today
    expect(s.alloc[ai][0]).toBeCloseTo(1);
    // and none of today's blocks is a's: not at 12:30, not anywhere
    expect(s.days[0].sessions.filter((x) => x.bucketIndex === ai)).toEqual([]);

    // Today lists it as ticked early, with its hour counted
    const o = dayOverview(p, s, log, DAY, now.minute, DAY);
    expect(o.early).toEqual([{ workId: "a", block: "12:30", hours: 1, outcome: "done", name: "a" }]);
    expect(o.rows.some((r) => r.kind !== "event" && r.workId === "a")).toBe(false);
  });

  it("a block checked in at its time still holds it", async () => {
    const p: PlanInput = { ...emptyPlan(DAY), work: [task("a", 1), task("b", 3)], replanFrom: DAY };
    const log = [entry({ kind: "checkin", workId: "a", date: DAY, hours: 1, block: "09:00", outcome: "done" })];
    const s = await schedule(p, createNodeSolver(), log, { now: { date: DAY, minute: 10 * 60 + 5 } });
    const ai = s.buckets.findIndex((x) => x.id === "a");
    expect(s.days[0].sessions.filter((x) => x.bucketIndex === ai).map((x) => [Math.round(x.start * 60), !!x.done])).toEqual([[9 * 60, true]]);
  });
});
