import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { schedule } from "./schedule";
import { PlanInputSchema } from "./schema";
import { createNodeSolver } from "./solver-node";
import { studyDates, studyHours, studyParts } from "./study";

const kit = { sections: 3, write: 2, review: 1, problems: 1, past: { count: 2, hours: 1.5 }, exam: "2026-12-20", today: "2026-12-07" };

describe("study templates (TODO 'Before more days' D1)", () => {
  it("makes the parts with their rules, ordered by dates", () => {
    let n = 0;
    const parts = studyParts({ id: "alp", color: "#f472b6" }, kit, () => `p${n++}`);
    const { writeBy, reviewFrom, pastFrom } = studyDates(kit);
    expect(writeBy).toBe("2026-12-14");
    expect(reviewFrom).toBe("2026-12-15");
    expect(pastFrom).toBe("2026-12-17");
    expect(parts.map((p) => p.name)).toEqual([
      "Flashcards writing: section 1", "Problems: section 1", "Flashcards writing: section 2", "Problems: section 2", "Flashcards writing: section 3", "Problems: section 3",
      "Flashcards review: section 1", "Flashcards review: section 2", "Flashcards review: section 3", "Past exam 1", "Past exam 2",
    ]);
    expect(parts.every((p) => p.parent === "alp")).toBe(true);
    const review = parts.find((p) => p.name.startsWith("Flashcards review"))!;
    expect(review).toMatchObject({ start: "2026-12-15", deadline: "2026-12-19", spread: 2, maxPerDay: 0.75, minSession: 0.25 });
    expect(parts.find((p) => p.name === "Past exam 1")).toMatchObject({ start: "2026-12-17", sitting: { min: 1.5, max: 1.5 } });
    expect(studyHours(kit)).toBe(15);
  });

  it("never dates anything before today or on the exam day", () => {
    const soon = { ...kit, exam: "2026-12-09" };
    const d = studyDates(soon);
    for (const x of Object.values(d)) expect(x >= "2026-12-07" && x <= "2026-12-08").toBe(true);
  });

  it("plans: past exams in one sitting, reviews never two days running", async () => {
    const p = emptyPlan("2026-12-07");
    p.horizon.end = "2026-12-20";
    p.capacity.weekday = [5, 5, 5, 5, 5, 5, 5];
    delete p.capacity.weekGrid;
    p.work = [{ id: "alp", name: "ALP", color: "#f472b6", demand: { kind: "fixed", hours: 0 } }];
    let n = 0;
    p.work.push(...studyParts(p.work[0], kit, () => `p${n++}`));
    const s = await schedule(PlanInputSchema.parse(p), createNodeSolver());
    expect(s.issues.filter((i) => i.severity === "error")).toEqual([]);
    s.buckets.forEach((b, bi) => {
      const days = s.days.filter((_, di) => s.alloc[bi][di] > 1e-9);
      if (b.name.startsWith("Past exam")) {
        expect(days).toHaveLength(1);
        expect(days[0].date >= "2026-12-17").toBe(true);
      }
      if (b.name.startsWith("Flashcards review")) for (let i = 1; i < days.length; i++) expect(Date.parse(days[i].date) - Date.parse(days[i - 1].date)).toBeGreaterThanOrEqual(2 * 864e5);
    });
  });
});
