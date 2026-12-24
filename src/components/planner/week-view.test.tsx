import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { resetKeys } from "@/logic/keymap";
import { findInView } from "./view-find";
import { WeekView } from "./week-view";

const D = "2027-01-13"; // Wednesday
let plan: PlanInput;
let sched: Schedule;
let latest: PlanInput;
const opened = vi.fn();

function Harness({ log = [] }: { log?: LogEntry[] }) {
  const [p, setP] = useState(plan);
  return (
    <WeekView
      inputs={p}
      sched={sched}
      log={log}
      update={(fn) => {
        const d = structuredClone(p);
        latest = fn(d) ?? d;
        setP(latest);
      }}
      resolve={() => {}}
      focusDate={null}
      onSelectDay={() => {}}
      onOpenTask={opened}
    />
  );
}
const blocks = () => [...document.querySelectorAll<HTMLElement>("[data-block-key]")];
const labels = () => blocks().map((b) => b.getAttribute("aria-label"));
const press = (el: Element, key: string, altKey = false) => act(() => void fireEvent.keyDown(el, { key, code: key, altKey }));

beforeEach(async () => {
  resetKeys();
  opened.mockClear();
  vi.useFakeTimers({ now: new Date(`${D}T08:00:00`), toFake: ["Date"] });
  plan = emptyPlan("2027-01-11");
  plan.horizon.end = "2027-01-17";
  plan.work = [{ id: "a", name: "Essay", color: "#ffffff", demand: { kind: "fixed", hours: 3 } }];
  const s = await schedule(plan, createNodeSolver());
  // the plan's own layout doesn't matter here: Thursday, two back-to-back blocks and one after a gap
  sched = {
    ...s,
    days: s.days.map((d) => ({ ...d, sessions: d.date === "2027-01-14" ? [{ bucketIndex: 0, start: 9, duration: 1 }, { bucketIndex: 0, start: 10, duration: 0.5 }, { bucketIndex: 0, start: 13, duration: 1.5 }] : [] })),
    alloc: [s.days.map((d) => (d.date === "2027-01-14" ? 3 : 0))],
  };
});
afterEach(() => vi.useRealTimers());

describe("back-to-back blocks in the Week", () => {
  it("are drawn as one, and opened with the blocks underneath", () => {
    render(<Harness />);
    expect(labels()).toEqual(["Essay 09:00", "Essay 13:00"]);
    expect(blocks()[0].title).toContain("09:00–10:30");
    press(blocks()[0], "Enter");
    expect(opened).toHaveBeenLastCalledWith("a", { date: "2027-01-14", start: 540, end: 630, parts: [{ start: 540, end: 600 }, { start: 600, end: 630 }] });
  });

  it("stay two when only one is checked in or pinned", () => {
    const { unmount } = render(<Harness log={[{ id: "x", at: 1, kind: "checkin", workId: "a", date: "2027-01-14", block: "09:00", hours: 1, outcome: "done" }]} />);
    expect(labels()).toEqual(["Essay 09:00", "Essay 10:00", "Essay 13:00"]);
    unmount();
    sched.days.find((d) => d.date === "2027-01-14")!.sessions[0].pinned = true;
    render(<Harness />);
    expect(labels()).toEqual(["Essay 09:00", "Essay 10:00", "Essay 13:00"]);
  });

  it("move as one: the whole length is fixed at the new time, and the pins underneath go", () => {
    const day = sched.days.find((d) => d.date === "2027-01-14")!;
    day.sessions[0].pinned = day.sessions[1].pinned = true;
    plan.locks = [{ workId: "a", date: "2027-01-14", start: "09:00", hours: 1 }, { workId: "a", date: "2027-01-14", start: "10:00", hours: 0.5 }];
    render(<Harness />);
    expect(labels()).toEqual(["Essay 09:00", "Essay 13:00"]);
    press(blocks()[0], "ArrowRight", true);
    press(blocks()[0], "Enter");
    expect(latest.locks.filter((l) => l.start)).toEqual([{ workId: "a", date: "2027-01-15", start: "09:00", hours: 1.5 }]);
    // Thursday keeps what's left of its hours
    expect(latest.locks.filter((l) => !l.start && l.date === "2027-01-14")).toEqual([{ workId: "a", date: "2027-01-14", hours: 1.5 }]);
  });

  it("closing the Week while it waits for a moved block stops the wait", async () => {
    const { unmount } = render(<Harness />);
    press(blocks()[0], "ArrowRight", true);
    press(blocks()[0], "Enter");
    // the next plan hasn't come: the block isn't on Friday yet, so it keeps looking
    const look = vi.spyOn(document, "querySelectorAll");
    const looks = () => look.mock.calls.filter(([s]) => s === "[data-block-key]").length;
    await act(() => new Promise((r) => setTimeout(r, 250)));
    expect(looks()).toBeGreaterThan(0);
    unmount();
    look.mockClear();
    await new Promise((r) => setTimeout(r, 250));
    expect(looks()).toBe(0);
    look.mockRestore();
  });

  it("the arrows go from block to block, a merged one being one step", () => {
    render(<Harness />);
    expect(blocks()[0].tabIndex).toBe(0);
    act(() => blocks()[0].focus());
    press(blocks()[0], "ArrowDown");
    expect(blocks()[1].tabIndex).toBe(0);
  });
});

describe("Find in the Week", () => {
  it("goes through the blocks and the classes by day and time", async () => {
    plan.events = [{ id: "c", title: "Essay class", category: "class", weekdays: [3], start: "11:00", end: "12:00" }] as PlanInput["events"];
    render(<Harness />);
    act(() => findInView("week"));
    const box = screen.getByLabelText("Find in this view");
    fireEvent.change(box, { target: { value: "essay" } });
    const at = () => document.querySelector("[data-find-current]");
    await waitFor(() => expect(screen.getByTestId("find-count").textContent).toBe("1 of 3"));
    expect(at()).toBe(blocks()[0]);
    press(box, "Enter");
    expect(at()?.textContent).toContain("Essay class");
    press(box, "Enter");
    expect(at()).toBe(blocks()[1]);
    press(box, "Escape");
    expect(document.activeElement).toBe(blocks()[1]);
  });
});
