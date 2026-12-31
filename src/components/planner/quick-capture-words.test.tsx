import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { EventsView } from "./list-views";
import { QuickCapture } from "./quick-capture";
import { TaskBrowser } from "./task-browser";

const today = "2026-12-21";
const plan = (): PlanInput => {
  const p = emptyPlan(today);
  p.work = [
    { id: "home", name: "Home", color: "#888", demand: { kind: "fixed", hours: 0 } },
    { id: "a", name: "Laundry", color: "#888", parent: "home", demand: { kind: "fixed", hours: 0.75 } },
  ];
  return p;
};

function Capture({ log = [] }: { log?: LogEntry[] }) {
  const [p, setP] = useState(plan);
  const [text, setText] = useState("");
  const update = (fn: (d: PlanInput) => PlanInput | void) => setP((was) => { const d = structuredClone(was); return fn(d) ?? d; });
  return (
    <>
      <input aria-label="box" value={text} onChange={(e) => setText(e.target.value)} />
      <QuickCapture inputs={p} sched={null} log={log} update={update} today={today} nowMinute={600} text={text} onText={setText} bare />
    </>
  );
}
/** the plan as it is now, for the test to read */
const Plan = ({ p }: { p: PlanInput }) => <output data-testid="plan">{JSON.stringify(p)}</output>;
const thePlan = () => JSON.parse(screen.getByTestId("plan").textContent!) as PlanInput;
const box = () => screen.getByLabelText("box") as HTMLInputElement;
const type = (value: string) => act(() => void fireEvent.change(box(), { target: { value } }));
const press = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const says = () => screen.getByLabelText("Understood").textContent;

describe("what a new task's line says", () => {
  it("× on a value takes its words out of the line", () => {
    render(<Capture />);
    type("Call the bank 30m due fri #Home !");
    press("Clear due");
    expect(box().value).toBe("Call the bank 30m #Home !");
    press("Clear takes");
    press("Clear in");
    press("Clear essential");
    expect(box().value).toBe("Call the bank");
    expect(says()).toContain("inbox");
  });

  it("× also drops what was clicked", () => {
    render(<Capture />);
    type("Call the bank");
    press("2h");
    expect(says()).toContain("takes 2h");
    press("Clear takes");
    expect(says()).not.toContain("takes");
    expect(box().value).toBe("Call the bank");
  });

  it("with nothing typed, a task done lately fills in one like it", () => {
    render(<Capture log={[{ id: "1", at: 1, kind: "done", workId: "a", date: today }]} />);
    act(() => void fireEvent.click(within(screen.getByRole("group", { name: "Recent" })).getByRole("button", { name: "Laundry" })));
    expect(box().value).toBe("Laundry ");
    expect(says()).toContain("45m");
    expect(says()).toContain("in Home, last");
  });
});

describe("adding several in a row", () => {
  it("add mode goes on to the next, and says what was added", () => {
    function Browser() {
      const [p, setP] = useState(plan);
      const update = (fn: (d: PlanInput) => PlanInput | void) => setP((was) => { const d = structuredClone(was); return fn(d) ?? d; });
      return (
        <>
          <Plan p={p} />
          <TaskBrowser open onOpenChange={() => {}} inputs={p} sched={null} log={[]} update={update} record={() => {}} onFind={() => {}} onEdit={() => {}} onUndo={() => {}} />
        </>
      );
    }
    render(<Browser />);
    const input = () => screen.getByRole("dialog").querySelector("input[aria-label]") as HTMLInputElement;
    act(() => void fireEvent.keyDown(input(), { key: "Enter", code: "Enter", ctrlKey: true }));
    for (const line of ["Buy plants 1h", "Water them 15m"]) {
      act(() => void fireEvent.change(input(), { target: { value: line } }));
      act(() => void fireEvent.keyDown(input(), { key: "Enter", code: "Enter" }));
      expect(input().value).toBe("");
      expect(screen.getByText(/^Add mode: /)).toBeTruthy();
    }
    expect(screen.getByRole("status").textContent).toContain("Added “Water them”");
    expect(thePlan().work.map((w) => w.name)).toEqual(expect.arrayContaining(["Buy plants", "Water them"]));
  });
});

describe("an event's date", () => {
  it("takes the day of something named, and doesn't follow it", () => {
    function Events() {
      const [p, setP] = useState<PlanInput>(() => ({
        ...plan(),
        events: [{ id: "e", title: "Dinner", category: "social", date: today, start: "20:00", end: "22:00" }],
        markers: [{ id: "x", title: "Calculus exam", kind: "exam", date: "2026-12-30" }],
      }));
      const update = (fn: (d: PlanInput) => PlanInput | void) => setP((was) => { const d = structuredClone(was); return fn(d) ?? d; });
      return (
        <>
          <Plan p={p} />
          <EventsView inputs={p} update={update} request={{ id: "e", n: 1 } as never} onRequestDone={() => {}} onShow={() => {}} onBrowse={() => {}} />
        </>
      );
    }
    render(<Events />);
    if (!screen.queryByLabelText("Date")) act(() => void fireEvent.click(screen.getByText("Dinner")));
    act(() => void fireEvent.click(screen.getByLabelText("Date")));
    expect(screen.getByText(/won.t follow it/)).toBeTruthy();
    const day = screen.getByLabelText("Type a day");
    act(() => void fireEvent.change(day, { target: { value: "the day before calc" } }));
    act(() => void fireEvent.keyDown(day, { key: "Enter" }));
    expect(thePlan().events[0]).toEqual({ id: "e", title: "Dinner", category: "social", date: "2026-12-29", start: "20:00", end: "22:00" });
  });
});
