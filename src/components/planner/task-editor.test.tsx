import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { TaskEditor } from "./task-editor";

// The task panel over a plan held in state, as the planner holds it
function Harness({ start }: { start: PlanInput }) {
  const [plan, setPlan] = useState(start);
  return (
    <>
      <TaskEditor workId="m" inputs={plan} sched={null} log={[]} update={(fn) => setPlan((p) => { const d = structuredClone(p); return fn(d) ?? d; })} record={() => {}} onClose={() => {}} />
      <output data-testid="plan">{JSON.stringify(plan.work)}</output>
    </>
  );
}
const today = todayISO();
function meeting(): PlanInput {
  const p = emptyPlan(today);
  p.work = [{ id: "m", name: "Week 1 meeting", color: "#888", demand: { kind: "fixed", hours: 1 }, setTime: { date: today, start: "22:00" } } as PlanInput["work"][number]];
  return p;
}
const saved = () => JSON.parse(screen.getByTestId("plan").textContent!)[0];

describe("the task panel", () => {
  it("\"Done once it's over\" sets and clears doneWhenOver", () => {
    render(<Harness start={meeting()} />);
    const box = screen.getByLabelText(/Done once it/) as HTMLInputElement;
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBe(true);
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBeUndefined();
  });

  it("shows where the task sits and moves it to the top level's end with ↓", () => {
    const p = meeting();
    p.work.push({ ...p.work[0], id: "n", name: "Other" });
    render(<Harness start={p} />);
    expect(screen.getByText(/Top level · 1 of 2/)).toBeTruthy();
    act(() => void fireEvent.click(screen.getByLabelText("Move down")));
    expect(screen.getByText(/Top level · 2 of 2/)).toBeTruthy();
  });
});
