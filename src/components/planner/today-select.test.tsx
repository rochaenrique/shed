import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { resetKeys } from "./keymap";
import { selectedTask, selectTask } from "./selection";
import { TodayView } from "./today-view";
import { findInView } from "./view-find";

// Wed Jan 13, 07:00: Cards at 8, 10 and 15, Reading at 9, a class at 12
const NOW = new Date("2027-01-13T07:00:00");
const D = "2027-01-13";
function plan(): PlanInput {
  const p = emptyPlan(D);
  p.horizon.end = "2027-01-14";
  p.capacity.weekday = [12, 12, 12, 12, 12, 0, 0];
  delete p.capacity.weekGrid;
  p.events = [{ id: "calc", title: "Calculus", category: "class", weekdays: [2], start: "12:00", end: "13:00" }] as PlanInput["events"];
  p.work = [
    { id: "cards", name: "Cards", color: "#ffffff", demand: { kind: "fixed", hours: 3 } },
    { id: "read", name: "Reading", color: "#ffffff", demand: { kind: "fixed", hours: 1 } },
  ];
  const at = (id: string, workId: string, start: string) => ({ id, workId, date: D, start, hours: 1 });
  p.locks = [at("1", "cards", "08:00"), at("2", "read", "09:00"), at("3", "cards", "10:00"), at("4", "cards", "15:00")] as PlanInput["locks"];
  return p;
}
async function open() {
  const inputs = plan();
  const sched = await schedule(inputs, await createNodeSolver());
  render(<TodayView inputs={inputs} sched={sched} log={[]} update={() => {}} record={() => {}} resolve={() => {}} onOpenTask={onOpen} />);
}
const onOpen = vi.fn();
const row = (start: string) => [...document.querySelectorAll<HTMLElement>("[data-row]")].find((r) => r.textContent!.startsWith(start) || r.textContent!.includes(`${start}–`))!;
const name = (start: string) => [...row(start).querySelectorAll<HTMLElement>("button")].find((b) => !b.closest("[data-keylist-aside]"))!;
const marked = () => [...document.querySelectorAll<HTMLElement>("[data-row][data-selected]")];
const inRange = () => [...document.querySelectorAll<HTMLElement>("[data-slot-selected] [data-row]")].map((r) => r.textContent!.match(/\d\d:\d\d/)![0]);
const click = (el: HTMLElement, mods = {}) => act(() => void (fireEvent.mouseDown(el, mods), fireEvent.click(el, mods)));

beforeEach(() => {
  resetKeys();
  onOpen.mockClear();
  act(() => selectTask(null));
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Today's selection", () => {
  it("marks the block picked, not every block of its task", async () => {
    await open();
    for (const at of ["10:00", "15:00", "08:00"]) {
      click(name(at));
      expect(marked()).toEqual([row(at)]);
      expect(selectedTask()).toBe("cards");
    }
  });

  it("a task selected in another view marks its next block only", async () => {
    await open();
    act(() => selectTask("cards"));
    expect(marked()).toEqual([row("08:00")]);
  });

  it("an event picked is the marked row, and no task stays selected behind it", async () => {
    await open();
    click(name("10:00"));
    click(name("12:00"));
    expect(marked()).toEqual([row("12:00")]);
    expect(selectedTask()).toBeNull();
  });

  it("Shift+click makes a time range from the marked row, both ways, and opens nothing", async () => {
    await open();
    click(name("10:00"));
    onOpen.mockClear();
    click(name("15:00"), { shiftKey: true });
    expect(inRange()).toEqual(["10:00", "12:00", "15:00"]);
    // from the same start, the other way
    click(name("08:00"), { shiftKey: true });
    expect(inRange()).toEqual(["08:00", "09:00", "10:00"]);
    expect(onOpen).not.toHaveBeenCalled();
    // the keys carry on from there
    await waitFor(() => expect(row("08:00").contains(document.activeElement)).toBe(true));
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", shiftKey: true }));
    expect(inRange()).toEqual(["09:00", "10:00"]);
  });

  it("Shift+click with nothing marked starts at that row", async () => {
    await open();
    click(name("09:00"), { shiftKey: true });
    expect(inRange()).toEqual(["09:00"]);
    click(name("12:00"), { shiftKey: true });
    expect(inRange()).toEqual(["09:00", "10:00", "12:00"]);
  });
});

describe("Find in Today", () => {
  it("goes from block to block, and leaves you on one from earlier, still shown", async () => {
    vi.setSystemTime(new Date(`${D}T16:30:00`));
    await open();
    expect(row("08:00")).toBeUndefined();
    act(() => findInView("today"));
    const box = screen.getByLabelText("Find in this view");
    fireEvent.change(box, { target: { value: "cards" } });
    const at = () => document.querySelector("[data-find-current]");
    await waitFor(() => expect(screen.getByTestId("find-count").textContent).toBe("1 of 3"));
    expect(at()).toBe(row("08:00"));
    fireEvent.keyDown(box, { key: "Enter" });
    expect(at()).toBe(row("10:00"));
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(row("08:00").contains(document.activeElement)).toBe(true);
    expect(row("09:00")).toBeTruthy();
  });
});
