import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { MovedParts, StartNow } from "./waiting-note";
import { WaitsFor } from "./task-fields";

/** Waiting for part of a task, in the panel of the one that waits. */
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours }, ...extra });
const api: { plan: PlanInput; steps: number } = { plan: null!, steps: 0 };
function Panel({ work, log = [], of = "Exams" }: { work: Work[]; log?: LogEntry[]; of?: string }) {
  const [plan, setPlan] = useState<PlanInput>({ ...emptyPlan(todayISO()), work });
  useEffect(() => void (api.plan = plan), [plan]);
  const update = (fn: Mutator) => {
    api.steps++;
    setPlan((p) => {
      const d = structuredClone(p);
      return fn(d) ?? d;
    });
  };
  return (
    <>
      <MovedParts inputs={plan} update={update} of="Exams" />
      <StartNow inputs={plan} log={log} update={update} id={of} />
      <WaitsFor work={plan.work.find((w) => w.id === "Exams")!} inputs={plan} log={log} set={(fn) => update((d) => fn(d.work.find((w) => w.id === "Exams")!))} />
      <button onClick={() => update((d) => void (d.work[0].demand = { kind: "fixed", hours: 8 }))}>longer</button>
    </>
  );
}
const waits = () => api.plan.work[1].afterPart?.Review;
const press = (name: string) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const how = () => screen.getByLabelText("How much");
const type = (v: string) => act(() => void fireEvent.change(how(), { target: { value: v } }));
const key = (el: Element, k: string, more = {}) => act(() => void fireEvent.keyDown(el, { key: k, code: k, ...more }));
const row = (name: string) => screen.getByRole("row", { name: new RegExp(name) });
const pickOf = (name: string) => row(name).querySelector<HTMLElement>("[data-row-pick]")!;
const picked = () => screen.getAllByRole("row").filter((r) => r.getAttribute("aria-selected") === "true").map((r) => r.querySelector("[data-row-pick]")!.textContent);

