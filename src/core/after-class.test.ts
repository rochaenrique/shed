import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { generatedWork } from "./generate";
import { layoutDay, type LayoutCell } from "./layout";
import type { PlanInput } from "./schema";

const TUE = "2026-12-08";

// SO on Tue 13:00-15:00; each class makes a review within 2 days after (from the class's own day)
function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2026-12-20";
  p.work = [{ id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } }];
  p.events = [{ id: "c", title: "SO", category: "class", project: "SO", weekdays: [1], start: "13:00", end: "15:00" }];
  p.series = [{ id: "s", project: "SO", rules: [{ generates: { name: "review", hours: 1, from: 0, to: 2 } }, { generates: { name: "prep", hours: 0.5, from: -1, to: -1 } }] }];
  return p;
}

describe("a task made after a class waits for it", () => {
  it("on the class's day, not before the class (and its buffer, and the commute) is over", () => {
    const review = generatedWork(plan()).find((w) => w.id.startsWith(`c@${TUE}#s0`))!;
    expect(review.notBefore).toEqual({ date: TUE, minute: 15 * 60 });
    // a prep the day before has no such limit
    expect(generatedWork(plan()).find((w) => w.id.startsWith(`c@${TUE}#s1`))!.notBefore).toBeUndefined();
    const p = plan();
    p.events[0].after = 15;
    p.places = [{ name: "home", home: true }, { name: "uni" }];
    p.travel = [{ a: "home", b: "uni", minutes: 60 }];
    p.events[0].place = "uni";
    expect(generatedWork(p).find((w) => w.id.startsWith(`c@${TUE}#s0`))!.notBefore).toEqual({ date: TUE, minute: 16 * 60 + 15 });
  });

  it("the day's layout puts it after that time, even with free time earlier", () => {
    const cell = (bucketIndex: number, hours: number, extra: Partial<LayoutCell> = {}): LayoutCell => ({ bucketIndex, hours, minSession: 0.5, mixing: 0.5, deadlineRank: bucketIndex, ...extra });
    const s = layoutDay([cell(0, 1, { notBefore: 15 * 60 }), cell(1, 1)], [[9 * 60, 13 * 60], [15 * 60, 19 * 60]]);
    expect(s.find((x) => x.bucketIndex === 0)!.start).toBe(15);
    expect(s.find((x) => x.bucketIndex === 1)!.start).toBe(9);
  });
});
