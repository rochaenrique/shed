import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { pickIn } from "./pick-in-test";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { samePlan } from "@/core/slots";
import { createNodeSolver } from "@/core/solver-node";
import { gridFromWeekday } from "@/core/week-grid";
import { selectTask } from "@/logic/selection";
import { rangeCommand, SlotBar, useTimeRange } from "./slot-bar";

const today = todayISO();
const DAY = addDays(today, 1);

function plan(): PlanInput {
  const p = emptyPlan(today);
  p.horizon.end = addDays(today, 6);
  p.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9);
  p.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
  p.work = [
    { id: "a", name: "Alpha", color: "#111111", demand: { kind: "fixed", hours: 16 }, deadline: addDays(today, 4) },
    { id: "b", name: "Beta", color: "#222222", demand: { kind: "fixed", hours: 12 }, deadline: addDays(today, 5) },
    { id: "c", name: "Gamma", color: "#333333", demand: { kind: "fixed", hours: 6 }, deadline: addDays(today, 6) },
  ];
  return p;
}

let latest: PlanInput;
let updates = 0;
// The panel over a plan, planned again after each change, with the range held as Today and the Week hold it
function Harness({ start = plan() }: { start?: PlanInput }) {
  const [history, setHistory] = useState<PlanInput[]>([start]);
  const inputs = history[history.length - 1];
  useEffect(() => void (latest = inputs), [inputs]);
  const [sched, setSched] = useState<Schedule | null>(null);
  useEffect(() => {
    let on = true;
    void schedule(inputs, createNodeSolver()).then((s) => on && setSched(s));
    return () => void (on = false);
  }, [inputs]);
  const update = (fn: (d: PlanInput) => PlanInput | void) => {
    updates++;
    setHistory((h) => {
      const d = structuredClone(h[h.length - 1]);
      return [...h, fn(d) ?? d];
    });
  };
  const [range, setRange] = useTimeRange({ inputs, sched, log: [], update });
  useEffect(() => setRange({ id: "r", date: DAY, start: 9 * 60, end: 12 * 60 }), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {range && sched && <SlotBar key={range.id} inputs={inputs} sched={sched} log={[]} update={update} range={range} onRange={setRange} onClose={() => setRange(null)} undo={() => setHistory((h) => h.slice(0, -1))} canUndo={history.length > 1} />}
      <output data-testid="range">{range ? `${range.start}-${range.end}` : "closed"}</output>
      <button type="button" onClick={() => update((d) => void (d.work[1].name = "Renamed"))}>
        elsewhere
      </button>
    </>
  );
}
const rangeText = () => screen.getByTestId("range").textContent;
const press = (el: HTMLElement) => act(() => void fireEvent.click(el));
const inside = () => within(screen.getByRole("list", { name: "In this range" }));
const sw = (name: string) => screen.getByRole("switch", { name: `${name} in this range` });
const open = async (p?: PlanInput) => {
  render(<Harness start={p} />);
  await screen.findByRole("list", { name: "In this range" }, { timeout: 4000 });
  updates = 0;
};

