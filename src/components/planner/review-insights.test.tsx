import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { COMMANDS } from "@/logic/commands";
import { showEmptySections } from "@/logic/review-empty";
import { ReviewView } from "./review-view";
import type { FreeAnswer } from "@/logic/free-check";
import { useKeylists } from "./roving";
import { Asleep } from "./selection-slot";

const HORIZON = { start: "2026-12-07", end: "2027-01-31" };
const inputs: PlanInput = {
  ...emptyPlan(HORIZON.start),
  horizon: HORIZON,
  events: [{ id: "cls", title: "Calculus", category: "class", start: "10:00", end: "12:00", weekdays: [0] }] as PlanInput["events"],
  work: [
    { id: "sd", name: "SD", color: "#4488cc", demand: { kind: "fixed", hours: 0 }, priority: 1 },
    { id: "essay", name: "Essay", color: "#4488cc", parent: "sd", demand: { kind: "fixed", hours: 40 }, priority: 1 },
    { id: "gym", name: "Gym", color: "#cc8844", demand: { kind: "fixed", hours: 40 }, priority: 1 },
  ],
};
const alloc = [
  { workId: "essay", date: "2026-12-07", hours: 2, start: "14:00" },
  { workId: "gym", date: "2026-12-08", hours: 1, start: "18:00" },
  { workId: "essay", date: "2026-12-08", hours: 1, start: "09:00" },
];
// 4h planned on Mon and Tue: essay's 2h kept, 1h of it done later that day, gym's 1h skipped
const log: LogEntry[] = [
  { id: "a", at: 1, kind: "accept", from: "2026-12-07", to: "2027-01-31", alloc },
  { id: "c1", at: 2, kind: "checkin", workId: "essay", date: "2026-12-07", hours: 2, block: "14:00", outcome: "done" },
  { id: "c2", at: 3, kind: "checkin", workId: "essay", date: "2026-12-08", hours: 1, block: "20:00", outcome: "done" },
  { id: "c3", at: 4, kind: "checkin", workId: "gym", date: "2026-12-08", hours: 0, block: "18:00", outcome: "skipped", until: "19:00" },
];

function View({ entries = log, onOpen = vi.fn(), asleep = false, sched = null, free, from = "2026-12-07", to = "2026-12-13" }: { entries?: LogEntry[]; onOpen?: (id: string) => void; asleep?: boolean; sched?: Schedule | null; free?: FreeAnswer; from?: string; to?: string }) {
  useKeylists();
  return (
    <Asleep.Provider value={asleep}>
      <div data-area="review">
        <ReviewView inputs={inputs} sched={sched} free={free} log={entries} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={{ from, to }} onRange={vi.fn()} onOpen={onOpen} />
      </div>
    </Asleep.Provider>
  );
}
const table = (name: string) => within(screen.getByRole("table", { name }));
const summary = () => screen.getByTestId("review-summary").textContent;

