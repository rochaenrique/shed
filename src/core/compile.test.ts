import { describe, expect, it } from "vitest";
import { afterEndNote, compile, compileCapacity, demandHours, fixedKey } from "./compile";
import { emptyPlan } from "./examples";
import type { Allocation, PlanInput, SolveInput } from "./schema";

const START = "2026-12-07"; // Monday

function plan(patch: (p: PlanInput) => void, actuals: Allocation[] = []): SolveInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-13";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  patch(p);
  return { ...p, actuals };
}

describe("capacity layers", () => {
  it("applies exceptions in order: set, then add, then mul", () => {
    const days = compileCapacity(
      plan((p) => {
        p.capacity.exceptions = [
          { id: "a", from: START, to: START, op: "set", value: 6, label: "" },
          { id: "b", from: START, to: START, op: "add", value: -1, label: "" },
          { id: "c", from: START, to: START, op: "mul", value: 0.5, label: "" },
        ];
      }),
    );
    expect(days[0].concrete).toBeCloseTo(2.5);
    expect(days[1].concrete).toBe(4);
  });

  it("clamps capacity to 0..24 hours", () => {
    const days = compileCapacity(
      plan((p) => {
        p.capacity.exceptions = [
          { id: "a", from: START, to: START, op: "add", value: -10, label: "" },
          { id: "b", from: "2026-12-08", to: "2026-12-08", op: "set", value: 30, label: "" },
        ];
      }),
    );
    expect(days[0].concrete).toBe(0);
    expect(days[1].concrete).toBe(24);
  });

  it("never smears more loss than the range holds", () => {
    const days = compileCapacity(
      plan((p) => {
        p.capacity.stats = [{ id: "x", kind: "occurrences", count: 100, hoursEach: 5, from: START, to: "2026-12-13", label: "" }];
      }),
    );
    expect(days.every((d) => d.expected === 0)).toBe(true);
  });

  it("only applies statistical rules inside their range", () => {
    const days = compileCapacity(
      plan((p) => {
        p.capacity.stats = [{ id: "x", kind: "fraction", fullFraction: 0, reducedHours: 1, from: START, to: START, label: "" }];
      }),
    );
    expect(days[0].expected).toBe(1);
    expect(days[1].expected).toBe(4);
  });

  it("buffer scales expected capacity, concrete stays as entered", () => {
    const [d] = compileCapacity(plan((p) => void (p.modifiers.buffer = 0.25)));
    expect(d.concrete).toBe(4);
    expect(d.expected).toBe(4);
    expect(d.capacity).toBe(3);
  });
});

describe("demand collapse", () => {
  it("fixed passes through; share and fill are elastic", () => {
    expect(demandHours({ kind: "fixed", hours: 12 }, 30)).toBe(12);
    expect(demandHours({ kind: "share", weight: 2 }, 30)).toBeNull();
    expect(demandHours({ kind: "fill", weekdays: [1] }, 30)).toBeNull();
  });

  it("derived multiplies difficulty and volume", () => {
    const d = { kind: "derived" as const, items: [{ id: "a", label: "", units: 4, hoursPerUnit: 2 }, { id: "b", label: "", units: 2, hoursPerUnit: 1 }], difficulty: 2, volume: 0.5 };
    expect(demandHours(d, 1)).toBeCloseTo(10);
  });

  it("monthly rate uses the average month length", () => {
    expect(demandHours({ kind: "rate", hours: 30.4375, per: "month" }, 30.4375)).toBeCloseTo(30.4375);
  });
});

describe("compile", () => {
  it("clips a window that starts before the plan to the plan's start", () => {
    const c = compile(
      plan((p) => {
        p.work = [{ id: "a", name: "A", color: "#fff", priority: 1, start: "2026-11-01", deadline: "2026-12-13", demand: { kind: "fixed", hours: 5 } }];
      }),
    );
    expect(c.buckets[0].from).toBe(START);
    expect(c.buckets[0].to).toBe("2026-12-13");
    expect(c.buckets[0].days).toHaveLength(7);
    expect(c.afterEnd).toEqual([]);
  });

  it("doesn't plan a task due after the plan ends, or one that starts after it: kept, listed, not short", () => {
    const c = compile(
      plan((p) => {
        p.work = [
          { id: "a", name: "Late", color: "#fff", priority: 1, deadline: "2027-01-20", demand: { kind: "fixed", hours: 5 } },
          { id: "b", name: "Later", color: "#fff", priority: 1, start: "2027-02-01", demand: { kind: "fixed", hours: 2 } },
          { id: "c", name: "Inside", color: "#fff", priority: 1, deadline: "2026-12-13", demand: { kind: "fixed", hours: 2 } },
        ];
      }),
    );
    expect(c.buckets.map((b) => b.bucket.id)).toEqual(["c"]);
    expect(c.afterEnd).toEqual([
      { workId: "a", label: "Late", date: "2027-01-20", reason: "due" },
      { workId: "b", label: "Later", date: "2027-02-01", reason: "starts" },
    ]);
    expect(c.warnings).toEqual([]);
    expect(afterEndNote(c.afterEnd[0], "2026-12-13")).toBe("Not planned: due Jan 20, after the plan ends Dec 13 (extend the plan to plan it).");
  });

  it("adds review hours on top of demand, concentrated in the last days", () => {
    const c = compile(
      plan((p) => {
        p.modifiers.review = { enabled: true, days: 2, extra: 0.5 };
        p.work = [{ id: "a", name: "A", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10 } }];
      }),
    );
    expect(c.buckets[0].demand).toBe(15);
    expect(c.buckets[0].reviewHours).toBe(5);
    expect(c.buckets[0].reviewDays).toEqual([5, 6]);
  });

  it("freezes past days to actuals (0 when nothing logged) and keeps future locks", () => {
    const c = compile(
      plan((p) => {
        p.replanFrom = "2026-12-09";
        p.work = [{ id: "a", name: "A", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10 } }];
        p.locks = [
          { workId: "a", date: "2026-12-08", hours: 3 }, // past: actuals win
          { workId: "a", date: "2026-12-10", hours: 1.5 }, // future: kept
        ];
      }, [{ workId: "a", date: START, hours: 2 }]),
    );
    expect(c.days.map((d) => d.frozen)).toEqual([true, true, false, false, false, false, false]);
    expect(c.fixed.get(fixedKey(0, 0))).toBe(2);
    expect(c.fixed.get(fixedKey(0, 1))).toBe(0);
    expect(c.fixed.get(fixedKey(0, 3))).toBe(1.5);
    expect(c.fixed.has(fixedKey(0, 4))).toBe(false);
  });

  it("ignores locks and actuals for unknown buckets or dates", () => {
    const c = compile(
      plan((p) => {
        p.work = [{ id: "a", name: "A", color: "#fff", priority: 1, demand: { kind: "fixed", hours: 10 } }];
        p.locks = [
          { workId: "nope", date: START, hours: 1 },
          { workId: "a", date: "2030-01-01", hours: 1 },
        ];
      }),
    );
    expect(c.fixed.size).toBe(0);
  });
});
