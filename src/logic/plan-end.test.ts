import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { applyEnd, endChoices, endMoveText, endOn, farDays, reviewEnd, reviewRolling, setFarDays, startRolling, stopRolling } from "./plan-end";

/** Two weeks, with a task that has no deadline. */
function plan() {
  const d = emptyPlan("2026-12-07");
  d.horizon = { start: "2026-12-07", end: "2026-12-20" };
  d.work = [{ id: "essay", name: "Essay", color: "#fff", demand: { kind: "fixed", hours: 3 } }];
  return d;
}

describe("the plan's end", () => {
  it("asks about a later one, keeping what was chosen for another date; not about an earlier one", () => {
    const d = plan();
    expect(reviewEnd(d, "2026-12-18")).toBeNull();
    const first = reviewEnd(d, "2027-01-10")!(null);
    expect(first).toMatchObject({ drifting: true, repeats: false, classes: false });
    const next = reviewEnd(d, "2027-01-20")!({ ...first, drifting: false });
    expect([next.m.newEnd, next.drifting]).toEqual(["2027-01-20", false]);
    expect(endMoveText(first)).toEqual({
      title: "Moving the end from Dec 20 to Jan 10",
      choices: [{ key: "drifting", text: "Keep the task with no deadline due Dec 20, instead of the new end", names: "Essay" }],
      nowPlanned: null,
    });
    applyEnd(d, first);
    expect([d.horizon.end, d.work[0].deadline]).toEqual(["2027-01-10", "2026-12-20"]);
  });

  it("goes rolling through the same review, and back to a date", () => {
    const d = plan();
    const state = reviewRolling(d)!;
    expect(state.rolling).toBe(true);
    expect(endMoveText(state).title).toMatch(/^Making the end rolling: Dec 20 now/);
    applyEnd(d, state);
    expect(d.horizon.rolling).toBe(true);
    stopRolling(d);
    expect("rolling" in d.horizon).toBe(false);
    startRolling(d);
    endOn(d, "2026-12-31");
    expect(d.horizon).toEqual({ start: "2026-12-07", end: "2026-12-31" });
  });

  it("offers ends past it, and says what a long one costs", () => {
    const d = plan();
    d.markers = [{ id: "m", date: "2027-01-15", title: "Exam", kind: "exam" }];
    expect(endChoices(d, d.horizon.end, "2026-12-07")).toEqual({ ends: [{ date: "2027-01-15", why: "Exam" }], weeks: 2, long: false, byWeek: false });
    expect(endChoices(d, "2027-03-07", "2026-12-07")).toMatchObject({ weeks: 13, long: true, byWeek: true });
    setFarDays(d, "off");
    expect(endChoices(d, "2027-03-07", "2026-12-07")).toMatchObject({ long: true, byWeek: false });
    expect(farDays(d, "2026-12-07")).toEqual({ mode: "off", on: false });
    setFarDays(d, "auto");
    expect("coarse" in d).toBe(false);
  });
});