beforeEach(() => {
  // (the sections with nothing to say are in review-empty.test.tsx)
  showEmptySections(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
  // jsdom lays nothing out: every element counts as shown
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Review's insights", () => {
  it("a project opens its tasks, and a task its panel", () => {
    const onOpen = vi.fn();
    render(<View onOpen={onOpen} />);
    const where = table("Logged hours by project");
    const sd = where.getByRole("button", { name: "SD" });
    expect(sd.closest("tr")!.textContent).toBe("SD3h100%");
    expect(sd.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(sd);
    expect(where.getByText("3h · Mon Dec 7, Tue Dec 8")).toBeTruthy();
    fireEvent.click(where.getByTitle("Open the task"));
    expect(onOpen).toHaveBeenCalledWith("essay");
    fireEvent.click(sd);
    expect(where.queryByTitle("Open the task")).toBeNull();
  });

  it("what became of the planned hours, and the days behind it", () => {
    render(<View />);
    const kept = table("Planned hours, and what became of them");
    expect(kept.getAllByRole("row").slice(1).map((r) => r.textContent)).toEqual(["Done as planned2h50%", "Done at another time that day, or logged without one1h25%", "Skipped or cut short1h25%"]);
    fireEvent.click(kept.getByRole("button", { name: "Skipped or cut short" }));
    expect(kept.getByText("1h · Tue Dec 8")).toBeTruthy();
    // each day says its numbers in words, without hovering
    expect(table("Plan kept by day").getByRole("button", { name: "Tue Dec 8" }).closest("tr")!.textContent).toBe("Tue Dec 81h at another time, 1h skipped0m of 2h0%");
  });

  it("a number in the summary opens its row and goes there", () => {
    render(<View />);
    expect(summary()).toContain("50% of the planned hours were done as planned (2h of 4h)");
    fireEvent.click(within(screen.getByTestId("review-summary")).getByRole("button", { name: "1h skipped or cut short" }));
    const row = table("Planned hours, and what became of them").getByRole("button", { name: "Skipped or cut short" });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(row);
  });

  it("the moving keys go from row to row, opened ones too", () => {
    render(<View />);
    const sd = table("Logged hours by project").getByRole("button", { name: "SD" });
    sd.focus();
    fireEvent.click(sd);
    fireEvent.keyDown(sd, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("title")).toBe("Open the task");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("All logged time");
  });

  it("copies the summary as text; the buttons are commands", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<View />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy the summary" })));
    expect(writeText).toHaveBeenCalledWith(summary());
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    vi.unstubAllGlobals();
    const ids = COMMANDS.map((c) => c.id);
    for (const id of ["summary", "copy", "where", "kept", "stages", "free", "off"]) expect(ids).toContain(`review-${id}`);
  });

  it("nothing logged, no accepted plan, dates to come: says so, and never 0%", () => {
    const { rerender } = render(<View entries={log.slice(0, 1)} />);
    expect(summary()).toContain("not enough logged yet");
    expect(screen.getByText(/^Not enough logged yet: tick blocks in Today, and this compares/)).toBeTruthy();
    expect(screen.queryByText("0%")).toBeNull();
    rerender(<View entries={log.slice(1)} />);
    expect(summary()).toContain("No plan was accepted for these days");
    expect(screen.queryByText("0%")).toBeNull();
    rerender(<View from="2026-12-14" to="2026-12-20" />);
    expect(summary()).toContain("these dates haven't come yet");
    expect(screen.queryByText("0%")).toBeNull();
  });

  it("left open overnight, the next day's hours count", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 11, 7, 23, 50));
    render(<View />);
    // Tuesday is still to come: only Monday's 2h were planned
    expect(summary()).toContain("(2h of 2h)");
    act(() => void vi.advanceTimersByTime(24 * 60 * 60_000));
    expect(summary()).toContain("(2h of 4h)");
  });

  it("shown again after a night hidden, it knows the day at once", () => {
    vi.setSystemTime(new Date(2026, 11, 7, 23, 50));
    const { rerender } = render(<Activity mode="visible"><View /></Activity>);
    rerender(<Activity mode="hidden"><View /></Activity>);
    vi.setSystemTime(new Date(2026, 11, 8, 23, 50));
    rerender(<Activity mode="visible"><View /></Activity>);
    expect(summary()).toContain("(2h of 4h)");
  });

  it("asleep in another layout it works nothing out, and catches up when it shows", () => {
    const { rerender } = render(<View entries={[]} />);
    rerender(<View asleep />);
    expect(summary()).toContain("not enough logged yet");
    rerender(<View />);
    expect(summary()).toContain("3h logged");
  });

  it("the hours ahead, stage by stage: a step opens what took the time, a day opens its own steps", async () => {
    const sched = await schedule(inputs, createNodeSolver(), [], { now: { date: "2026-12-09", minute: 12 * 60 } });
    render(<View sched={sched} />);
    const stages = table("Hours ahead, stage by stage");
    expect(stages.getAllByRole("rowheader").map((r) => r.textContent)).toEqual(["Hours you set", "Your routine leaves", "After events and changes", "After what you fixed", "After work with a deadline", "Nothing planned, after the whole plan"]);
    fireEvent.click(stages.getByRole("button", { name: "Everything else in the plan" }));
    expect(stages.getAllByTitle("Open the task").length).toBeGreaterThan(0);
    // from today: Wednesday to Sunday
    const days = table("Hours ahead by day");
    expect(days.getAllByRole("button").map((r) => r.textContent!.slice(0, 3))).toEqual(["Wed", "Thu", "Fri", "Sat", "Sun"]);
    fireEvent.click(days.getAllByRole("button")[0]);
    expect(days.getByText("Everything else in the plan")).toBeTruthy();
  });

  it("names the critical deadline and why, and says what a day off would cost", async () => {
    const now = { date: "2026-12-09", minute: 12 * 60 };
    const p = { ...inputs, work: inputs.work.map((w) => (w.id === "essay" ? { ...w, deadline: "2026-12-15" } : w)) };
    const sched = await schedule(p, createNodeSolver(), [], { now });
    const { rerender } = render(<View sched={sched} />);
    expect(screen.getByTestId("critical").textContent).toMatch(/^Your critical deadline is Tue Dec 15\. The time before it is the fullest: \d+% of your /);
    expect(table("Room before deadlines").getByText("critical")).toBeTruthy();
    expect(screen.getByText("The solver is checking it.")).toBeTruthy();
    const off = [
      { key: "today" as const, dates: ["2026-12-09"], misses: [{ workId: "essay", kind: "short" as const, hours: 2 }] },
      { key: "weekend" as const, dates: ["2026-12-12", "2026-12-13"], misses: [] },
    ];
    rerender(<View sched={sched} free={{ check: { today: 2, by: {}, off }, fresh: true }} />);
    const t = table("What if I take it off?");
    expect(t.getByText("2h doesn’t fit")).toBeTruthy();
    expect(t.getByText("fits")).toBeTruthy();
    fireEvent.click(t.getByRole("button", { name: /^Today, from now/ }));
    expect(t.getByText("2h short by Tue Dec 15")).toBeTruthy();
  });

  it("dates that are over say so instead of 0h", async () => {
    const sched = await schedule(inputs, createNodeSolver(), [], { now: { date: "2026-12-09", minute: 12 * 60 } });
    render(<View sched={sched} from="2026-11-30" to="2026-12-06" />);
    expect(screen.getByText(/^These dates are over: pick a range that reaches past today/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Hours ahead, stage by stage" })).toBeNull();
  });

  it("dates outside the plan say on which side", async () => {
    const sched = await schedule(inputs, createNodeSolver(), [], { now: { date: "2026-12-09", minute: 12 * 60 } });
    const { rerender } = render(<View sched={sched} from="2027-02-01" to="2027-02-07" />);
    expect(screen.getByText("These dates are after the plan ends, Jan 31.")).toBeTruthy();
    // a plan that starts next week, seen this week
    vi.setSystemTime(new Date(2026, 11, 2, 12));
    rerender(<View sched={sched} from="2026-11-30" to="2026-12-06" />);
    expect(screen.getByText("These dates are before the plan starts, Dec 7.")).toBeTruthy();
  });
});
