import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import { TaskEditor } from "./task-editor";

/** The ring at the top of the Selection view: how far a task is, set with it when it has no checklist. */
const today = todayISO();
const state: { plan: PlanInput; log: LogEntry[] } = { plan: null!, log: [] };
function Panel({ work, log: first = [] }: { work: Partial<Work>; log?: LogEntry[] }) {
  const [plan, setPlan] = useState<PlanInput>({ ...emptyPlan(today), work: [{ id: "t", name: "Read", color: "#3366cc", demand: { kind: "fixed", hours: 4 }, ...work } as Work] });
  const [log, setLog] = useState(first);
  Object.assign(state, { plan, log });
  return <TaskEditor workId="t" inputs={plan} sched={null} log={log} update={(fn) => setPlan((p) => { const d = structuredClone(p); return fn(d) ?? d; })} record={setLog} onClose={() => {}} />;
}
const ring = () => screen.getByRole("slider", { name: "How far is Read" });
const marks = () => state.log.filter((e) => e.kind === "step").map((e) => ("value" in e ? e.value : null));
const press = (k: string) => act(() => void fireEvent.keyDown(ring(), { key: k }));
const lift = (k: string) => act(() => void fireEvent.keyUp(ring(), { key: k }));

describe("the progress ring", () => {
  it("with the keys: held down it only shows it, let go it is one mark, on a bar made for it", () => {
    render(<Panel work={{}} />);
    press("PageUp");
    press("PageUp");
    press("ArrowUp");
    expect(ring().getAttribute("aria-valuetext")).toContain("21%");
    expect(marks()).toEqual([]);
    lift("ArrowUp");
    expect(marks()).toEqual([21]);
    expect(state.plan.work[0].steps!.items).toMatchObject([{ max: 100 }]);
    expect(ring().getAttribute("aria-valuenow")).toBe("21");
    press("End");
    lift("End");
    expect(marks().at(-1)).toBe(100);
    expect(state.plan.work[0].steps!.items).toHaveLength(1);
  });

  it("pulled: a quarter round is a quarter, one mark when it's let go; the middle isn't the ring, and Esc leaves it as it was", () => {
    render(<Panel work={{}} />);
    const el = ring();
    const box = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) };
    el.getBoundingClientRect = () => box;
    el.querySelector("svg")!.getBoundingClientRect = () => box;
    const at = (type: "pointerDown" | "pointerMove" | "pointerUp", x: number, y: number) => act(() => void fireEvent[type](el, { clientX: x, clientY: y, button: 0, buttons: type === "pointerUp" ? 0 : 1, pointerId: 1 }));
    at("pointerDown", 52, 50);
    at("pointerUp", 52, 50);
    expect(marks()).toEqual([]);
    at("pointerDown", 60, 12);
    at("pointerMove", 90, 50);
    expect(el.getAttribute("aria-valuenow")).toBe("25");
    expect(marks()).toEqual([]);
    at("pointerUp", 90, 50);
    expect(marks()).toEqual([25]);
    at("pointerDown", 50, 90);
    press("Escape");
    at("pointerUp", 50, 90);
    expect(marks()).toEqual([25]);
  });

  it("with a checklist it only shows how much is ticked, and says why it can't be pulled", () => {
    const steps = { items: [{ id: "a", name: "One" }, { id: "b", name: "Two" }] };
    render(<Panel work={{ steps }} log={[entry({ kind: "step", workId: "t", step: "a", value: 1, date: today })]} />);
    expect(screen.queryByRole("slider", { name: /How far is/ })).toBeNull();
    const img = screen.getByTestId("progress-ring");
    expect(img.getAttribute("role")).toBe("img");
    expect(img.textContent).toContain("50%");
    expect(img.getAttribute("aria-label")).toMatch(/Can't be pulled: /);
    act(() => void fireEvent.pointerDown(img, { clientX: 10, clientY: 10, button: 0, pointerId: 1 }));
    act(() => void fireEvent.keyDown(img, { key: "End" }));
    expect(marks()).toEqual([1]);
    expect(state.plan.work[0].steps).toEqual(steps);
  });
});
