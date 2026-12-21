import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { sendMenu } from "@/lib/desktop-events";
import { COMMANDS } from "./commands";
import { hiddenCategories, showAllCategories } from "./routine-filter";
import { WeekPattern } from "./week-pattern";

function Harness({ start }: { start: PlanInput }) {
  const [plan, setPlan] = useState(start);
  return (
    <>
      <WeekPattern
        inputs={plan}
        update={(fn) =>
          setPlan((p) => {
            const d = structuredClone(p);
            return fn(d) ?? d;
          })
        }
      />
      <output data-testid="events">{JSON.stringify(plan.events)}</output>
    </>
  );
}

function plan(): PlanInput {
  const p = emptyPlan("2027-01-11");
  const all = [0, 1, 2, 3, 4, 5, 6];
  p.events = [
    { id: "lunch", title: "Lunch", category: "meal", start: "12:00", end: "12:45", weekdays: all },
    { id: "bike", title: "Bike ride", category: "sport", start: "18:00", end: "19:00", weekdays: [0, 2] },
    { id: "stretch", title: "Stretch", category: "sport", start: "07:00", end: "07:10", weekdays: [1] },
  ];
  return p;
}
const blocks = (id: string) => document.querySelectorAll(`[data-event-block="${id}"]`).length;
const events = () => JSON.parse(screen.getByTestId("events").textContent!) as PlanInput["events"];

beforeEach(() => {
  localStorage.clear();
  act(() => showAllCategories());
});

describe("the Routine calendar's filter", () => {
  it("hides a category from the calendar, remembers it outside the plan, and shows all again", () => {
    render(<Harness start={plan()} />);
    expect(blocks("lunch")).toBe(7);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /^Show/ })));
    const group = screen.getByRole("group", { name: "Show these kinds" });
    act(() => void fireEvent.click(within(group).getByRole("button", { name: /meal/ })));
    expect(blocks("lunch")).toBe(0);
    expect(blocks("bike")).toBe(2);
    expect(localStorage.getItem("shed.routineHidden")).toBe('["meal"]');
    // the plan itself is untouched
    expect(events()).toHaveLength(3);
    act(() => void fireEvent.click(within(group).getByRole("button", { name: "Show all" })));
    expect(blocks("lunch")).toBe(7);
    expect(hiddenCategories().size).toBe(0);
  });

  it("starts from what was saved, and the palette command shows everything", () => {
    localStorage.setItem("shed.routineHidden", '["meal","sport"]');
    render(<Harness start={plan()} />);
    expect(blocks("lunch") + blocks("bike")).toBe(0);
    expect(COMMANDS.some((c) => c.id === "routine-show-all")).toBe(true);
    act(() => sendMenu("routine-show-all"));
    expect(blocks("lunch")).toBe(7);
    expect(blocks("bike")).toBe(2);
  });
});

describe("an event shown as a marker", () => {
  it("toggles from the editor and from the palette command, and draws a flag", () => {
    render(<Harness start={plan()} />);
    expect(document.querySelector("[data-marker]")).toBeNull();
    act(() => void fireEvent.click(document.querySelector('[data-event-block="stretch"]')!));
    const box = screen.getByRole("checkbox", { name: "Show as a marker" });
    act(() => void fireEvent.click(box));
    expect(events().find((e) => e.id === "stretch")!.marker).toBe(true);
    expect(document.querySelectorAll('[data-marker][data-event-block="stretch"]').length).toBe(1);
    // the same from the palette's command
    expect(COMMANDS.some((c) => c.id === "routine-marker")).toBe(true);
    act(() => sendMenu("routine-marker"));
    expect(events().find((e) => e.id === "stretch")!.marker).toBeUndefined();
    expect(document.querySelector("[data-marker]")).toBeNull();
    act(() => sendMenu("routine-marker"));
    expect(document.querySelectorAll("[data-marker]").length).toBe(1);
  });
});
