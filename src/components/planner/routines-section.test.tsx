import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { dayRanges } from "@/core/week-grid";
import { resetKeys } from "@/logic/keymap";
import { RoutinesPanel } from "./routines-section";
import { ScheduleView } from "./schedule-view";

function plan(): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon = { start: "2026-12-07", end: "2026-12-27" };
  p.capacity.weekday = [8, 8, 8, 8, 8, 0, 0];
  delete p.capacity.weekGrid;
  p.events = [{ id: "bike", title: "Ride", category: "bike", weekdays: [5], start: "09:00", end: "12:00" }];
  p.routines = [{ id: "trip", name: "Trip", tz: "America/Sao_Paulo", pauses: ["bike"] }];
  return p;
}

function Harness({ start, schedule = false }: { start: PlanInput; schedule?: boolean }) {
  const [p, setPlan] = useState(start);
  const update = (fn: (d: PlanInput) => PlanInput | void) =>
    setPlan((x) => {
      const d = structuredClone(x);
      return fn(d) ?? d;
    });
  return (
    <>
      {schedule ? <ScheduleView inputs={p} update={update} /> : <RoutinesPanel inputs={p} update={update} />}
      <output data-testid="plan">{JSON.stringify(p)}</output>
    </>
  );
}
const current = () => JSON.parse(screen.getByTestId("plan").textContent!) as PlanInput;
const press = (el: Element, key: string, shiftKey = false) => act(() => void fireEvent.keyDown(el, { key, code: key, shiftKey }));

beforeEach(() => resetKeys());

