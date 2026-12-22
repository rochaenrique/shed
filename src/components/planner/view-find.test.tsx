import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setDatesShape } from "./calendar-shape";
import { resetKeys } from "./keymap";
import { ScheduleView } from "./schedule-view";
import { TimelineView } from "./timeline-view";
import { findInView, useViewFind, type FindView } from "./view-find";
import { WeekPattern } from "./week-pattern";

const NOW = new Date("2027-01-13T10:00:00"); // Wednesday
function plan(): PlanInput {
  const p = emptyPlan("2027-01-11");
  p.horizon.end = "2027-01-24";
  p.capacity.weekday = [8, 8, 8, 8, 8, 0, 0];
  delete p.capacity.weekGrid;
  p.events = [
    { id: "calc", title: "Calculus II", category: "class", weekdays: [0, 2], start: "09:00", end: "10:30", place: "Room 12" },
    { id: "gym", title: "Gym", category: "health", weekdays: [1], start: "18:00", end: "19:00" },
  ] as PlanInput["events"];
  p.markers = [{ id: "m", title: "Calculus exam", kind: "exam", date: "2027-01-20" }] as PlanInput["markers"];
  p.work = [
    { id: "a", name: "Essay", color: "#ffffff", deadline: "2027-01-20", demand: { kind: "fixed", hours: 6 } },
    { id: "b", name: "Reading", color: "#ffffff", demand: { kind: "fixed", hours: 2 } },
  ];
  return p;
}
/** Opens the view's search and types. */
const find = (view: FindView, text: string) => {
  act(() => findInView(view));
  const box = screen.getByLabelText("Find in this view");
  fireEvent.change(box, { target: { value: text } });
  return box;
};
const faded = (el: Element) => /(^|\s)opacity-15(\s|$)/.test(el.className) || (el as HTMLElement).style.opacity === "0.15";

beforeEach(() => {
  resetKeys();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  setDatesShape("month");
});

describe("find in the view", () => {
  it("Weekly routine: fades the events that don't match, Enter goes to the first, Esc clears", () => {
    render(<WeekPattern inputs={plan()} update={() => {}} />);
    const blocks = (id: string) => [...document.querySelectorAll(`[data-event-block="${id}"]`)];
    // by its place too
    const box = find("routine", "calc room");
    expect(blocks("calc")).toHaveLength(2);
    expect(blocks("calc").some(faded)).toBe(false);
    expect(blocks("gym").every(faded)).toBe(true);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(document.activeElement).toBe(blocks("calc")[0]);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText("Find in this view")).toBeNull();
    expect(blocks("gym").some(faded)).toBe(false);
  });

  it("Calendar, days: Enter goes to the first match from today on; a marker found is its day's", () => {
    render(<ScheduleView inputs={plan()} update={() => {}} />);
    const occ = (name: string) => [...document.querySelectorAll("[data-occ]")].filter((e) => e.textContent?.includes(name));
    const box = find("calendar", "calculus");
    expect(occ("Calculus II").some(faded)).toBe(false);
    expect(occ("Gym").length).toBeGreaterThan(0);
    expect(occ("Gym").every(faded)).toBe(true);
    fireEvent.keyDown(box, { key: "Enter" });
    // Monday 11 is past: today's class
    expect(document.activeElement?.closest("[data-day-cell]")?.getAttribute("data-day-cell")).toBe("2027-01-13");
    fireEvent.change(box, { target: { value: "exam" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(document.activeElement?.getAttribute("data-day-cell")).toBe("2027-01-20");
  });

  it("Calendar, one week: the same search on the clock", () => {
    setDatesShape("week");
    render(<ScheduleView inputs={plan()} update={() => {}} />);
    find("calendar", "gym");
    const named = (name: string) => [...document.querySelectorAll('[aria-label="Schedule calendar"] button')].filter((b) => b.textContent?.includes(name));
    expect(named("Gym").some(faded)).toBe(false);
    expect(named("Calculus II").length).toBeGreaterThan(0);
    expect(named("Calculus II").every(faded)).toBe(true);
  });

  it("Timeline: one search for the days, the weeks and the heatmap; Enter goes to a day that has it", async () => {
    const p = plan();
    const sched = await schedule(p, createNodeSolver());
    render(<TimelineView inputs={p} sched={sched} update={() => {}} brush={{ on: false, value: null }} setBrush={() => {}} selected={null} onSelect={() => {}} solving={null} />);
    const box = find("timeline", "read");
    // its row by weeks, and its row in the heatmap
    const rows = (name: string) => [...screen.getAllByRole("row"), ...screen.getByTestId("heatmap").querySelectorAll(":scope > div:last-child > div")].filter((r) => r.textContent?.includes(name));
    expect(rows("Essay")).toHaveLength(2);
    expect(rows("Essay").every(faded)).toBe(true);
    expect(rows("Reading").some(faded)).toBe(false);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(document.activeElement?.hasAttribute("data-day-index")).toBe(true));
    const day = sched.days[Number(document.activeElement?.getAttribute("data-day-index"))];
    expect(day.sessions.some((s) => sched.buckets[s.bucketIndex].name === "Reading")).toBe(true);
  });

  it("with no match Enter stays in the box; a function goes where it wants (the graph)", () => {
    const go = vi.fn();
    function View() {
      const ref = useRef<HTMLDivElement>(null);
      return <div ref={ref}>{useViewFind("graph", ref, go).bar}</div>;
    }
    render(<View />);
    fireEvent.keyDown(find("graph", "x"), { key: "ArrowDown" });
    expect(go).toHaveBeenCalledOnce();
  });
});
