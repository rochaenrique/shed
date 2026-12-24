import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { COMMANDS } from "@/logic/commands";
import { setDatesShape } from "@/logic/calendar-shape";
import { clashes, keysFor, resetKeys, setKeys, setTextPreset, TEXT_PRESETS } from "@/logic/keymap";
import { ScheduleView } from "./schedule-view";
import { TimelineView } from "./timeline-view";
import { findInView, useFindBox, useFindMoves, useViewFind, type FindView } from "./view-find";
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
const count = () => screen.queryByTestId("find-count")?.textContent;
/** the match gone to */
const at = () => document.querySelector("[data-find-current]");
const press = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  act(() => void fireEvent.keyDown(document.activeElement!, { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...mods }));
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
  it("Weekly routine: fades the events that don't match, the search goes from one to the next, Down puts the keys on it, Esc clears", async () => {
    render(<WeekPattern inputs={plan()} update={() => {}} />);
    const blocks = (id: string) => [...document.querySelectorAll(`[data-event-block="${id}"]`)];
    // by its place too
    const box = find("routine", "calc room");
    expect(blocks("calc")).toHaveLength(2);
    expect(blocks("calc").some(faded)).toBe(false);
    expect(blocks("gym").every(faded)).toBe(true);
    // typing is on the first already; Enter is the next, Monday's then Wednesday's, and round again
    await waitFor(() => expect(count()).toBe("1 of 2"));
    expect(at()).toBe(blocks("calc")[0]);
    press("Enter");
    expect(count()).toBe("2 of 2");
    expect(at()).toBe(blocks("calc")[1]);
    expect(document.activeElement).toBe(box);
    press("Enter");
    expect(at()).toBe(blocks("calc")[0]);
    press("ArrowDown");
    expect(document.activeElement).toBe(blocks("calc")[0]);
    expect(screen.getByLabelText("Find in this view")).toBe(box);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText("Find in this view")).toBeNull();
    expect(at()).toBeNull();
    expect(blocks("gym").some(faded)).toBe(false);
  });

  it("Calendar, days: the search starts at the first match from today on, in every week; a marker found is its day's", () => {
    render(<ScheduleView inputs={plan()} update={() => {}} />);
    const occ = (name: string) => [...document.querySelectorAll("[data-occ]")].filter((e) => e.textContent?.includes(name));
    const box = find("calendar", "calculus");
    expect(occ("Calculus II").some(faded)).toBe(false);
    expect(occ("Gym").length).toBeGreaterThan(0);
    expect(occ("Gym").every(faded)).toBe(true);
    // Monday 11 is past: today's class. The two weeks have four, and the exam's day between them
    const day = () => at()?.closest("[data-day-cell]")?.getAttribute("data-day-cell");
    const total = Number(count()!.split(" of ")[1]);
    expect(day()).toBe("2027-01-13");
    press("Enter");
    expect(day()).toBe("2027-01-18");
    press("Enter", { shiftKey: true });
    press("Enter", { shiftKey: true });
    expect(day()).toBe("2027-01-11");
    // round to where it began
    for (let i = 0; i < total; i++) press("F3");
    expect(day()).toBe("2027-01-11");
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: "exam" } });
    expect(count()).toBe("1 of 1");
    expect(at()?.getAttribute("data-day-cell")).toBe("2027-01-20");
    press("Escape");
    expect(document.activeElement?.getAttribute("data-day-cell")).toBe("2027-01-20");
  });

  it("Calendar, one week: the same search on the clock", async () => {
    setDatesShape("week");
    render(<ScheduleView inputs={plan()} update={() => {}} />);
    find("calendar", "gym");
    const named = (name: string) => [...document.querySelectorAll('[aria-label="Schedule calendar"] button')].filter((b) => b.textContent?.includes(name));
    expect(named("Gym").some(faded)).toBe(false);
    expect(named("Calculus II").length).toBeGreaterThan(0);
    expect(named("Calculus II").every(faded)).toBe(true);
    await waitFor(() => expect(count()).toBe("1 of 1"));
    expect(at()?.textContent).toContain("Gym");
  });

  it("Timeline: one search for the days, the weeks and the heatmap; from day to day that has it", async () => {
    const p = plan();
    const sched = await schedule(p, createNodeSolver());
    render(<TimelineView inputs={p} sched={sched} update={() => {}} brush={{ on: false, value: null }} setBrush={() => {}} selected={null} onSelect={() => {}} solving={null} />);
    const box = find("timeline", "read");
    // its row by weeks, and its row in the heatmap
    const rows = (name: string) => [...screen.getAllByRole("row"), ...screen.getByTestId("heatmap").querySelectorAll(":scope > div:last-child > div")].filter((r) => r.textContent?.includes(name));
    expect(rows("Essay")).toHaveLength(2);
    expect(rows("Essay").every(faded)).toBe(true);
    expect(rows("Reading").some(faded)).toBe(false);
    const has = (i: number) => sched.days[i].sessions.some((s) => sched.buckets[s.bucketIndex].name === "Reading") || sched.days[i].date === p.horizon.end;
    const index = (el: Element | null) => Number(el?.getAttribute("data-day-index") ?? -1);
    const first = index(at());
    expect(has(first)).toBe(true);
    press("Enter");
    expect(index(at())).not.toBe(first);
    expect(has(index(at()))).toBe(true);
    expect(document.activeElement).toBe(box);
    const here = index(at());
    press("Escape");
    await waitFor(() => expect(index(document.activeElement)).toBe(here));
  });

  it("a view with its own list (the graph): its keys in order, its own way to reveal and focus", () => {
    const reveal = vi.fn();
    const focus = vi.fn();
    function View() {
      const ref = useRef<HTMLDivElement>(null);
      const box = useFindBox("graph");
      const keys = box.query === "x" ? ["a", "b", "c"] : [];
      return <div ref={ref}>{useFindMoves(box, ref, { keys, start: "b", el: () => null, reveal, focus }).bar}</div>;
    }
    render(<View />);
    const box = find("graph", "x");
    expect(count()).toBe("2 of 3");
    expect(reveal).toHaveBeenLastCalledWith("b");
    press("ArrowDown");
    expect(focus).toHaveBeenLastCalledWith("b");
    press("Enter");
    press("Enter");
    expect(count()).toBe("1 of 3");
    expect(reveal).toHaveBeenLastCalledWith("a");
    fireEvent.change(box, { target: { value: "y" } });
    expect(count()).toBe("no match");
    press("Enter");
    expect(document.activeElement).toBe(box);
  });
});

