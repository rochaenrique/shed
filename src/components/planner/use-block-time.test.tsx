import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { gridFromWeekday } from "@/core/week-grid";
import { ConfirmHost } from "./confirm";
import { useBlockTime } from "./use-block-time";
import { type BlockTime } from "@/logic/block-time";

const today = todayISO();
const DAY = addDays(today, 1);
const at = (start: number, end: number) => ({ date: DAY, start: start * 60, end: end * 60 });

function plan(patch: (p: PlanInput) => void): PlanInput {
  const p = emptyPlan(today);
  p.horizon.end = addDays(today, 6);
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9);
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = [{ id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 6 }, deadline: addDays(today, 5) }];
  p.locks.push({ workId: "a", date: DAY, hours: 1, start: "12:00" }, { workId: "a", date: DAY, hours: 0 });
  patch(p);
  return p;
}

let latest: PlanInput;
let time: BlockTime;
let updates = 0;
function Harness({ start }: { start: PlanInput }) {
  const [inputs, setInputs] = useState(start);
  const [sched, setSched] = useState<Schedule | null>(null);
  useEffect(() => void (latest = inputs), [inputs]);
  useEffect(() => {
    let on = true;
    void schedule(inputs, createNodeSolver()).then((s) => on && setSched(s));
    return () => void (on = false);
  }, [inputs]);
  const t = useBlockTime({ inputs, sched, log: [], update: (fn) => (updates++, setInputs((p) => { const d = structuredClone(p); return fn(d) ?? d; })), resolve: () => {}, name: () => "Alpha", undo: () => setInputs(start) });
  useEffect(() => void (time = t.time));
  return (
    <>
      <output data-testid="ready">{sched ? "yes" : "no"}</output>
      {t.dialog}
      <ConfirmHost />
    </>
  );
}
const open = async (patch: (p: PlanInput) => void = () => {}) => {
  render(<Harness start={plan(patch)} />);
  await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("yes"), { timeout: 4000 });
  updates = 0;
};
const run = (fn: () => unknown) => act(async () => void fn());
const press = (name: string | RegExp) => run(() => fireEvent.click(screen.getByRole("button", { name })));
const pin = () => latest.locks.find((l) => l.workId === "a" && l.date === DAY && l.start);

describe("changing one block's time", () => {
  it("longer with nothing in the way: at once, said with Undo", async () => {
    await open();
    await run(() => time.by("a", at(12, 13), 30));
    expect(pin()).toMatchObject({ start: "12:00", hours: 1.5 });
    expect(updates).toBe(1);
    expect(screen.getByTestId("block-note").textContent).toContain("12:00–13:30, 30m longer");
    await press("Undo");
    expect(pin()).toMatchObject({ hours: 1 });
    expect(screen.queryByTestId("block-note")).toBeNull();
  });

  it("a flexible event: asks before it moves, pushing first; one change in all", async () => {
    await open((p) => p.events.push({ id: "l", title: "Lunch", category: "meal", start: "13:00", end: "13:30", date: DAY, flex: { earlier: 0, later: 60 } }));
    await run(() => time.by("a", at(12, 13), 30));
    expect(updates).toBe(0);
    expect(screen.getByRole("dialog").textContent).toContain("30m more pushes Lunch to 13:30 (30m later)");
    await press(/Push it to 13:30/);
    expect(updates).toBe(1);
    expect(latest.eventChanges).toMatchObject([{ eventId: "l", start: "13:30", end: "14:00" }]);
    expect(pin()).toMatchObject({ hours: 1.5 });
  });

  it("a class: stopping before it comes first; Cancel changes nothing", async () => {
    await open((p) => p.events.push({ id: "c", title: "Class", category: "class", start: "13:15", end: "14:00", date: DAY }));
    await run(() => time.by("a", at(12, 13), 30));
    const choices = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(choices.findIndex((t) => t.startsWith("Stop at 13:15"))).toBeLessThan(choices.findIndex((t) => t.startsWith("Move Class to 13:30")));
    await press("Cancel");
    expect(updates).toBe(0);
    await run(() => time.by("a", at(12, 13), 30));
    await press(/^Stop at 13:15/);
    expect(pin()).toMatchObject({ hours: 1.25 });
    expect(latest.eventChanges).toEqual([]);
  });

  it("shorter on its last day asks where the rest goes", async () => {
    await open((p) => Object.assign(p.work[0], { demand: { kind: "fixed", hours: 1 }, deadline: DAY }));
    await run(() => time.by("a", at(12, 13), -30));
    expect(screen.getByRole("dialog").textContent).toContain("there may not be time for it later");
    await press(/This is all it needs/);
    expect(latest.work[0].demand).toMatchObject({ hours: 0.5 });
    expect(pin()).toMatchObject({ hours: 0.5 });
  });

  it("the editor: a length, a change or an end, and what it will be", async () => {
    await open();
    await run(() => time.open("a", at(12, 13)));
    const box = screen.getByLabelText("Length");
    const says = () => screen.getByTestId("block-time-preview").textContent;
    for (const [text, said] of [["+30m", "12:00–13:30, 1h30 (30m longer)"], ["until 14:00", "12:00–14:00, 2h (1h longer)"], ["45m", "12:00–12:45, 45m (15m shorter)"]]) {
      act(() => void fireEvent.change(box, { target: { value: text } }));
      expect(says()).toBe(said);
    }
    act(() => void fireEvent.change(box, { target: { value: "nope" } }));
    expect(screen.getByRole("button", { name: "Change it" })).toHaveProperty("disabled", true);
    act(() => void fireEvent.change(box, { target: { value: "+30m" } }));
    await press("Change it");
    expect(pin()).toMatchObject({ hours: 1.5 });
  });
});
