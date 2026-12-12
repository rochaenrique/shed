import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { TaskEditor } from "./task-editor";

// The task panel over a plan held in state, as the planner holds it
function Harness({ start }: { start: PlanInput }) {
  const [plan, setPlan] = useState(start);
  return (
    <>
      <TaskEditor workId="m" inputs={plan} sched={null} log={[]} update={(fn) => setPlan((p) => { const d = structuredClone(p); return fn(d) ?? d; })} record={() => {}} onClose={() => {}} />
      <output data-testid="plan">{JSON.stringify(plan.work)}</output>
    </>
  );
}
const today = todayISO();
function meeting(): PlanInput {
  const p = emptyPlan(today);
  p.work = [{ id: "m", name: "Week 1 meeting", color: "#888", demand: { kind: "fixed", hours: 1 }, setTime: { date: today, start: "22:00" } } as PlanInput["work"][number]];
  return p;
}
const saved = () => JSON.parse(screen.getByTestId("plan").textContent!)[0];

describe("the task panel", () => {
  it("\"Done once it's over\" sets and clears doneWhenOver", () => {
    render(<Harness start={meeting()} />);
    const box = screen.getByLabelText(/Done once it/) as HTMLInputElement;
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBe(true);
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBeUndefined();
  });

  it("shows where the task sits and moves it to the top level's end with ↓", () => {
    const p = meeting();
    p.work.push({ ...p.work[0], id: "n", name: "Other" });
    render(<Harness start={p} />);
    expect(screen.getByText(/Top level · 1 of 2/)).toBeTruthy();
    act(() => void fireEvent.click(screen.getByLabelText("Move down")));
    expect(screen.getByText(/Top level · 2 of 2/)).toBeTruthy();
  });

  it("moves past the first task of its project into the project above (↑), and shows where it is", () => {
    const p = meeting();
    const g = (id: string, parent?: string) => ({ id, name: id, color: "#888", demand: { kind: "fixed" as const, hours: parent ? 1 : 0 }, ...(parent && { parent }) });
    p.work = [g("Thesis"), g("Read", "Thesis"), g("Admin"), { ...p.work[0], parent: "Admin" }, g("Taxes", "Admin")];
    render(<Harness start={p} />);
    expect(screen.getByText(/Admin · 1 of 2/)).toBeTruthy();
    act(() => void fireEvent.click(screen.getByLabelText("Move up")));
    expect(screen.getByText(/Thesis · 2 of 2/)).toBeTruthy();
    // the top of the list: nothing above
    act(() => void fireEvent.click(screen.getByLabelText("Move up")));
    expect((screen.getByLabelText("Move up") as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds study parts for an exam in one change; the task's own time goes to the parts", () => {
    const p = emptyPlan(today);
    p.work = [{ id: "m", name: "ALP", color: "#f472b6", demand: { kind: "fixed", hours: 6 } }];
    render(<Harness start={p} />);
    const form = screen.getByRole("group", { name: "Study plan" });
    const set = (label: string, v: string) => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value: v } }));
    set("Sections", "2");
    set("Past exams", "1");
    expect(form.textContent).toMatch(/Its own 6h is replaced by the parts/);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Add the parts" })));
    const work = JSON.parse(screen.getByTestId("plan").textContent!) as PlanInput["work"];
    expect(work[0].demand).toEqual({ kind: "fixed", hours: 0 });
    expect(work.slice(1).map((w) => w.name)).toEqual(["Flashcards writing: section 1", "Flashcards writing: section 2", "Flashcards review: section 1", "Flashcards review: section 2", "Past exam 1"]);
    expect(work.slice(1).every((w) => w.parent === "m")).toBe(true);
  });

  it("each button group is one Tab stop; arrows move inside it, and pick in a radio group", () => {
    render(<Harness start={meeting()} />);
    const bar = screen.getByRole("toolbar", { name: "Task actions" });
    const buttons = [...bar.querySelectorAll("button")];
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, ...buttons.slice(1).map(() => -1)]);
    act(() => buttons[0].focus());
    act(() => void fireEvent.keyDown(buttons[0], { key: "ArrowRight" }));
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons.map((b) => b.tabIndex)).toEqual(buttons.map((_, i) => (i === 1 ? 0 : -1)));
    const radios = screen.getByRole("radiogroup", { name: "When it happens" }).querySelectorAll<HTMLElement>('[role="radio"]');
    const checked = [...radios].findIndex((r) => r.getAttribute("aria-checked") === "true");
    expect([...radios].filter((r) => r.tabIndex === 0)).toEqual([radios[checked]]);
  });
});