describe("Setup → Routine", () => {
  it("lists the routines, Default first, and edits a routine's own week on the week grid", () => {
    render(<Harness start={plan()} />);
    const tabs = screen.getByRole("tablist", { name: "Routines" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual([expect.stringMatching(/^Default/), expect.stringMatching(/^Trip/)]);
    act(() => void fireEvent.click(within(tabs).getByRole("tab", { name: /Trip/ })));
    // Trip has Default's week until painted; erasing 09:00–11:00 on Monday gives it its own
    act(() => void fireEvent.click(screen.getByRole("radio", { name: /Erase free time/ })));
    const g = screen.getByRole("grid", { name: "Week grid" });
    act(() => g.focus());
    for (let i = 0; i < 3; i++) press(g, "ArrowDown", true);
    press(g, " ");
    const p = current();
    expect(p.capacity.weekGrid).toBeUndefined();
    expect(dayRanges(p.routines![0].week!.weekGrid![0])).toEqual([[22, 34]]);
    expect(p.routines![0].week!.weekday[0]).toBe(6);
    // the plan-wide ride it pauses isn't on its week
    expect(screen.queryByText("Ride")).toBeNull();
  });

  it("moves an event from every routine to one only, and copies it to another", () => {
    const p = plan();
    p.events.push({ id: "so", title: "SO", category: "class", weekdays: [1], start: "09:00", end: "11:00" });
    p.routines!.push({ id: "jan", name: "Jan" });
    function Focused() {
      const [x, setPlan] = useState(p);
      const update = (fn: (d: PlanInput) => PlanInput | void) => setPlan((y) => { const d = structuredClone(y); return fn(d) ?? d; });
      return (
        <>
          <RoutinesPanel inputs={x} update={update} focus={{ eventId: "so", n: 1 }} />
          <output data-testid="plan">{JSON.stringify(x)}</output>
        </>
      );
    }
    render(<Focused />);
    const belongs = screen.getByLabelText<HTMLSelectElement>("Belongs to");
    expect(belongs.value).toBe("*");
    // copy to Jan: a new event of Jan's, the original stays shared
    act(() => void fireEvent.change(screen.getByLabelText("Copy to routine"), { target: { value: "jan" } }));
    expect(current().events.filter((e) => e.title === "SO").map((e) => e.routine)).toEqual([undefined, "jan"]);
    expect(screen.getByText(/Copied to Jan/)).toBeTruthy();
    // only the Default routine: off Trip's and Jan's days, still on this grid
    act(() => void fireEvent.change(belongs, { target: { value: "default" } }));
    expect(current().events.find((e) => e.id === "so")!.routine).toBe("default");
    expect(screen.getByLabelText<HTMLSelectElement>("Belongs to").value).toBe("default");
    // moved to Trip: it leaves Default's grid, so the editor closes
    act(() => void fireEvent.change(screen.getByLabelText("Belongs to"), { target: { value: "trip" } }));
    expect(current().events.find((e) => e.id === "so")!.routine).toBe("trip");
    expect(screen.queryByLabelText("Belongs to")).toBeNull();
  });

  it("marks shared events on another routine's grid; Leave out here takes one off its days, and the routine brings it back", () => {
    const p = plan();
    p.events.push({ id: "lunch", title: "Lunch", category: "meal", weekdays: [0, 1, 2, 3, 4], start: "14:00", end: "15:00" });
    p.events.push({ id: "own", title: "Swim", category: "sport", weekdays: [2], start: "18:00", end: "19:00", routine: "trip" });
    function Focused() {
      const [x, setPlan] = useState(p);
      const update = (fn: (d: PlanInput) => PlanInput | void) => setPlan((y) => { const d = structuredClone(y); return fn(d) ?? d; });
      return (
        <>
          <RoutinesPanel inputs={x} update={update} />
          <output data-testid="plan">{JSON.stringify(x)}</output>
        </>
      );
    }
    render(<Focused />);
    act(() => void fireEvent.click(screen.getByRole("tab", { name: /Trip/ })));
    // Trip's grid: the shared lunch is marked, its own swim isn't
    const lunch = document.querySelector('[data-event-block="lunch"]')!;
    expect(within(lunch as HTMLElement).getByLabelText("shared")).toBeTruthy();
    expect(within(document.querySelector('[data-event-block="own"]') as HTMLElement).queryByLabelText("shared")).toBeNull();
    // its own event has nothing to skip
    expect(screen.queryByRole("button", { name: "Leave out here" })).toBeNull();
    act(() => void fireEvent.click(lunch));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Leave out here" })));
    expect(current().routines![0].pauses).toEqual(["bike", "lunch"]);
    expect(document.querySelector('[data-event-block="lunch"]')).toBeNull();
    // listed under the routine's Skips; × brings it back
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Bring back Lunch" })));
    expect(current().routines![0].pauses).toEqual(["bike"]);
    expect(document.querySelector('[data-event-block="lunch"]')).not.toBeNull();
  });

  it("adds a routine by name", () => {
    render(<Harness start={plan()} />);
    act(() => void fireEvent.change(screen.getByLabelText("New routine name"), { target: { value: "Exams" } }));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Add routine" })));
    expect(current().routines!.map((r) => r.name)).toEqual(["Trip", "Exams"]);
    expect(screen.getByRole("tab", { name: /Exams/ }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("Dates: days follow a routine", () => {
  const selectDays = (from: string, steps: number) => {
    const cell = document.querySelector<HTMLElement>(`[data-day-cell="${from}"]`)!;
    act(() => cell.focus());
    for (let i = 0; i < steps; i++) press(document.activeElement ?? cell, "ArrowRight", true);
    press(cell, "Enter");
  };
  const follow = (routine: string) => {
    act(() => void fireEvent.change(screen.getByLabelText("Follows routine"), { target: { value: routine } }));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Review the change" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
  };

  it("selected days follow the routine, shown as a band; a partial overlap asks first, second or neither", () => {
    render(<Harness start={plan()} schedule />);
    selectDays("2026-12-14", 3);
    follow("trip");
    expect(current().ranges).toEqual([{ id: expect.any(String), routine: "trip", from: "2026-12-14", to: "2026-12-17" }]);
    expect(document.querySelector('[data-day-cell="2026-12-15"] [data-routine-band="Trip"]')).not.toBeNull();
    expect(document.querySelector('[data-day-cell="2026-12-18"] [data-routine-band]')).toBeNull();

    // a new routine over days that partly overlap the trip: the plan asks
    selectDays("2026-12-16", 3);
    act(() => void fireEvent.change(screen.getByLabelText("Follows routine"), { target: { value: "new" } }));
    act(() => void fireEvent.change(screen.getByLabelText("New routine's name"), { target: { value: "Family" } }));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Review the change" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
    const prompt = screen.getByRole("group", { name: "Overlap of Trip and Family" });
    expect(prompt.textContent).toMatch(/overlap on Dec 16 – Dec 17/);
    expect(within(prompt).getAllByRole("button").map((b) => b.textContent)).toEqual(["Trip", "Family", "Neither"]);
    act(() => void fireEvent.click(within(prompt).getByRole("button", { name: "Neither" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
    expect(current().overlaps).toEqual([{ a: current().ranges![0].id, b: current().ranges![1].id, pick: "neither" }]);
    expect(screen.queryByRole("group", { name: "Overlap of Trip and Family" })).toBeNull();
    expect(document.querySelector('[data-day-cell="2026-12-16"] [data-routine-band="None"]')).not.toBeNull();
  });

  it("back to Default trims the range off those days", () => {
    const p = plan();
    p.ranges = [{ id: "r", routine: "trip", from: "2026-12-14", to: "2026-12-20" }];
    render(<Harness start={p} schedule />);
    selectDays("2026-12-16", 1);
    follow("default");
    expect(current().ranges!.map((r) => [r.from, r.to])).toEqual([
      ["2026-12-14", "2026-12-15"],
      ["2026-12-18", "2026-12-20"],
    ]);
  });

  it("offers a packing task the day before a trip; nothing is added until it's accepted", () => {
    const p = plan();
    p.ranges = [{ id: "r", routine: "trip", from: "2026-12-14", to: "2026-12-20" }];
    render(<Harness start={p} schedule />);
    const offer = screen.getByRole("group", { name: "Packing for Pack for Trip" });
    expect(current().work).toEqual([]);
    act(() => void fireEvent.click(within(offer).getByRole("button", { name: "Add it" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
    expect(current().work).toMatchObject([{ name: "Pack for Trip", deadline: "2026-12-13", demand: { kind: "fixed", hours: 1 } }]);
    expect(screen.queryByRole("group", { name: /Packing for/ })).toBeNull();
  });
});

describe("Setup → Routine: cycles", () => {
  it("makes a cycle, adds to a day, and Alt+Down moves a time to the next day", async () => {
    render(<Harness start={plan()} />);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /New cycle/ })));
    let p = current();
    const first = p.events.find((e) => e.cycle)!;
    expect(first).toMatchObject({ everyDays: 4, cycle: { name: "Cycle", day: 0 } });
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Add to day 2 of Cycle" })));
    p = current();
    expect(p.events.filter((e) => e.cycle).map((e) => e.cycle!.day)).toEqual([0, 1]);
    const titles = screen.getAllByRole("textbox", { name: "Title" });
    act(() => void fireEvent.keyDown(titles[0], { key: "ArrowDown", code: "ArrowDown", altKey: true }));
    p = current();
    expect(p.events.find((e) => e.id === first.id)!.cycle!.day).toBe(1);
    // a cycle's times aren't drawn on any weekday
    expect(screen.queryByTitle(/New event 18:00/)).toBeNull();
  });
});
