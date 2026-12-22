import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { GeneratesList } from "./event-generates";

function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.events = [{ id: "trip", title: "Trip", category: "travel", date: "2026-12-12", start: "14:00", end: "16:00", generates: [{ name: "Call", hours: 0.5, from: 0, to: 0, edge: "end" }] }];
  return p;
}
function Harness({ over }: { over?: Partial<PlanInput["events"][number]> }) {
  const [p, setPlan] = useState(() => {
    const x = plan();
    return { ...x, events: [{ ...x.events[0], ...over }] };
  });
  const update = (fn: (d: PlanInput) => PlanInput | void) =>
    setPlan((x) => {
      const d = structuredClone(x);
      return fn(d) ?? d;
    });
  return (
    <>
      <GeneratesList e={p.events[0]} update={update} />
      <output data-testid="plan">{JSON.stringify(p.events[0].generates ?? null)}</output>
    </>
  );
}
const gens = () => JSON.parse(screen.getByTestId("plan").textContent!) as { id: string; name: string; from: number; to: number; edge?: string }[] | null;

describe("Generates tasks in the event editor", () => {
  it("adds, edits and removes rows; a legacy row keeps its position as its name", () => {
    render(<Harness />);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /Add a task/ })));
    expect(gens()!.map((g) => [g.id.startsWith("g") ? "new" : g.id, g.name, g.from, g.edge])).toEqual([["0", "Call", 0, "end"], ["new", "Pack", -1, "start"]]);
    const pack = screen.getByRole("group", { name: "Task Pack" });
    act(() => void fireEvent.change(pack.querySelector("input[aria-label=Days]")!, { target: { value: "3" } }));
    act(() => void fireEvent.change(pack.querySelector("select[aria-label='From the start or the end']")!, { target: { value: "end" } }));
    expect(gens()![1]).toMatchObject({ from: -3, to: -3, edge: "end" });
    // the first row goes: the second keeps its own id, the first's ("0") is not handed to it
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Remove task Call" })));
    expect(gens()!.map((g) => g.name)).toEqual(["Pack"]);
    expect(gens()![0].id).toMatch(/^g/);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Remove task Pack" })));
    expect(gens()).toBeNull();
  });

  it("retyping the days keeps before or after, and the day shown is the one it's planned on (an event that ends days later)", () => {
    render(<Harness over={{ start: "22:00", end: "05:00", endDay: 1, generates: [{ id: "u", name: "Unpack", hours: 1, from: 1, to: 1, edge: "end" }] }} />);
    const row = screen.getByRole("group", { name: "Task Unpack" });
    expect(row.textContent).toContain("→ Dec 14");
    const days = row.querySelector<HTMLInputElement>("input[aria-label=Days]")!;
    act(() => void fireEvent.change(days, { target: { value: "" } }));
    expect(days.value).toBe("");
    act(() => void fireEvent.change(days, { target: { value: "2" } }));
    expect(gens()![0]).toMatchObject({ from: 2, to: 2, edge: "end" });
    act(() => void fireEvent.change(days, { target: { value: "0" } }));
    act(() => void fireEvent.change(days, { target: { value: "3" } }));
    expect(gens()![0]).toMatchObject({ from: 3, to: 3 });
  });
});
