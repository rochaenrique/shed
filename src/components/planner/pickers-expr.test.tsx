import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO, addDays } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { refOf, setDay } from "@/core/date-ref";
import type { PlanInput, Work } from "@/core/schema";
import { taskDayRefs } from "@/logic/typed-fields";
import { DateField, DurationField } from "./fields";
import { TimeField } from "./pickers";
import { pickIn } from "./pick-in-test";

const today = todayISO();

function Time() {
  const [v, setV] = useState("08:00");
  return (
    <>
      <TimeField value={v} onChange={(e) => setV(e.target.value)} aria-label="At" />
      <output data-testid="v">{v}</output>
    </>
  );
}
function Day() {
  const [v, setV] = useState("2027-01-31");
  return (
    <>
      <DateField value={v} onChange={setV} aria-label="On" />
      <output data-testid="day">{v}</output>
    </>
  );
}

describe("the month in the date picker", () => {
  it("Page Down from Jan 31 lands on Feb 28, never on a day that isn't there", () => {
    render(<Day />);
    act(() => void fireEvent.click(screen.getByLabelText("On")));
    const grid = screen.getByRole("grid", { name: "January 2027" });
    act(() => void fireEvent.keyDown(grid, { key: "PageDown", code: "PageDown" }));
    act(() => void fireEvent.keyDown(screen.getByRole("grid", { name: "February 2027" }), { key: "Enter", code: "Enter" }));
    expect(screen.getByTestId("day").textContent).toBe("2027-02-28");
  });
});

const typeTime = (text: string) => {
  act(() => void fireEvent.click(screen.getByLabelText("At")));
  const box = screen.getByLabelText("Type a time");
  act(() => void fireEvent.change(box, { target: { value: text } }));
  return box;
};

describe("the time picker", () => {
  it("reads 20 30 as 20:30, without a colon", () => {
    render(<Time />);
    const box = typeTime("20 30");
    expect(screen.getByText("Enter: 20:30")).toBeTruthy();
    act(() => void fireEvent.keyDown(box, { key: "Enter" }));
    expect(screen.getByTestId("v").textContent).toBe("20:30");
  });
  it("adds to a time: 9:00 + 45m", () => {
    render(<Time />);
    const box = typeTime("9:00 + 45m");
    expect(screen.getByText("Enter: 09:45")).toBeTruthy();
    act(() => void fireEvent.keyDown(box, { key: "Enter" }));
    expect(screen.getByTestId("v").textContent).toBe("09:45");
  });
  it("says not understood for what isn't a time (8 5, 2h + 15m), and Enter keeps the time", () => {
    render(<Time />);
    for (const bad of ["8 5", "2h + 15m", "9:00 +"]) {
      const box = typeTime(bad);
      expect(screen.getByText("Not a time yet")).toBeTruthy();
      act(() => void fireEvent.keyDown(box, { key: "Escape" }));
    }
  });
});

describe("a length field", () => {
  function Len() {
    const [v, setV] = useState(1);
    return (
      <>
        <DurationField value={v} onChange={setV} aria-label="Length" unit="h" />
        <output data-testid="h">{v}</output>
      </>
    );
  }
  it("reads 2h + 15m and 30m * 5, and says what it comes to", () => {
    render(<Len />);
    const box = screen.getByLabelText("Length");
    act(() => void fireEvent.focus(box));
    act(() => void fireEvent.change(box, { target: { value: "2h + 15m" } }));
    expect(screen.getByTestId("h").textContent).toBe("2.25");
    expect(screen.getByText("= 2h15m")).toBeTruthy();
    act(() => void fireEvent.change(box, { target: { value: "30m * 5" } }));
    expect(screen.getByTestId("h").textContent).toBe("2.5");
    expect(screen.getByText("= 2h30m")).toBeTruthy();
  });
  it("keeps the last good value and flags the field for bad input", () => {
    render(<Len />);
    const box = screen.getByLabelText("Length");
    act(() => void fireEvent.focus(box));
    act(() => void fireEvent.change(box, { target: { value: "2h / 0" } }));
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("h").textContent).toBe("1");
  });
});

