import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { dayRanges } from "@/core/week-grid";
import { resetKeys } from "./keymap";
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
      <output data-testid="grid">{JSON.stringify(plan.capacity.weekGrid ?? null)}</output>
    </>
  );
}

function plan(): PlanInput {
  const p = emptyPlan("2027-01-11");
  // 8h a day from 09:00 (the grid the week starts from)
  p.capacity.weekday = [8, 8, 8, 8, 8, 0, 0];
  delete p.capacity.weekGrid;
  return p;
}
const grid = () => JSON.parse(screen.getByTestId("grid").textContent!) as string[] | null;
const press = (el: Element, key: string, shiftKey = false) => act(() => void fireEvent.keyDown(el, { key, code: key, shiftKey }));

beforeEach(() => resetKeys());

describe("the Week grid by keys", () => {
  it("erase: the cursor starts at Mon 09:00, Shift+Down stretches the range, Space applies it", () => {
    render(<Harness start={plan()} />);
    act(() => void fireEvent.click(screen.getByRole("radio", { name: /Erase free time/ })));
    const g = screen.getByRole("grid", { name: "Week grid" });
    act(() => g.focus());
    for (let i = 0; i < 3; i++) press(g, "ArrowDown", true);
    press(g, " ");
    // 09:00–11:00 erased: Monday is free 11:00–17:00 (half-hour cells 22–34)
    expect(dayRanges(grid()![0])).toEqual([[22, 34]]);
    expect(dayRanges(grid()![1])).toEqual([[18, 34]]);
  });

  it("paint across days: Shift+Right takes in Tuesday, Enter applies", () => {
    render(<Harness start={plan()} />);
    act(() => void fireEvent.click(screen.getByRole("radio", { name: /Paint free time/ })));
    const g = screen.getByRole("grid", { name: "Week grid" });
    act(() => g.focus());
    // up to 07:00 on Monday, then a range to 08:00 on Tuesday
    for (let i = 0; i < 4; i++) press(g, "ArrowUp");
    press(g, "ArrowDown", true);
    press(g, "ArrowRight", true);
    press(g, "Enter");
    // 07:00–08:00 painted on both; 08:00–09:00 was never in it
    const painted = [
      [14, 16],
      [18, 34],
    ];
    expect(dayRanges(grid()![0])).toEqual(painted);
    expect(dayRanges(grid()![1])).toEqual(painted);
    expect(dayRanges(grid()![2])).toEqual([[18, 34]]);
  });

  it("Esc drops the range: Space then paints only the cursor's cell", () => {
    render(<Harness start={plan()} />);
    act(() => void fireEvent.click(screen.getByRole("radio", { name: /Erase free time/ })));
    const g = screen.getByRole("grid", { name: "Week grid" });
    act(() => g.focus());
    press(g, "ArrowDown", true);
    press(g, "ArrowDown", true);
    press(g, "Escape");
    press(g, " ");
    // only 10:00–10:30 erased
    expect(dayRanges(grid()![0])).toEqual([
      [18, 20],
      [21, 34],
    ]);
  });

  it("add: Space on a range opens a new time for that day", () => {
    render(<Harness start={plan()} />);
    const g = screen.getByRole("grid", { name: "Week grid" });
    act(() => g.focus());
    press(g, "ArrowRight");
    press(g, "ArrowDown", true);
    press(g, " ");
    expect(screen.getByLabelText("New time").textContent).toMatch(/Tue/);
    expect([...screen.getByLabelText("New time").querySelectorAll("input")].map((i) => i.value)).toEqual(expect.arrayContaining(["09:00", "10:00"]));
    expect(grid()).toBeNull();
  });
});
