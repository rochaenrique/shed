import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, viewLog, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { stepAskDropped, stepsNow } from "@/logic/steps";
import { StepAsk, StepRing, StepsSection } from "./steps";

const D = "2026-12-07";
const task = (extra: Partial<Work> = {}): Work => ({ id: "r", name: "Review", color: "#888888", demand: { kind: "fixed", hours: 4 }, ...extra });
const api: { plan: PlanInput; log: LogEntry[] } = { plan: null!, log: [] };
let clock = 0;
function Panel({ w, first = [], id = "r" }: { w: Work; first?: LogEntry[]; id?: string }) {
  const [plan, setPlan] = useState<PlanInput>({ ...emptyPlan(D), work: [w] });
  const [log, setLog] = useState(first);
  useEffect(() => void Object.assign(api, { plan, log }), [plan, log]);
  // one after another, whatever the clock says
  const record = (es: LogEntry[]) => setLog((l) => [...l, ...es.map((e) => ({ ...e, at: Date.now() + ++clock }))]);
  const set = (fn: (w: Work) => void) =>
    setPlan((p) => {
      const d = structuredClone(p);
      fn(d.work[0]);
      return d;
    });
  return (
    <>
      <StepsSection w={plan.work[0]} id={id} inputs={plan} log={log} set={set} record={record} today={D} color="#38bdf8" />
      <StepAsk inputs={plan} log={log} record={record} today={D} onOpen={() => {}} />
    </>
  );
}
const items = () => stepsNow(api.plan.work, api.log, "r")?.items.map((s) => `${s.id}${s.bar ? ` ${s.value}/${s.max}` : s.done ? " x" : ""}`);
const press = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const type = (label: string, text: string, key = "Enter") => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
  if (key) act(() => void fireEvent.keyDown(screen.getByLabelText(label), { key }));
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 0));
  stepAskDropped.set(null);
});
afterEach(() => vi.useRealTimers());

describe("a task's checklist, in its panel", () => {
  it("is made by typing, a bar by one press, and marked by a tick or a number", () => {
    render(<Panel w={task()} />);
    type("New item", "Exercises");
    type("New item", "Slides 0/40");
    press("Add a bar");
    expect(items()).toEqual(["exercises", "slides 0/40", "item 0/100"]);
    act(() => void fireEvent.click(screen.getByRole("checkbox", { name: "Tick: Exercises" })));
    type("Now at: Slides", "30");
    type("Out of: Slides", "60");
    expect(items()).toEqual(["exercises x", "slides 30/60", "item 0/100"]);
    act(() => void fireEvent.keyDown(screen.getByLabelText("Now at: Slides"), { key: "ArrowUp" }));
    expect(items()![1]).toBe("slides 31/60");
    press("Remove: Progress");
    act(() => void fireEvent.keyDown(screen.getByLabelText("Name: Slides"), { key: "ArrowUp", altKey: true }));
    expect(items()).toEqual(["slides 31/60", "exercises x"]);
  });

  it("everything ticked offers to finish the task, and never does it alone", () => {
    render(<Panel w={task({ steps: { items: [{ id: "a", name: "A" }] } })} />);
    expect(screen.queryByRole("button", { name: /finish the task/ })).toBeNull();
    act(() => void fireEvent.click(screen.getByRole("checkbox", { name: "Tick: A" })));
    expect(viewLog(api.log).done.size).toBe(0);
    press(/finish the task/);
    expect(viewLog(api.log).done.has("r")).toBe(true);
  });

  it("on a repeating task says whether it starts again", () => {
    render(<Panel w={task({ repeat: { every: 7 }, steps: { items: [{ id: "a", name: "A" }] } })} id="r@2026-12-07" />);
    act(() => void fireEvent.click(screen.getByRole("switch", { name: "Starts again each time" })));
    expect(api.plan.work[0].steps!.again).toBe(false);
  });
});

describe("the line after a check-in", () => {
  const steps = { items: [{ id: "slides", name: "Slides", max: 40 }, { id: "ex", name: "Exercises" }] };
  const did = [{ ...entry({ kind: "checkin", workId: "r", date: D, hours: 1, block: "09:00" }), at: new Date(2026, 11, 7, 9, 58).getTime() }];
  it("moves the bar by a press and ticks an item; × puts it away", () => {
    render(<Panel w={task({ steps })} first={did} />);
    const line = () => within(screen.getByRole("group", { name: "How far is Review" }));
    act(() => void fireEvent.click(line().getByRole("button", { name: "+10" })));
    act(() => void fireEvent.click(line().getByRole("button", { name: "+5" })));
    act(() => void fireEvent.click(line().getByRole("button", { name: "Exercises" })));
    expect(items()).toEqual(["slides 15/40", "ex x"]);
    // ticks nothing by itself, and finishing is offered only once all is
    expect(line().queryByRole("button", { name: /finish/ })).toBeNull();
    press("Not now");
    expect(screen.queryByRole("group", { name: "How far is Review" })).toBeNull();
  });
});

it("the ring goes grey when nothing was marked for a while", () => {
  render(<StepRing part={0.5} stale color="#38bdf8" title="marked 50%" />);
  expect(screen.getByRole("img", { name: "marked 50%" }).dataset.stale).toBe("true");
});