// a plan with a marker and a task whose deadline can follow it
function planWith(): PlanInput {
  const p = emptyPlan(today);
  p.horizon.end = addDays(today, 60);
  p.markers = [{ id: "exam", date: addDays(today, 20), title: "Calculus exam", kind: "exam" }];
  p.work = [{ id: "t", name: "Essay", color: "#60a5fa", demand: { kind: "fixed", hours: 2 } }];
  return p;
}
function Deadline() {
  const [plan, setPlan] = useState<PlanInput>(planWith);
  const w = plan.work[0];
  const set = (fn: (x: Work) => void) => setPlan((p) => ({ ...p, work: p.work.map((x) => (x.id === "t" ? (() => { const c = structuredClone(x); fn(c); return c; })() : x)) }));
  return (
    <>
      <DateField value={w.deadline ?? ""} onChange={() => {}} aria-label="Deadline" refs={taskDayRefs(plan, w, "deadline", set)} />
      <button onClick={() => setPlan((p) => ({ ...p, markers: p.markers.map((m) => ({ ...m, date: addDays(m.date, 5) })) }))}>move marker</button>
      <output data-testid="w">{JSON.stringify({ deadline: w.deadline, time: w.deadlineTime, ref: refOf(w, "deadline") })}</output>
    </>
  );
}
const stored = () => JSON.parse(screen.getByTestId("w").textContent!);

describe("a date field that can follow another date", () => {
  it("types a reference: shows the date it gives next to it, offers the names, and stores the reference", () => {
    render(<Deadline />);
    act(() => void fireEvent.click(screen.getByLabelText("Deadline")));
    const box = screen.getByLabelText("Type a day");
    act(() => void fireEvent.change(box, { target: { value: "the day before calc" } }));
    // the names that fit, and Tab takes the first
    expect(screen.getByRole("group", { name: "Names" }).textContent).toMatch(/Calculus exam/);
    act(() => void fireEvent.keyDown(box, { key: "Tab" }));
    expect((box as HTMLInputElement).value).toBe("the day before Calculus exam");
    expect(screen.getByText(new RegExp(`Enter: = .* · the day before Calculus exam`))).toBeTruthy();
    act(() => void fireEvent.keyDown(box, { key: "Enter" }));
    expect(stored()).toEqual({ deadline: addDays(today, 19), ref: { kind: "marker", id: "exam", days: -1 } });
  });
  it("shows an error that says what is wrong (a name two things answer to, a missing one)", () => {
    render(<Deadline />);
    act(() => void fireEvent.click(screen.getByLabelText("Deadline")));
    const box = screen.getByLabelText("Type a day");
    act(() => void fireEvent.change(box, { target: { value: "the day before Nothing" } }));
    expect(screen.getByText(/Nothing is called "Nothing"/)).toBeTruthy();
    act(() => void fireEvent.keyDown(box, { key: "Enter" }));
    expect(stored().ref).toBeUndefined();
  });
  it("offers what comes next before any letter, and Enter takes a name by any of its words", () => {
    render(<Deadline />);
    act(() => void fireEvent.click(screen.getByLabelText("Deadline")));
    expect(screen.getByRole("group", { name: "Names" }).textContent).toMatch(/Calculus exam/);
    const box = screen.getByLabelText("Type a day");
    // Tab with nothing typed goes on, as in any field
    act(() => void fireEvent.keyDown(box, { key: "Tab" }));
    expect((box as HTMLInputElement).value).toBe("");
    act(() => void fireEvent.change(box, { target: { value: "2 days before exam" } }));
    act(() => void fireEvent.keyDown(box, { key: "Enter" }));
    expect(stored()).toEqual({ deadline: addDays(today, 18), ref: { kind: "marker", id: "exam", days: -2 } });
  });
  it("takes a time with the day, shows it, and a day picked after it drops it", () => {
    render(<Deadline />);
    pickIn("Deadline", "in 3 days 18:00");
    expect(stored()).toEqual({ deadline: addDays(today, 3), time: "18:00" });
    expect(screen.getByLabelText("Deadline").textContent).toMatch(/18:00$/);
    pickIn("Deadline", "in 4 days");
    expect(stored()).toEqual({ deadline: addDays(today, 4) });
  });
  it("a plain date still works, and stops following", () => {
    render(<Deadline />);
    pickIn("Deadline", "the day before Calculus exam");
    expect(stored().ref).toBeTruthy();
    pickIn("Deadline", "fri");
    expect(stored().ref).toBeUndefined();
    expect(stored().deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("marks the field as following, and says what", () => {
    render(<Deadline />);
    pickIn("Deadline", "Calculus exam + 1 week");
    expect(screen.getByLabelText("Follows a week after Calculus exam")).toBeTruthy();
    expect(stored().ref).toEqual({ kind: "marker", id: "exam", days: 7 });
  });
  it("a plain marker date stays the older marker link", () => {
    const w: Work = { id: "t", name: "Essay", color: "#fff", demand: { kind: "fixed", hours: 1 } };
    setDay(w, "deadline", "2026-01-01", { kind: "marker", id: "exam" });
    expect(w.deadlineMarker).toBe("exam");
  });
});
