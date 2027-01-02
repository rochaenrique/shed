import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput, Work } from "@/core/schema";
import { actionRows, type PaletteCtx } from "@/logic/palette-rows";
import { StopField } from "./repeat-stop-field";
import { TaskEditor } from "./task-editor";

const today = todayISO();
const start = addDays(today, -14);
const day = (n: number) => addDays(start, 7 * n);
const plan = (o: Partial<Work> = {}): PlanInput => {
  const p = emptyPlan(start);
  p.horizon.end = addDays(today, 200);
  p.work = [{ id: "t", name: "Plants", color: "#888", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 }, start, ...o }];
  return p;
};
let plans: PlanInput;
function Harness({ from, children }: { from: PlanInput; children: (p: PlanInput, update: (fn: (d: PlanInput) => PlanInput | void) => void) => React.ReactNode }) {
  const [p, setP] = useState(from);
  useEffect(() => { plans = p; }, [p]);
  return <>{children(p, (fn) => setP((x) => { const d = structuredClone(x); return fn(d) ?? d; }))}</>;
}
const field = (from = plan()) => render(<Harness from={from}>{(p, update) => <StopField w={p.work[0]} inputs={p} update={update} />}</Harness>);
const change = (label: string, value: string) => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const deadline = () => plans.work[0].deadline;

describe("Stops, in a repeating task's settings", () => {
  it("by times, by the one picked, some after it, and never", () => {
    field();
    expect(screen.getByText("Never stops")).toBeTruthy();
    change("Stops repeating", "times");
    change("After how many times", "4");
    expect(deadline()).toBe(addDays(day(3), 6));
    expect(screen.getByText(/\(4 times\), 2 to come/)).toBeTruthy();
    change("Stops repeating", "one");
    change("The last one", day(5));
    expect(deadline()).toBe(addDays(day(5), 6));
    change("Stops repeating", "after");
    change("After the one on", day(4));
    change("How many after it", "3");
    expect(deadline()).toBe(addDays(day(7), 6));
    change("Stops repeating", "never");
    expect(deadline()).toBeUndefined();
  });

  it("typed: says what it means before it's set, and what it can't read", () => {
    field();
    change("Stop at, as text", "2 more");
    // today is one of them
    expect(screen.getByText(/Last one .*\(4 times\)/)).toBeTruthy();
    expect(deadline()).toBeUndefined();
    act(() => void fireEvent.click(screen.getByText("Set")));
    expect(deadline()).toBe(addDays(day(3), 6));
    change("Stop at, as text", "blah");
    expect(screen.queryByText("Set")).toBeNull();
    expect(screen.getByText(/Can't read/)).toBeTruthy();
  });
});

/** From the panel's ⋯. */
function fromMenu(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  fireEvent.click(screen.getByText(name));
}

describe("on an occurrence", () => {
  const editor = (id: string) => render(<Harness from={plan()}>{(p, update) => <TaskEditor workId={id} inputs={p} sched={null} log={[]} update={update} record={() => {}} onClose={() => {}} />}</Harness>);
  it("the last one keeps it; this and later doesn't", () => {
    editor(`t@${day(4)}`);
    fromMenu("Make it the last one");
    expect(deadline()).toBe(addDays(day(4), 6));
    fromMenu("Remove this and later");
    expect(deadline()).toBe(addDays(day(3), 6));
  });

  it("a task that doesn't repeat has neither", () => {
    render(<Harness from={plan({ repeat: undefined })}>{(p, update) => <TaskEditor workId="t" inputs={p} sched={null} log={[]} update={update} record={() => {}} onClose={() => {}} />}</Harness>);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "More actions" })));
    expect(screen.getByRole("button", { name: /^Delete/ })).toBeTruthy();
    expect(screen.queryByText("Make it the last one")).toBeNull();
  });

  it("the palette's actions, typed or not", () => {
    let p = plan();
    const say = vi.fn();
    const ctx = { today, inputs: p, log: [], update: (fn: (d: PlanInput) => void) => { const d = structuredClone(p); fn(d); p = d; }, say, close: () => {}, record: () => {}, onFind: () => {} } as unknown as PaletteCtx;
    const rows = (w: Work, text = "") => actionRows(w, null, text, ctx, () => {});
    const occ = { ...p.work[0], id: `t@${day(4)}`, repeat: undefined, parent: "t" } as Work;
    expect(rows(occ).map((r) => r.key)).toEqual(expect.arrayContaining(["a-stop-here", "a-stop-before"]));
    const typed = rows(occ, "2 after this").find((r) => r.key === "a-set-stop")!;
    typed.onPick();
    expect(p.work[0].deadline).toBe(addDays(day(6), 6));
    rows(p.work[0], "after 3").find((r) => r.key === "a-set-stop")!.onPick();
    expect(p.work[0].deadline).toBe(addDays(day(2), 6));
    expect(say).toHaveBeenLastCalledWith(expect.stringContaining("3 times"));
  });
});
