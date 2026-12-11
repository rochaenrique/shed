import { describe, expect, it } from "vitest";
import { applyEndMove, endMoveReview } from "./end-move";
import { EXAMPLES } from "./examples";
import { PlanInputSchema, type PlanInput } from "./schema";

const plan = (): PlanInput => {
  const p = EXAMPLES.find((e) => e.id === "semester")!.make("2026-12-07");
  p.horizon.end = "2026-12-20";
  p.work.push(
    { id: "undated", name: "Exam prep", color: "#60a5fa", demand: { kind: "fixed", hours: 4 } },
    { id: "dropped", name: "Old idea", color: "#60a5fa", demand: { kind: "fixed", hours: 2 }, status: "dropped" },
    { id: "weekly", name: "Mentoring", color: "#60a5fa", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 } },
    { id: "later", name: "January essay", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: "2027-01-10" },
  );
  return PlanInputSchema.parse(p);
};

describe("moving the plan's end later (TODO 'Before more days' A4)", () => {
  it("lists tasks that would drift, repeats and classes with no end, and work now counted", () => {
    const m = endMoveReview(plan(), "2027-01-24")!;
    expect(m.oldEnd).toBe("2026-12-20");
    expect(m.drifting.map((x) => x.id)).toContain("undated");
    expect(m.drifting.map((x) => x.id)).not.toContain("dropped");
    expect(m.drifting.map((x) => x.id)).not.toContain("later");
    expect(m.openRepeats.map((x) => x.id)).toEqual(["weekly"]);
    // the semester example's classes have no end date
    expect(m.openClasses.length).toBeGreaterThan(0);
    expect(m.nowCounted).toEqual([{ id: "later", name: "January essay", date: "2027-01-10" }]);
  });

  it("asks nothing when the end moves earlier", () => {
    expect(endMoveReview(plan(), "2026-12-18")).toBeNull();
  });

  it("keeps the chosen ones to the old end, in the same change", () => {
    const p = plan();
    const m = endMoveReview(p, "2027-01-24")!;
    applyEndMove(p, m, { drifting: true, repeats: true, classes: false });
    expect(p.horizon.end).toBe("2027-01-24");
    expect(p.work.find((w) => w.id === "undated")!.deadline).toBe("2026-12-20");
    expect(p.work.find((w) => w.id === "weekly")!.deadline).toBe("2026-12-20");
    expect(p.work.find((w) => w.id === "later")!.deadline).toBe("2027-01-10");
    expect(p.events.filter((e) => e.project).every((e) => !e.to)).toBe(true);
    applyEndMove(p, { ...m, newEnd: "2027-01-31" }, { drifting: false, repeats: false, classes: true });
    expect(p.events.filter((e) => e.project).every((e) => e.to === "2026-12-20")).toBe(true);
  });
});