describe("waiting for part of a task, in the panel", () => {
  it("goes from all to half in two presses, then first, then a typed amount, and back to all", () => {
    render(<Panel work={[task("Review", 4), task("Exams", 3, { after: ["Review"] })]} />);
    press("How much of Review: all");
    press("Half");
    expect(waits()).toEqual({ hours: 2, percent: 50 });
    act(() => void fireEvent.click(screen.getByRole("switch", { name: "Then this goes first, before the rest of Review" })));
    expect(waits()).toEqual({ hours: 2, percent: 50, first: true });
    press("How much of Review: 2h (50%)");
    type("later");
    key(how(), "Enter");
    // it can't be read: the field stays, and says so
    screen.getByText(/Can’t read “later”/);
    expect(waits()!.hours).toBe(2);
    type("1h30");
    screen.getByText("= 1h30 of 4h");
    key(how(), "Enter");
    expect(waits()).toEqual({ hours: 1.5, first: true });
    press("How much of Review: 1h30");
    press("All");
    expect(waits()).toBeUndefined();
    expect(api.plan.work[1].after).toEqual(["Review"]);
  });

  const four = () => [task("Review", 4), task("Exams", 3, { after: ["Review", "Maths", "Notes", "Slides"] }), task("Maths", 6), task("Notes", 1), task("Slides", 2)];
  const parts = () => api.plan.work[1].afterPart;

  it("four rows: 50% typed once with three picked changes those three, in one step", () => {
    render(<Panel work={four()} />);
    expect(screen.getAllByRole("row")).toHaveLength(4);
    act(() => void fireEvent.click(pickOf("Review")));
    act(() => void fireEvent.click(pickOf("Notes"), { shiftKey: true }));
    expect(picked()).toEqual(["Review", "Maths", "Notes"]);
    const before = api.steps;
    key(pickOf("Notes"), "5");
    type("50%");
    // each says what it would be before it is kept
    expect(screen.getByRole("button", { name: "How much of Review: all" }).textContent).toBe("→ 2h (50%)");
    key(how(), "Enter");
    expect(parts()).toEqual({ Review: { hours: 2, percent: 50 }, Maths: { hours: 3, percent: 50 }, Notes: { hours: 0.5, percent: 50 } });
    expect(api.steps).toBe(before + 1);
    // still picked: the option goes to all of them too
    act(() => void fireEvent.click(screen.getByRole("switch", { name: /before the rest of Maths/ })));
    expect(Object.values(parts()!).every((p) => p.first)).toBe(true);
  });

  it("2h is 2h of each, and one that is shorter is waited for whole, and says so", () => {
    render(<Panel work={four()} />);
    act(() => void fireEvent.click(pickOf("Review")));
    act(() => void fireEvent.click(pickOf("Slides"), { ctrlKey: true }));
    act(() => void fireEvent.click(pickOf("Notes"), { ctrlKey: true }));
    press("How much…");
    type("2h");
    expect(screen.getByRole("button", { name: /How much of Slides/ }).textContent).toBe("→ all of it");
    key(how(), "Enter");
    expect(parts()).toEqual({ Review: { hours: 2 } });
  });

  it("the keys: arrows pick, Shift+arrows a run, Enter types, Esc leaves it, Delete stops waiting for them", () => {
    render(<Panel work={four()} />);
    act(() => pickOf("Review").focus());
    key(pickOf("Review"), "ArrowDown");
    expect(picked()).toEqual(["Maths"]);
    key(pickOf("Maths"), "ArrowDown", { shiftKey: true });
    expect(picked()).toEqual(["Maths", "Notes"]);
    key(pickOf("Notes"), "Enter");
    type("30m");
    key(how(), "Escape");
    expect(parts()).toBeUndefined();
    const before = api.steps;
    key(pickOf("Notes"), "Delete");
    expect(api.plan.work[1].after).toEqual(["Review", "Slides"]);
    expect(api.steps).toBe(before + 1);
    expect(picked()).toEqual(["Slides"]);
  });

  it("asks when the other has a new length, and keeps the hours or follows the percentage", () => {
    const work = [task("Review", 4), task("Exams", 3, { after: ["Review"], afterPart: { Review: { hours: 2, percent: 50 } } })];
    const { unmount } = render(<Panel work={work} />);
    expect(screen.queryByLabelText("Waits that a new length changes")).toBeNull();
    press("longer");
    expect(screen.getByLabelText("Waits that a new length changes").textContent).toContain("which was 50%. 50% is 4h now");
    press("Still 2h");
    expect(waits()).toEqual({ hours: 2 });
    expect(screen.queryByLabelText("Waits that a new length changes")).toBeNull();
    unmount();
    render(<Panel work={work} />);
    press("longer");
    // looking at the amount and leaving it is no answer
    press("How much of Review: 2h (50%)");
    fireEvent.blur(how());
    expect(waits()!.hours).toBe(2);
    press("50%: 4h");
    expect(waits()).toEqual({ hours: 4, percent: 50 });
  });

  it("keeps what is done as the part it waited for", () => {
    const work = [task("Review", 4), task("Exams", 3, { after: ["Review"], afterPart: { Review: { hours: 2 } } })];
    render(<Panel work={work} log={[entry({ kind: "checkin", workId: "Review", date: todayISO(), hours: 1.75, block: "10:00" })]} />);
    press("Start it now");
    expect(waits()).toEqual({ hours: 1.75 });
    expect(screen.queryByRole("button", { name: "Start it now" })).toBeNull();
  });

  it("starts now in one press, whatever is done of the other; or from the other's panel", () => {
    const work = [task("Review", 4), task("Exams", 3, { after: ["Review"] })];
    const log = [entry({ kind: "checkin", workId: "Review", date: todayISO(), hours: 1, block: "10:00" })];
    const { unmount } = render(<Panel work={work} log={log} />);
    expect(screen.getByText("1h of the 4h of Review is done.")).toBeTruthy();
    press("Start it now");
    expect(api.plan.work[1].after).toBeUndefined();
    unmount();
    render(<Panel work={work} log={log} of="Review" />);
    press("Let Exams start now");
    expect(api.plan.work[1].after).toBeUndefined();
    expect(screen.queryByText("Exams waits for this.")).toBeNull();
  });
});
