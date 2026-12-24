import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput, Work } from "@/core/schema";
import { dayNames, eventsToFollow, readDay, readFollowingDay, taskDayRefs, typedTime } from "./typed-fields";

const TODAY = "2026-12-08";
const plan = (): PlanInput => ({
  ...emptyPlan(TODAY),
  horizon: { start: TODAY, end: "2027-02-28" },
  markers: [{ id: "exam", date: "2026-12-20", title: "Calculus exam", kind: "exam" }],
  work: [{ id: "t", name: "Essay", color: "#888", demand: { kind: "fixed", hours: 2 } }],
});
const follow = (text: string) => readFollowingDay(text, { input: plan(), today: TODAY, due: true }, { id: "t", field: "deadline" });

describe("what is typed in a time or date field", () => {
  it("a time, and a plain day", () => {
    expect(typedTime("9:00 + 45m", 600)).toBe("09:45");
    expect(typedTime("8 5", 600)).toBeNull();
    expect(readDay("dec 20", TODAY, false)).toEqual({ date: "2026-12-20", says: "Enter: Dec 20", bad: false });
    expect(readDay("de", TODAY, false)).toMatchObject({ date: null, says: "Not a day yet" });
  });

  it("a day that follows another says both; one that can't be read says why", () => {
    expect(follow("the day before Calculus exam")).toEqual({ date: "2026-12-19", ref: { kind: "marker", id: "exam", days: -1 }, time: undefined, says: "Enter: = Dec 19 · the day before Calculus exam", bad: false });
    expect(follow("dec 20 18:00")).toMatchObject({ date: "2026-12-20", time: "18:00", says: "Enter: Dec 20 18:00" });
    expect(follow("the day before Nothing")).toMatchObject({ date: null, bad: true });
    expect(follow("the day before Nothing").says).toMatch(/Nothing is called "Nothing"/);
  });

  it("names it could follow, and events to list only when the plan holds them", () => {
    expect(dayNames("the day before calc", { input: plan(), today: TODAY, field: "deadline", ids: ["t"] }).map((c) => c.text)).toEqual(["the day before Calculus exam"]);
    expect(eventsToFollow(plan())).toBeTruthy();
    expect(eventsToFollow({ markers: [], work: [] } as unknown as PlanInput)).toBeNull();
  });

  it("a task's field sets the day, its time and what it follows together", () => {
    const p = plan();
    const w: Work = p.work[0];
    const refs = taskDayRefs(p, w, "deadline", (fn) => fn(w));
    refs.onPick("2026-12-10", undefined, "18:00");
    expect(w).toMatchObject({ deadline: "2026-12-10", deadlineTime: "18:00" });
    refs.onPick("2026-12-19", { kind: "marker", id: "exam", days: -1 });
    expect(w.deadlineTime).toBeUndefined();
    expect(taskDayRefs(p, w, "deadline", () => {}).value).toEqual({ kind: "marker", id: "exam", days: -1 });
  });
});
