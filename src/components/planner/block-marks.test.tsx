import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { marksFollow } from "@/logic/switches";
import { markTarget, noteBlock, runMarks, setMarks } from "@/logic/marks";
import { setDatesShape } from "@/logic/calendar-shape";
import { resetKeys } from "@/logic/keymap";
import { MarkBar } from "./mark-bar";
import { MarkPlan } from "./mark-find";
import { dayMark, marksText } from "@/logic/mark-label";
import { ScheduleView } from "./schedule-view";
import { selectedTask, selectTask } from "@/logic/selection";
import { TimelineView } from "./timeline-view";
import { TodayView } from "./today-view";
import { findInView } from "./view-find";
import { WeekView } from "./week-view";

// Wed Jan 13, 07:00. Two tasks called "Problem set": Calculus' today 8:00 and 15:00 and on Friday, Physics' today 10:00
const D = "2027-01-13";
const plan = (): PlanInput => {
  const p = emptyPlan("2027-01-11");
  p.horizon.end = "2027-01-24";
  p.capacity.weekday = [12, 12, 12, 12, 12, 0, 0];
  delete p.capacity.weekGrid;
  p.events = [{ id: "gym", title: "Gym", category: "health", weekdays: [2], start: "12:00", end: "13:00" }] as PlanInput["events"];
  p.work = [
    { id: "calc", name: "Calculus", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "ps1", name: "Problem set", parent: "calc", color: "#ffffff", demand: { kind: "fixed", hours: 3 } },
    { id: "phys", name: "Physics", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "ps2", name: "Problem set", parent: "phys", color: "#ffffff", demand: { kind: "fixed", hours: 1 } },
  ] as PlanInput["work"];
  const at = (id: string, workId: string, date: string, start: string) => ({ id, workId, date, start, hours: 1 });
  p.locks = [at("1", "ps1", D, "08:00"), at("2", "ps2", D, "10:00"), at("3", "ps1", D, "15:00"), at("4", "ps1", "2027-01-22", "09:00")] as PlanInput["locks"];
  return p;
};
const inputs = plan();
let sched: Schedule;
beforeAll(async () => {
  sched = await schedule(inputs, await createNodeSolver());
}, 20_000);

const none = () => {};
const run = (id: string, selected = selectedTask()) => act(() => runMarks(id, { inputs, sched, selected, given: null, ask: none, show: none }));
const show = (view: ReactNode) =>
  render(
    <MarkPlan.Provider value={{ inputs, sched }}>
      {view}
      <MarkBar inputs={inputs} sched={sched} />
    </MarkPlan.Provider>,
  );
const today = () => <TodayView inputs={inputs} sched={sched} log={[]} update={none} record={none} resolve={none} onOpenTask={none} />;
const week = () => <WeekView inputs={inputs} sched={sched} log={[]} update={none} resolve={none} focusDate={null} onSelectDay={none} onOpenTask={none} />;
const timeline = () => <TimelineView inputs={inputs} sched={sched} update={none} brush={{ on: false, value: null }} setBrush={none} selected={null} onSelect={none} solving={null} />;
const calendar = () => <ScheduleView inputs={inputs} sched={sched} update={none} />;
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const faded = (el: Element) => /(^|\s)opacity-(15|50)(\s|$)/.test(el.className);

/** What each view marks, as text that is the same for the same blocks. */
const views: [name: string, view: () => ReactNode, marked: () => string[], ps1: string[], ps2: string[]][] = [
  ["Today", today, () => all("[data-row][data-marked]").map((r) => r.dataset.block!), ["ps1|480", "ps1|900"], ["ps2|600"]],
  ["Week", week, () => all("[data-block-key][data-marked]").map((b) => `${b.dataset.task} ${b.getAttribute("aria-label")}`), ["ps1 Problem set 08:00", "ps1 Problem set 15:00"], ["ps2 Problem set 10:00"]],
  ["Timeline", timeline, () => all("[data-heat][data-marked]").map((c) => c.dataset.heat!), [D, "2027-01-22"], [D]],
  ["Calendar", calendar, () => all("[data-day-cell][data-marked]").map((c) => `${c.dataset.dayCell} ${c.querySelector("[data-testid=day-mark]")!.textContent}`), [`${D} 2h`, "2027-01-22 1h"], [`${D} 1h`]],
];

