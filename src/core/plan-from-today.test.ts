import { describe, expect, it } from "vitest";
import { compile, settledBefore } from "./compile";
import { emptyPlan } from "./examples";
import { entry } from "./log";
import type { PlanInput } from "./schema";
import { dayResults, missedFromAccepted } from "./today";

const START = "2026-11-30"; // Monday
const TODAY = "2026-12-02"; // Wednesday

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-06";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.work = [{ id: "a", name: "Essay", color: "#111111", demand: { kind: "fixed", hours: 6 } }];
  patch(p);
  return p;
}

describe("planning from today", () => {
  it("settles days before today once the plan has started, unless planning past days too", () => {
    const h = { start: START, end: "2026-12-06" };
    expect(settledBefore({ horizon: h }, TODAY)).toBe(TODAY);
    expect(settledBefore({ horizon: h }, START)).toBeUndefined();
    expect(settledBefore({ horizon: h, planAhead: true }, TODAY)).toBeUndefined();
    // an explicit re-plan point can only move it later
    expect(settledBefore({ horizon: h, replanFrom: "2026-12-01" }, TODAY)).toBe(TODAY);
    expect(settledBefore({ horizon: h, replanFrom: "2026-12-03" }, TODAY)).toBe("2026-12-03");
    // after the plan's end, everything is settled
    expect(settledBefore({ horizon: h }, "2026-12-20")).toBe("2026-12-07");
  });

  it("a new task is planned from today, never on days already gone", () => {
    const c = compile({ ...plan(), actuals: [], now: { date: TODAY, minute: 8 * 60 } });
    expect(c.days.filter((d) => d.frozen).map((d) => d.date)).toEqual(["2026-11-30", "2026-12-01"]);
    // past days are fixed to what was logged: nothing
    const a = c.buckets.find((b) => b.bucket.id === "a")!;
    expect(c.fixed.get(`${a.index}:0`)).toBe(0);
    expect(c.fixed.get(`${a.index}:1`)).toBe(0);
    // planning past days too: they are open
    const ahead = compile({ ...plan((p) => void (p.planAhead = true)), actuals: [], now: { date: TODAY, minute: 8 * 60 } });
    expect(ahead.days.some((d) => d.frozen)).toBe(false);
  });

  it("lists what the accepted plan had on past days that isn't logged, until ticked or skipped", () => {
    const p = plan();
    const accepted = entry({
      kind: "accept",
      from: START,
      alloc: [
        { workId: "a", date: "2026-11-30", hours: 2, start: "09:00" },
        { workId: "a", date: "2026-12-01", hours: 2, start: "09:00" },
        { workId: "a", date: "2026-12-02", hours: 2, start: "09:00" },
      ],
    });
    const log = [accepted, entry({ kind: "checkin", workId: "a", date: "2026-11-30", hours: 1.5, block: "09:00" })];
    const m = missedFromAccepted(p, null, log, TODAY);
    expect(m).toEqual([{ workId: "a", name: "Essay", hours: 2.5, dates: ["2026-11-30", "2026-12-01"], perDate: [{ date: "2026-11-30", hours: 0.5 }, { date: "2026-12-01", hours: 2 }] }]);
    // skipping (a whole-day check-in of 0) clears that day
    const skipped = [...log, entry({ kind: "checkin", workId: "a", date: "2026-12-01", hours: 0, block: "day", outcome: "skipped" })];
    expect(missedFromAccepted(p, null, skipped, TODAY)[0].dates).toEqual(["2026-11-30"]);
  });

  it("shows it as each day's result, most recent first; settled days go", () => {
    const p = plan();
    const accepted = entry({
      kind: "accept",
      from: START,
      alloc: [
        { workId: "a", date: "2026-11-30", hours: 2, start: "09:00" },
        { workId: "a", date: "2026-12-01", hours: 2, start: "09:00" },
      ],
    });
    const log = [accepted, entry({ kind: "checkin", workId: "a", date: "2026-11-30", hours: 1.5, block: "09:00" })];
    expect(dayResults(p, null, log, TODAY)).toEqual([
      { date: "2026-12-01", planned: 2, done: 0, notDone: [{ workId: "a", name: "Essay", hours: 2 }], back: true },
      { date: "2026-11-30", planned: 2, done: 1.5, notDone: [{ workId: "a", name: "Essay", hours: 0.5 }], back: true },
    ]);
    const cleared = [...log, entry({ kind: "checkin", workId: "a", date: "2026-12-01", hours: 0, block: "day", outcome: "skipped" })];
    expect(dayResults(p, null, cleared, TODAY).map((r) => r.date)).toEqual(["2026-11-30"]);
  });
});