describe("the search's keys", () => {
  const names = ["one a", "two a", "three a", "four b"];
  /** Rows by name, those that match marked as found; a button before them. */
  function Rows() {
    const ref = useRef<HTMLDivElement>(null);
    const f = useViewFind("today", ref);
    return (
      <div ref={ref}>
        <button>before</button>
        {f.bar}
        {names.map((n) => (
          <button key={n} data-found={(f.query && n.includes(f.query)) || undefined}>
            {n}
          </button>
        ))}
      </div>
    );
  }
  const button = (name: string) => screen.getByRole("button", { name });
  const open = async (text: string) => {
    render(<Rows />);
    act(() => button("before").focus());
    const box = find("today", text);
    await waitFor(() => expect(count()).toBeTruthy());
    return box;
  };

  it("the key that opened it goes next: Ctrl+F, or whatever it was changed to; F3 and Shift+F3 too", async () => {
    const box = await open("a");
    await waitFor(() => expect(count()).toBe("1 of 3"));
    press("f", { ctrlKey: true });
    expect(count()).toBe("2 of 3");
    press("F3");
    expect(count()).toBe("3 of 3");
    press("F3");
    expect(count()).toBe("1 of 3");
    press("F3", { shiftKey: true });
    expect(at()?.textContent).toBe("three a");
    act(() => setKeys("cmd:find-in-view", ["Ctrl+J"]));
    act(() => setKeys("find-box-prev", ["Ctrl+U"]));
    press("j", { ctrlKey: true });
    expect(count()).toBe("1 of 3");
    press("u", { ctrlKey: true });
    expect(count()).toBe("3 of 3");
    // no longer a key of it
    press("f", { ctrlKey: true });
    expect(count()).toBe("3 of 3");
    expect(document.activeElement).toBe(box);
  });

  it("with the Emacs keys Ctrl+S goes next and Ctrl+R back, round and round; Ctrl+R never reaches the browser", async () => {
    setTextPreset("emacs");
    const box = await open("a");
    await waitFor(() => expect(count()).toBe("1 of 3"));
    press("s", { ctrlKey: true });
    expect(count()).toBe("2 of 3");
    expect(at()?.textContent).toBe("two a");
    let reloads = true;
    act(() => void (reloads = fireEvent.keyDown(box, { key: "r", code: "KeyR", ctrlKey: true })));
    expect(reloads).toBe(false);
    expect(count()).toBe("1 of 3");
    press("r", { ctrlKey: true });
    expect(count()).toBe("3 of 3");
    press("s", { ctrlKey: true });
    expect(count()).toBe("1 of 3");
  });

  it("Ctrl+R is nothing with the other keys, and outside the box", () => {
    expect(["find-box-prev", "cmd:find-prev"].flatMap(keysFor)).not.toContain("Ctrl+R");
    act(() => setTextPreset("vim"));
    expect(["find-box-prev", "cmd:find-prev"].flatMap(keysFor)).not.toContain("Ctrl+R");
    act(() => setTextPreset("emacs"));
    expect(keysFor("find-box-prev")).toContain("Ctrl+R");
    expect(keysFor("cmd:find-prev")).not.toContain("Ctrl+R");
  });

  it("have palette commands, and share a key without a clash, in every preset", () => {
    for (const id of ["find-next", "find-prev", "find-match"]) expect(COMMANDS.some((c) => c.id === id)).toBe(true);
    for (const { id: preset } of TEXT_PRESETS) {
      act(() => setTextPreset(preset));
      for (const id of ["cmd:find-in-view", "cmd:find-next", "cmd:find-prev", "find-box-next", "find-box-prev", "find-box-match", "palette-next-match", "palette-prev-match"])
        for (const k of keysFor(id)) expect(clashes(id, k).map((a) => a.id)).toEqual([]);
    }
  });

  it("Esc leaves you at the match; with nothing searched, or back from the match by keys, where you were", async () => {
    await open("a");
    press("Enter");
    press("Escape");
    expect(document.activeElement).toBe(button("two a"));
    act(() => button("before").focus());
    act(() => findInView("today"));
    press("Escape");
    expect(document.activeElement).toBe(button("before"));
    // onto the match, on to another row, and back to the box
    find("today", "a");
    press("ArrowDown");
    act(() => button("four b").focus());
    act(() => findInView("today"));
    press("Escape");
    expect(document.activeElement).toBe(button("four b"));
  });

  it("next (F3, the command) with the search closed goes on with the last one", async () => {
    await open("a");
    press("Enter");
    press("Escape");
    act(() => findInView("today", "next"));
    await waitFor(() => expect(count()).toBe("3 of 3"));
    expect((document.activeElement as HTMLInputElement).value).toBe("a");
    act(() => findInView("today", "prev"));
    expect(count()).toBe("2 of 3");
    act(() => findInView("today", "match"));
    expect(document.activeElement).toBe(button("two a"));
  });
});