beforeEach(() => {
  resetKeys();
  vi.useFakeTimers({ now: new Date(`${D}T07:00:00`), toFake: ["Date"] });
  act(() => {
    setMarks(null);
    marksFollow.set(false);
    selectTask(null);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setDatesShape("month");
});

describe("every block of a task", () => {
  it.each(views)("%s: only the chosen one of two that share a name; another selected changes nothing until it follows", (_, view, marked, ps1, ps2) => {
    show(view());
    expect(marked()).toEqual([]);
    act(() => selectTask("ps1"));
    run("marks-task");
    expect(marked()).toEqual(ps1);
    act(() => selectTask("ps2"));
    expect(marked()).toEqual(ps1);
    act(() => marksFollow.set(true));
    act(() => selectTask("ps1"));
    act(() => selectTask("ps2"));
    expect(marked()).toEqual(ps2);
    run("marks-task");
    expect(marked()).toEqual([]);
    expect(screen.queryByTestId("mark-bar")).toBeNull();
  });

  it("the rest fades: other tasks and events, not the days", () => {
    show(week());
    act(() => setMarks({ kind: "task", id: "ps1" }));
    expect(all("[data-block-key]").filter(faded).map((b) => b.dataset.task)).toEqual(["ps2"]);
    cleanup();
    show(calendar());
    expect(all("[data-occ]").length).toBeGreaterThan(0);
    expect(all("[data-occ]").every(faded)).toBe(true);
    expect(all("[data-day-cell]").some(faded)).toBe(false);
  });

  it("One week frames the blocks at their times", () => {
    setDatesShape("week");
    show(calendar());
    act(() => setMarks({ kind: "task", id: "ps1" }));
    expect(all("[aria-label='Week at clock times'] [data-marked]").map((f) => f.textContent)).toEqual(["08:00–09:00", "15:00–16:00"]);
  });

  it("a week planned as an amount says its hours on its first day, not a block", () => {
    const m = { target: { kind: "task" as const, id: "x" }, ids: new Set(["x"]), blocks: [], far: [{ from: "2027-03-01", to: "2027-03-07", hours: 3 }], hours: 3, stops: [], days: new Map<string, number>() };
    expect(dayMark(m, "2027-03-01")).toMatchObject({ text: "~3h by Mar 7", far: true });
    expect(dayMark(m, "2027-03-02")).toBeNull();
    expect(marksText(m)).toBe("~3h planned by week");
  });

  it("the bar tells which one it is, its blocks and hours, and widens to the project", () => {
    show(null);
    act(() => setMarks({ kind: "task", id: "ps1" }));
    expect(screen.getByTestId("mark-bar").textContent).toContain("Calculus");
    expect(screen.getByTestId("mark-count").textContent).toBe("3 blocks, 3h");
    fireEvent.click(screen.getByRole("button", { name: "Whole project" }));
    expect(markTarget()).toEqual({ kind: "tree", id: "calc" });
    fireEvent.click(screen.getByRole("button", { name: "This task" }));
    expect(markTarget()).toEqual({ kind: "task", id: "ps1" });
  });

  it("next goes to another day in each view, and picks the block there", async () => {
    show(today());
    act(() => {
      setMarks({ kind: "task", id: "ps1" });
      selectTask("ps1");
      noteBlock({ workId: "ps1", date: D, start: 900, end: 960 });
    });
    run("marks-next");
    await waitFor(() => expect(all("[data-row][data-marked]").map((r) => `${r.dataset.date} ${r.dataset.block}`)).toEqual(["2027-01-22 ps1|540"]));
    expect(all("[data-row][data-selected]")).toHaveLength(1);
    expect(screen.getByTestId("mark-count").textContent).toBe("3 of 3 blocks, 3h");
    expect(screen.getByRole("button", { name: "Next block" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Previous block" }).hasAttribute("disabled")).toBe(false);
    // the end: it stays
    run("marks-next");
    expect(all("[data-row][data-marked]")).toHaveLength(1);
    run("marks-prev");
    await waitFor(() => expect(all("[data-row][data-marked]")).toHaveLength(2));
    cleanup();
    show(week());
    run("marks-next");
    await waitFor(() => expect(all("[data-block-key][data-marked]").map((b) => b.dataset.blockKey)).toHaveLength(1));
    cleanup();
    show(calendar());
    run("marks-prev");
    run("marks-next");
    await waitFor(() => expect(document.querySelector("[data-day-cell][tabindex='0']")?.getAttribute("data-day-cell")).toBe("2027-01-22"));
  });

  it("Today shows a marked block that is over and folded away", () => {
    vi.setSystemTime(new Date(`${D}T18:00:00`));
    show(today());
    act(() => setMarks({ kind: "task", id: "ps1" }));
    expect(all("[data-row][data-marked]").map((r) => r.dataset.block)).toEqual(["ps1|480", "ps1|900"]);
  });

  it("Esc turns it off, unless something else used it", async () => {
    // the tour's offer waits in a corner: Esc isn't its
    show(<div role="dialog" aria-label="Tutorial" />);
    act(() => setMarks({ kind: "task", id: "ps1" }));
    const used = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", used);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await act(() => new Promise((r) => setTimeout(r, 5)));
    window.removeEventListener("keydown", used);
    expect(markTarget()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(markTarget()).toBeNull());
  });

  it("Find offers each of the two exactly, told apart by project", () => {
    show(week());
    act(() => findInView("week"));
    fireEvent.change(screen.getByLabelText("Find in this view"), { target: { value: "problem" } });
    const offers = screen.getAllByRole("button", { name: /Problem set.*(blocks?),/ });
    expect(offers).toHaveLength(2);
    fireEvent.click(offers.find((o) => o.textContent!.includes("Physics"))!);
    expect(markTarget()).toEqual({ kind: "task", id: "ps2" });
    expect(screen.queryByLabelText("Find in this view")).toBeNull();
  });
});
