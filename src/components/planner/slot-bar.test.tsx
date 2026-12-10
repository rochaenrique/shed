import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { SlotBar } from "./slot-bar";

const today = todayISO();
type Range = { date: string; start: number; end: number };

// The time range bar over a plan and a range held in state, as Today holds them
function Harness() {
  const [plan, setPlan] = useState<PlanInput>(() => emptyPlan(today));
  const [range, setRange] = useState<Range | null>({ date: today, start: 14 * 60, end: 16 * 60 });
  if (!range) return <output data-testid="closed" />;
  return (
    <>
      <SlotBar inputs={plan} sched={null} log={[]} update={(fn) => setPlan((p) => { const d = structuredClone(p); return fn(d) ?? d; })} range={range} onRange={setRange} onClose={() => setRange(null)} />
      <output data-testid="range">{`${range.start}-${range.end}`}</output>
      <output data-testid="slots">{JSON.stringify(plan.slots ?? [])}</output>
    </>
  );
}
const range = () => screen.getByTestId("range").textContent;
const slots = () => JSON.parse(screen.getByTestId("slots").textContent!);

describe("the time range bar", () => {
  it("grows and shrinks the range, never below 15 minutes", () => {
    render(<Harness />);
    act(() => void fireEvent.change(screen.getByLabelText("Range end"), { target: { value: "17:00" } }));
    expect(range()).toBe(`${14 * 60}-${17 * 60}`);
    act(() => void fireEvent.change(screen.getByLabelText("Range start"), { target: { value: "15:00" } }));
    expect(range()).toBe(`${15 * 60}-${17 * 60}`);
    // a start past the end stops 15 minutes before it
    act(() => void fireEvent.change(screen.getByLabelText("Range start"), { target: { value: "18:00" } }));
    expect(range()).toBe(`${17 * 60 - 15}-${17 * 60}`);
  });

  it("Clear shows what it will do first; Cancel changes nothing, Apply keeps the range", () => {
    render(<Harness />);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /Clear/ })));
    expect(screen.getByLabelText("Slot preview")).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(screen.queryByLabelText("Slot preview")).toBeNull();
    expect(slots()).toEqual([]);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /Clear/ })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
    expect(slots()).toHaveLength(1);
    expect(slots()[0]).toMatchObject({ date: today, start: "14:00", end: "16:00" });
  });

  it("closes", () => {
    render(<Harness />);
    act(() => void fireEvent.click(screen.getByLabelText("Close the time range")));
    expect(screen.getByTestId("closed")).toBeTruthy();
  });
});
