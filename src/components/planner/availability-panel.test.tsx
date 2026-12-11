import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { AvailabilityPanel } from "./availability-panel";

function Harness({ start }: { start: PlanInput }) {
  const [plan, setPlan] = useState(start);
  return (
    <>
      <AvailabilityPanel
        inputs={plan}
        update={(fn) =>
          setPlan((p) => {
            const d = structuredClone(p);
            return fn(d) ?? d;
          })
        }
      />
      <output data-testid="plan">{JSON.stringify({ end: plan.horizon.end, work: plan.work.map((w) => [w.id, w.deadline ?? null]) })}</output>
    </>
  );
}
const state = () => JSON.parse(screen.getByTestId("plan").textContent!) as { end: string; work: [string, string | null][] };
const setEnd = (v: string) => act(() => void fireEvent.change(screen.getByLabelText("Horizon end"), { target: { value: v } }));

function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2026-12-20";
  p.work.push({ id: "prep", name: "Exam prep", color: "#60a5fa", demand: { kind: "fixed", hours: 4 } });
  return p;
}

describe("moving the plan's end (TODO 'Before more days' A4)", () => {
  it("asks before moving it later; the undated task stays due at the old end by default", () => {
    render(<Harness start={plan()} />);
    setEnd("2027-01-24");
    // nothing moved yet
    expect(state().end).toBe("2026-12-20");
    const review = screen.getByRole("group", { name: "Moving the end" });
    expect(review.textContent).toContain("Exam prep");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Move the end" })));
    expect(state()).toEqual({ end: "2027-01-24", work: [["prep", "2026-12-20"]] });
    expect(screen.queryByRole("group", { name: "Moving the end" })).toBeNull();
  });

  it("lets the task move with the end when unticked, and Cancel leaves everything", () => {
    render(<Harness start={plan()} />);
    setEnd("2027-01-24");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(state().end).toBe("2026-12-20");
    setEnd("2027-01-24");
    act(() => void fireEvent.click(screen.getByRole("checkbox", { name: /Keep the task with no deadline/ })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Move the end" })));
    expect(state()).toEqual({ end: "2027-01-24", work: [["prep", null]] });
  });

  it("moves an earlier end at once", () => {
    render(<Harness start={plan()} />);
    setEnd("2026-12-18");
    expect(state().end).toBe("2026-12-18");
    expect(screen.queryByRole("group", { name: "Moving the end" })).toBeNull();
  });
});