describe("the time range panel", () => {
  it("opening it changes nothing; what's planned there is on", async () => {
    await open();
    expect(updates).toBe(0);
    const on = inside().getAllByRole("switch");
    expect(on.length).toBeGreaterThan(0);
    expect(on.every((x) => x.getAttribute("aria-checked") === "true")).toBe(true);
    press(screen.getByLabelText("Close the time range"));
    expect(rangeText()).toBe("closed");
    expect(updates).toBe(0);
  });

  it("one press per change, none to confirm: only one, one more, off again, no work", async () => {
    await open();
    press(screen.getByRole("button", { name: "Gamma" }));
    expect(latest.slots).toMatchObject([{ id: "r", kind: "focus", tasks: [{ workId: "c" }] }]);
    expect(latest.locks.filter((l) => l.slot === "r" && l.start)).toMatchObject([{ workId: "c", start: "09:00", hours: 3 }]);
    press(sw("Beta"));
    expect(latest.slots![0].tasks!.map((t) => t.workId)).toEqual(["c", "b"]);
    press(sw("Gamma"));
    expect(latest.slots![0]).toMatchObject({ tasks: [{ workId: "b" }] });
    expect(latest.slots![0].skip!.some((k) => k.workId === "c")).toBe(true);
    press(screen.getByRole("switch", { name: "No work here" }));
    expect(latest.slots![0].kind).toBe("clear");
    expect(latest.locks.some((l) => l.slot === "r")).toBe(false);
    // and still open
    expect(screen.getByLabelText("Time range")).toBeTruthy();
    expect(updates).toBe(4);
    await waitFor(() => expect(screen.getByRole("list", { name: "Before and after" })).toBeTruthy());
  });

  it("time typed for one stays, and the others share the rest; shed can decide again", async () => {
    await open();
    press(screen.getByRole("button", { name: "Gamma" }));
    press(sw("Beta"));
    const box = screen.getByLabelText<HTMLInputElement>("Time for Gamma");
    // what shed gave it shows, not "0m"
    await waitFor(() => expect(box.value).toMatch(/^[1-9]/));
    act(() => void fireEvent.focus(box));
    act(() => void fireEvent.change(box, { target: { value: "45m" } }));
    const min = (id: string) => latest.locks.filter((l) => l.slot === "r" && l.workId === id && l.start).reduce((m, l) => m + l.hours * 60, 0);
    expect([min("c"), min("b")]).toEqual([45, 135]);
    press(screen.getByRole("button", { name: "Let shed decide" }));
    expect(latest.slots![0].tasks).toEqual([{ workId: "c" }, { workId: "b" }]);
  });

  it("Undo takes back one press at a time; Restore everything since it was opened, keeping an edit made elsewhere", async () => {
    await open();
    const was = latest;
    press(screen.getByRole("button", { name: "Gamma" }));
    press(sw("Beta"));
    press(screen.getByRole("button", { name: "Undo" }));
    expect(latest.slots![0].tasks!.map((t) => t.workId)).toEqual(["c"]);
    press(sw("Beta"));
    press(screen.getByRole("button", { name: "elsewhere" }));
    press(screen.getByRole("button", { name: "Restore" }));
    expect(latest.work[1].name).toBe("Renamed");
    expect(latest.slots).toBeUndefined();
    expect(samePlan({ ...latest, work: was.work }, was)).toBe(true);
    expect(screen.getByRole("button", { name: "Restore" })).toHaveProperty("disabled", true);
    // and Restore is one step Undo takes back
    press(screen.getByRole("button", { name: "Undo" }));
    expect(latest.slots![0].tasks!.map((t) => t.workId)).toEqual(["c", "b"]);
  });

  it("new times change a range in use in the plan; before that they're only the panel's", async () => {
    await open();
    pickIn("Range end", "13:00");
    expect(rangeText()).toBe(`${9 * 60}-${13 * 60}`);
    expect(updates).toBe(0);
    // a start past the end stops 15 minutes before it
    pickIn("Range start", "18:00");
    expect(rangeText()).toBe(`${13 * 60 - 15}-${13 * 60}`);
    pickIn("Range start", "10:00");
    press(screen.getByRole("button", { name: "Gamma" }));
    pickIn("Range end", "12:00");
    expect(latest.slots![0]).toMatchObject({ start: "10:00", end: "12:00" });
    expect(rangeText()).toBe(`${10 * 60}-${12 * 60}`);
    press(screen.getByRole("button", { name: "Undo" }));
    expect(rangeText()).toBe(`${10 * 60}-${13 * 60}`);
  });

  it("a task at a set time stays; a block you fixed is let go by its switch, and Restore brings it back", async () => {
    const p = plan();
    p.work.push({ id: "s", name: "Set", color: "#444444", demand: { kind: "fixed", hours: 1 }, setTime: { date: DAY, start: "09:00" } } as PlanInput["work"][number]);
    p.locks.push({ workId: "a", date: DAY, hours: 1, start: "10:00" });
    await open(p);
    expect(sw("Set").getAttribute("aria-disabled") === "true" || sw("Set").hasAttribute("data-disabled")).toBe(true);
    press(sw("Alpha"));
    expect(latest.locks.some((l) => l.workId === "a" && l.start === "10:00")).toBe(false);
    press(screen.getByRole("button", { name: "Restore" }));
    expect(samePlan(latest, p)).toBe(true);
  });

  it("every action is a command too, on the selected task", async () => {
    await open();
    act(() => selectTask("c"));
    act(() => void rangeCommand("range-only"));
    expect(latest.slots![0].tasks).toEqual([{ workId: "c" }]);
    act(() => void rangeCommand("range-toggle"));
    expect(latest.slots![0].tasks ?? []).toEqual([]);
    act(() => void rangeCommand("range-none"));
    expect(latest.slots![0].kind).toBe("clear");
    act(() => void rangeCommand("range-restore"));
    expect(latest.slots).toBeUndefined();
    act(() => selectTask(null));
  });
});
