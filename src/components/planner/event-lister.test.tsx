import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO, addDays } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { refOf } from "@/core/date-ref";
import type { PlanInput, Work } from "@/core/schema";
import { taskDayRefs } from "@/logic/typed-fields";
import { DateField } from "./fields";
import { paletteRows, type PaletteCtx } from "@/logic/palette-rows";

const today = todayISO();

function planWith(): PlanInput {
  const p = emptyPlan(today);
  p.horizon.end = addDays(today, 90);
  p.events = [
    { id: "a", title: "Algebra", category: "exam", start: "09:00", end: "11:00", date: addDays(today, 30) },
    { id: "b", title: "Networks", category: "exam", start: "09:00", end: "11:00", date: addDays(today, 40) },
  ];
  p.markers = [{ id: "m", date: addDays(today, 50), title: "Grades", kind: "other" }];
  p.work = [{ id: "t", name: "Essay", color: "#60a5fa", demand: { kind: "fixed", hours: 2 } }];
  return p;
}

function Deadline() {
  const [plan, setPlan] = useState<PlanInput>(planWith);
  const w = plan.work[0];
  const set = (fn: (x: Work) => void) =>
    setPlan((p) => {
      const c = structuredClone(p);
      fn(c.work[0]);
      return c;
    });
  return (
    <>
      <DateField value={w.deadline ?? ""} onChange={() => {}} aria-label="Deadline" refs={taskDayRefs(plan, w, "deadline", set)} />
      <output data-testid="w">{JSON.stringify({ deadline: w.deadline, ref: refOf(w, "deadline") })}</output>
    </>
  );
}
const key = (el: Element, k: string) => act(() => void fireEvent.keyDown(el, { key: k }));

describe("Browse… from a date field", () => {
  it("F4 opens the lister with what was typed; the moving keys and Enter give the date and keep following it", async () => {
    render(<Deadline />);
    act(() => void fireEvent.click(screen.getByLabelText("Deadline")));
    const box = screen.getByLabelText("Type a day");
    act(() => void fireEvent.change(box, { target: { value: "exams" } }));
    key(box, "F4");
    const search = await screen.findByLabelText("Search events and markers");
    expect((search as HTMLInputElement).value).toBe("exams");
    expect(within(screen.getByRole("listbox", { name: "Events and markers" })).getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("Algebra"), expect.stringContaining("Networks")]);
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(JSON.parse(screen.getByTestId("w").textContent!)).toEqual({ deadline: addDays(today, 40), ref: { kind: "event", id: "b" } });
  });
});

describe("a relative date typed in the deadline field", () => {
  it("next week is its Sunday, typed or by the button", () => {
    render(<Deadline />);
    const sunday = addDays(today, 13 - ((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7));
    const deadline = () => JSON.parse(screen.getByTestId("w").textContent!).deadline;
    const open = () => act(() => void fireEvent.click(screen.getByLabelText("Deadline")));
    const type = (text: string) => {
      open();
      const box = screen.getByLabelText("Type a day");
      act(() => void fireEvent.change(box, { target: { value: text } }));
      act(() => void fireEvent.keyDown(box, { key: "Enter", code: "Enter" }));
    };
    type("next week");
    expect(deadline()).toBe(sunday);
    type("next friday");
    expect(deadline()).toBe(addDays(sunday, -2));
    open();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Next week" })));
    expect(deadline()).toBe(sunday);
  });
});

describe("the palette's rows for an event search", () => {
  const ctx = (inputs: PlanInput): PaletteCtx => ({ inputs, log: [], today, update: () => {}, record: () => {}, close: () => {}, say: () => {}, onFind: () => {}, onBrowse: () => {} });
  const rows = (text: string) => paletteRows("results", text, ctx(planWith())).map((r) => `${r.group.split(" · ")[0]}: ${typeof r.label === "string" ? r.label : "…"}`);
  it("lists occurrences for a date or an order, and only names otherwise", () => {
    expect(rows("first exam")).toEqual(["Events: Algebra", "Events: Browse events and markers…"]);
    expect(rows("exams")).toEqual(["Events: Algebra", "Events: Networks", "Events: Browse events and markers…"]);
    expect(rows("algeb")).toEqual(["Events: Algebra"]);
    // a year outside the plan: the usual message, not an empty list
    const far = Number(today.slice(0, 4)) + 5;
    expect(rows(`exam in ${far}`)).toEqual(["Events: No events or markers there. Browse…"]);
    expect(rows(`exam ${far}`)).toEqual(["Events: No events or markers there. Browse…"]);
    expect(rows(`Report ${far}`)).toEqual([]);
    // nothing to say for a task's name that happens to hold such a word
    expect(rows("last chapter")).toEqual([]);
  });
});
