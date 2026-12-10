import { act, render } from "@testing-library/react";
import { useCallback, useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { shareEqual } from "@/core/replan";
import type { PlanInput, Work } from "@/core/schema";

// every render of a row calls useDraftText with its task's name: count them per name
const renders = new Map<string, number>();
vi.mock("./use-draft-text", async (orig) => {
  const real = await orig<typeof import("./use-draft-text")>();
  return {
    ...real,
    useDraftText: ((value: string, ...rest: unknown[]) => {
      renders.set(value, (renders.get(value) ?? 0) + 1);
      return (real.useDraftText as (...a: unknown[]) => unknown)(value, ...rest);
    }) as typeof real.useDraftText,
  };
});
const { WorkPanel } = await import("./work-panel");

const task = (id: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 } });
// the harness's update, to change the plan from the test
const api: { change: (fn: (p: PlanInput) => void) => void } = { change: () => {} };

// Projects' outline over a plan held in state, as the planner holds it
function Harness() {
  const [plan, setPlan] = useState<PlanInput>(() => ({ ...emptyPlan(todayISO()), work: [task("Alpha"), task("Beta"), task("Gamma")] }));
  // as use-planner does: unchanged tasks stay the same objects (shareEqual)
  const update = useCallback((fn: (p: PlanInput) => unknown) => setPlan((p) => {
    const d = structuredClone(p);
    fn(d);
    return shareEqual(p, d);
  }), []);
  useEffect(() => void (api.change = update), [update]);
  return <WorkPanel inputs={plan} update={update} results={undefined} />;
}

describe("a row in Projects (WorkRow)", () => {
  it("re-renders when its task changes, and not when a sibling does", () => {
    render(<Harness />);
    expect(renders.get("Beta")).toBeGreaterThan(0);
    renders.clear();
    act(() => api.change((p) => void (p.work[1].demand = { kind: "fixed", hours: 3 })));
    expect(renders.get("Beta")).toBeGreaterThan(0);
    expect(renders.get("Alpha") ?? 0).toBe(0);
    expect(renders.get("Gamma") ?? 0).toBe(0);
  });
});
