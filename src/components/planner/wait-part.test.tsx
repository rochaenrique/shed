import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput, Work } from "@/core/schema";
import type { Mutator } from "@/logic/session";
import { MovedParts, StartNow } from "./waiting-note";
import { WorkDetails } from "./work-panel";

/** Waiting for part of a task, in the panel of the one that waits. */
const task = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours }, ...extra });
const api: { plan: PlanInput } = { plan: null! };
function Panel({ work, log = [], of = "Exams" }: { work: Work[]; log?: LogEntry[]; of?: string }) {
  const [plan, setPlan] = useState<PlanInput>({ ...emptyPlan(todayISO()), work });
  useEffect(() => void (api.plan = plan), [plan]);
  const update = (fn: Mutator) =>
    setPlan((p) => {
      const d = structuredClone(p);
      return fn(d) ?? d;
    });
  return (
    <>
      <MovedParts inputs={plan} update={update} of="Exams" />
      <StartNow inputs={plan} log={log} update={update} id={of} />
      <WorkDetails work={plan.work.find((w) => w.id === "Exams")!} inputs={plan} update={update} isParent={false} log={log} record={() => {}} />
      <button onClick={() => update((d) => void (d.work[0].demand = { kind: "fixed", hours: 8 }))}>longer</button>
    </>
  );
}
const waits = () => api.plan.work[1].afterPart?.Review;
const press = (name: string) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
const amount = () => within(screen.getByRole("group", { name: "How much of Review" }));

describe("waiting for part of a task, in the panel", () => {
  it("goes from all to half in two presses, then first, then a typed amount, and back to all", () => {
    render(<Panel work={[task("Review", 4), task("Exams", 3, { after: ["Review"] })]} />);
    press("How much of Review: all");
    press("Half");
    expect(waits()).toEqual({ hours: 2, percent: 50 });
    act(() => void fireEvent.click(amount().getByRole("switch", { name: "Then this goes first" })));
    expect(waits()).toEqual({ hours: 2, percent: 50, first: true });
    const input = amount().getByLabelText("How much");
    fireEvent.change(input, { target: { value: "later" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(waits()!.hours).toBe(2);
    fireEvent.change(input, { target: { value: "1h30" } });
    expect(amount().getByText("= 1h30 of 4h")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(waits()).toEqual({ hours: 1.5, first: true });
    press("How much of Review: 1h30");
    press("All");
    expect(waits()).toBeUndefined();
    expect(api.plan.work[1].after).toEqual(["Review"]);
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
    fireEvent.blur(amount().getByLabelText("How much"));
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
