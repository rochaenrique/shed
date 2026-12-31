import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { bitesOf, splitDialog, timesOpen } from "@/logic/steps-split";
import { SplitStepsDialog } from "./steps-split";
import { StepsSection } from "./steps";

const T = todayISO();
const task = (): Work => ({ id: "r", name: "Review", color: "#888888", demand: { kind: "fixed", hours: 2 }, steps: { items: [{ id: "a", name: "Definitions" }, { id: "s", name: "Slides", max: 100 }, { id: "b", name: "Mistakes" }] } });
const api: { plan: PlanInput; log: LogEntry[] } = { plan: null!, log: [] };
function App({ first = [] }: { first?: LogEntry[] }) {
  const [plan, setPlan] = useState<PlanInput>({ ...emptyPlan(T), work: [task()] });
  const [log, setLog] = useState(first);
  useEffect(() => void Object.assign(api, { plan, log }), [plan, log]);
  const update = (fn: Mutator) =>
    setPlan((p) => {
      const d = structuredClone(p);
      return fn(d) ?? d;
    });
  const record = (es: LogEntry[]) => setLog((l) => [...l, ...es]);
  return (
    <>
      <StepsSection w={plan.work[0]} id="r" inputs={plan} log={log} set={(fn) => update((d) => void fn(d.work[0]))} record={record} today={T} color="#38bdf8" />
      <SplitStepsDialog inputs={plan} log={log} update={update} record={record} />
    </>
  );
}
const press = (name: string | RegExp) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const give = (label: string, text: string) => {
  const dialog = screen.queryByRole("dialog");
  const box = (dialog ? within(dialog) : screen).getByLabelText(label);
  act(() => void fireEvent.focus(box));
  act(() => void fireEvent.change(box, { target: { value: text } }));
  act(() => void fireEvent.blur(box));
};
const steps = () => api.plan.work[0].steps!.items.map((s) => Math.round((s.hours ?? 0) * 60));
const parts = () => api.plan.work.filter((w) => w.parent).map((w) => `${w.name} ${Math.round((w.demand as { hours: number }).hours * 60)}`);
afterEach(() => (splitDialog.open(null), timesOpen.set(false), vi.useRealTimers()));

describe("time for each item", () => {
  it("shares the task's time, says what's too much, and makes the task longer or fits them in", () => {
    render(<App />);
    expect(screen.queryByLabelText("Time for Slides")).toBeNull();
    press("Time for each item");
    // in the item's own row
    expect(screen.getByLabelText("Time for Slides").closest("li")!.querySelector('[aria-label="Name: Slides"]')).toBeTruthy();
    press("Share 2h equally");
    expect(steps()).toEqual([40, 40, 40]);
    give("Time for Slides", "1h10m");
    expect(screen.getByText("Together 2h30, the task has 2h: 30m too much.")).toBeTruthy();
    expect(screen.getByText("42s each")).toBeTruthy();
    press("Fit them in 2h");
    expect(steps()).toEqual([35, 55, 30]);
    give("Time for Mistakes", "45m");
    press("Make the task 2h15");
    expect(api.plan.work[0].demand).toMatchObject({ kind: "fixed", hours: 2.25 });
  });
});

describe("who ate on the board", () => {
  it("says who, of whom and with which end; more time in all is nobody's", () => {
    expect(bitesOf([60, 30, 30], [65, 25, 30])).toEqual([{ who: 0, from: 1, minutes: 5, head: true }]);
    expect(bitesOf([60, 30, 30], [60, 20, 40])).toEqual([{ who: 2, from: 1, minutes: 10, head: false }]);
    // one pushed on by the first eats nothing
    expect(bitesOf([60, 5, 30], [70, 5, 20])).toEqual([{ who: 0, from: 1, minutes: 10, head: true }]);
    expect(bitesOf([60, 30, 30], [60, 30, 30])).toEqual([]);
    expect(bitesOf([60, 30, 30], [90, 45, 45])).toEqual([]);
  });
});

describe("make them subtasks", () => {
  const ticked = { ...entry({ kind: "step", workId: "r", step: "a", value: 1, date: T }) };
  const half = { ...entry({ kind: "step", workId: "r", step: "s", value: 40, date: T }) };
  const open = () => {
    render(<App first={[ticked, half]} />);
    act(() => splitDialog.open("r"));
  };
  it("shares the time left between what's open; typed minutes, equal parts and more time in all", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Make them subtasks: Review" })).toBeTruthy();
    give("Time for Slides", "1h30m");
    expect(screen.getByRole("status").textContent).toContain("30m more than the task has left");
    press("Equal parts");
    give("Time in all", "3h");
    expect(screen.queryByText(/quarters of an hour/)).toBeNull();
    give("Time for Slides", "1h40m");
    give("Time for Mistakes", "1h20m");
    expect(screen.getByText("The plan goes in quarters of an hour, so it gives them 3h15 together.")).toBeTruthy();
    press("Equal parts");
    press("Make 2 subtasks, 3h");
    expect(parts()).toEqual(["Slides 90", "Mistakes 90"]);
    expect(api.plan.work[0].steps).toBeUndefined();
    // the bar went along, at 40
    const slides = api.plan.work.find((w) => w.name === "Slides")!;
    expect(slides.steps!.items[0].max).toBe(100);
    expect(api.log.some((e) => e.kind === "step" && e.workId === slides.id && e.value === 40)).toBe(true);
  });
  it("a snake eats by the arrows; a fight ends, with nobody eaten whole", () => {
    vi.useFakeTimers();
    open();
    act(() => void fireEvent.keyDown(screen.getByRole("slider", { name: "Slides, a snake" }), { key: "ArrowRight" }));
    expect(screen.getByRole("slider", { name: "Slides, a snake" }).getAttribute("aria-valuetext")).toBe("1h05");
    expect(screen.getByRole("slider", { name: "Mistakes, a snake" }).getAttribute("aria-valuetext")).toBe("55m");
    press("Let them fight");
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByRole("button", { name: "Let them fight" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make 2 subtasks, 2h" })).toBeTruthy();
  });
});
