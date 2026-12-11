import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { parsePlanText, planToText } from "./plan-text";
import { schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const solver = createNodeSolver();

function plan(spread?: number): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  p.work = [
    { id: "rev", name: "Flashcards review", color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, maxPerDay: 0.5, minSession: 0.25, ...(spread && { spread }) },
    { id: "big", name: "Essay", color: "#f472b6", demand: { kind: "fixed", hours: 20 } },
  ];
  return PlanInputSchema.parse(p);
}
const daysWith = (s: Awaited<ReturnType<typeof schedule>>) => s.days.filter((_, di) => s.alloc[0][di] > 1e-9).map((d) => d.date);

describe("spaced sittings (TODO 'Before more days' D2)", () => {
  it("never puts time on two days within `spread` days, and still gives all of it", async () => {
    const s = await schedule(plan(2), solver);
    const ds = daysWith(s);
    expect(s.alloc[0].reduce((a, h) => a + h, 0)).toBeCloseTo(3);
    for (let i = 1; i < ds.length; i++) expect((Date.parse(ds[i]) - Date.parse(ds[i - 1])) / 864e5).toBeGreaterThanOrEqual(2);
    const s3 = await schedule(plan(3), solver);
    const d3 = daysWith(s3);
    for (let i = 1; i < d3.length; i++) expect((Date.parse(d3[i]) - Date.parse(d3[i - 1])) / 864e5).toBeGreaterThanOrEqual(3);
  });

  it("is inherited, and written as 'spread: every 2 days'", () => {
    const p = plan();
    p.work = [
      { id: "g", name: "Reviews", color: "#60a5fa", demand: { kind: "fixed", hours: 0 }, spread: 2 },
      { id: "s1", name: "Section 1", color: "#60a5fa", parent: "g", demand: { kind: "fixed", hours: 1 } },
    ];
    const text = planToText(p);
    expect(text).toContain("spread: every 2 days");
    const back = parsePlanText(text, { palette: ["#60a5fa"], newId: () => "n" });
    expect(back.ok && back.value.work.find((w) => w.name === "Reviews")?.spread).toBe(2);
    const bad = parsePlanText(text.replace("every 2 days", "often"), { palette: ["#60a5fa"], newId: () => "n" });
    expect(!bad.ok && bad.errors.join(" ")).toMatch(/spread is like "every 2 days"/);
  });
});
