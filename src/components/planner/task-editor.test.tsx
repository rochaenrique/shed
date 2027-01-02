import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { addDays, formatShort, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry } from "@/core/log";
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

/** From the panel's ⋯. */
function fromMenu(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  fireEvent.click(screen.getByText(name));
}

describe("the task panel", () => {
  it("the name is one line to save, however many it shows on: Enter saves it, pasted line breaks are spaces", () => {
    render(<Harness start={meeting()} />);
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLTextAreaElement;
    expect(name.tagName).toBe("TEXTAREA");
    act(() => void fireEvent.change(name, { target: { value: "Prepare questions\n for the office" } }));
    expect(name.value).toBe("Prepare questions for the office");
    let went = true;
    act(() => void (went = fireEvent.keyDown(name, { key: "Enter" })));
    expect(went).toBe(false);
    expect(saved().name).toBe("Prepare questions for the office");
  });

  it("a reminder every N days counts from when it's done or stays on its dates; the one due next follows its ticks", () => {
    const p = emptyPlan(today);
    const w = { id: "m", name: "Change filter", color: "#888", demand: { kind: "fixed" as const, hours: 0 }, reminder: { minutes: 5 }, repeat: { every: 10 }, start: today };
    p.work = [w];
    const { unmount } = render(<Harness start={p} />);
    const group = () => screen.getByRole("radiogroup", { name: "The next one counts from" });
    const pick = (name: string) => act(() => void fireEvent.click(within(group()).getByRole("radio", { name })));
    expect(within(group()).getByRole("radio", { name: "On its dates" }).getAttribute("aria-checked")).toBe("true");
    pick("From when it's done");
    expect(saved().repeat).toEqual({ every: 10, fromDone: true });
    // only a last day can end it: how many there will be depends on when they're ticked
    expect(screen.queryByRole("combobox", { name: "Stops repeating" })).toBeNull();
    pick("On its dates");
    expect(saved().repeat).toEqual({ every: 10 });
    pick("From when it's done");
    act(() => void fireEvent.click(screen.getByRole("radio", { name: "On weekdays" })));
    expect(saved().repeat.fromDone).toBeUndefined();
    expect(screen.queryByRole("radiogroup", { name: "The next one counts from" })).toBeNull();
    unmount();

    // ticked 3 days ago, a week late
    p.work = [{ ...w, start: addDays(today, -10), repeat: { every: 10, fromDone: true } }];
    render(<TaskEditor workId="m" inputs={p} sched={null} log={[entry({ kind: "tick", ref: "check:m", date: addDays(today, -3) })]} update={() => {}} record={() => {}} onClose={() => {}} />);
    expect(screen.getByText(`next ${formatShort(addDays(today, 7))}`)).toBeTruthy();
  });

  it("\"Done once it's over\" sets and clears doneWhenOver", () => {
    render(<Harness start={meeting()} />);
    const box = screen.getByLabelText(/Done once it/) as HTMLInputElement;
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBe(true);
    act(() => void fireEvent.click(box));
    expect(saved().doneWhenOver).toBeUndefined();
  });

  it("keeps the five buttons in place: a block's when one is picked, grey with why when they can't be used; the rest under ⋯", () => {
    const p = meeting();
    const ran: string[] = [];
    const a = (of: "block" | "task", label: string) => ({ of, label, run: () => void ran.push(label) });
    const panel = (block?: { date: string; start: number; end: number; status?: string }) => (
      <TaskEditor workId="m" inputs={p} sched={null} log={[]} update={() => {}} record={() => {}} onClose={() => {}} block={block} blockActions={block && [a("block", "Skip"), a("block", "−15m"), a("task", "Finish the task")]} />
    );
    const { rerender } = render(panel({ date: today, start: 1320, end: 1380, status: "partial" }));
    const five = () => [...screen.getByRole("toolbar", { name: "Task actions" }).querySelectorAll<HTMLButtonElement>("button[data-act]")];
    const grey = () => five().filter((b) => b.getAttribute("aria-disabled") === "true").map((b) => b.textContent);
    expect(screen.getByTestId("selected-state").textContent).toMatch(/Partly done .*22:00–23:00/);
    expect(five().map((b) => b.dataset.act)).toEqual(["start", "done", "partly", "skip", "time"]);
    expect(grey()).toEqual(["Partly… it’s partly done", "Time… it’s partly done"]);
    act(() => void fireEvent.click(screen.getByRole("button", { name: /^Skip/ })));
    expect(ran).toEqual(["Skip"]);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "More actions" })));
    const menu = () => [...document.querySelectorAll<HTMLButtonElement>("[data-keylist] li button")].filter((b) => b.closest('[aria-label="More actions"]'));
    expect(menu().map((b) => b.querySelector("span")!.textContent)).toEqual(["This block +30m", "This block −15m", "Unfix this block", "Pomodoro for this", "Move up", "Move down", "Move to…", "Add a part", "Split by project…", "Make it a reminder", "Finish the task", "Delete"]);
    // one that can't be used is there, says why, and does nothing
    const more = menu().find((b) => b.textContent!.startsWith("This block +30m"))!;
    expect([more.getAttribute("aria-disabled"), more.textContent]).toEqual(["true", "This block +30m it’s checked in"]);
    act(() => void fireEvent.click(more));
    act(() => void fireEvent.click(menu().find((b) => b.textContent!.startsWith("This block −15m"))!));
    expect(ran).toEqual(["Skip", "−15m"]);
    rerender(panel());
    // the same five, in the same places
    expect(five().map((b) => b.dataset.act)).toEqual(["start", "done", "partly", "skip", "time"]);
    expect(grey()).toEqual(["Partly… no block picked", "Skip no block picked"]);
    act(() => void fireEvent.click(five()[3]));
    expect(ran).toEqual(["Skip", "−15m"]);
  });

  it("shows where the task sits and moves it to the top level's end with ↓", () => {
    const p = meeting();
    p.work.push({ ...p.work[0], id: "n", name: "Other" });
    render(<Harness start={p} />);
    expect(screen.getByText(/Top level · 1 of 2/)).toBeTruthy();
    fromMenu("Move down");
    expect(screen.getByText(/Top level · 2 of 2/)).toBeTruthy();
  });

  it("moves past the first task of its project into the project above (↑), and shows where it is", () => {
    const p = meeting();
    const g = (id: string, parent?: string) => ({ id, name: id, color: "#888", demand: { kind: "fixed" as const, hours: parent ? 1 : 0 }, ...(parent && { parent }) });
    p.work = [g("Thesis"), g("Read", "Thesis"), g("Admin"), { ...p.work[0], parent: "Admin" }, g("Taxes", "Admin")];
    render(<Harness start={p} />);
    expect(screen.getByText(/Admin · 1 of 2/)).toBeTruthy();
    fromMenu("Move up");
    expect(screen.getByText(/Thesis · 2 of 2/)).toBeTruthy();
    // the top of the list: nothing above
    fromMenu("Move up");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "More actions" })));
    expect(screen.getByRole("button", { name: /^Move up/ }).textContent).toContain("it’s the first");
    expect(screen.getByRole("button", { name: /^Move up/ }).getAttribute("aria-disabled")).toBe("true");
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
