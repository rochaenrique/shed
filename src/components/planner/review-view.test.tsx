import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { presetRange, REVIEW_PRESETS } from "@/core/review";
import type { PlanInput } from "@/core/schema";
import { COMMANDS } from "@/logic/commands";
import { showEmptySections } from "@/logic/review-empty";
import { ReviewView } from "./review-view";
import { findInView } from "./view-find";

const HORIZON = { start: "2026-11-02", end: "2027-01-31" };
const plan = (): PlanInput => ({
  ...emptyPlan(HORIZON.start),
  horizon: HORIZON,
  work: [
    { id: "essay", name: "Essay", color: "#111", demand: { kind: "fixed", hours: 40 }, priority: 1 },
    { id: "gym", name: "Gym", color: "#222", demand: { kind: "fixed", hours: 40 }, priority: 1 },
  ],
});
const log: LogEntry[] = [
  { id: "c1", at: 1, kind: "checkin", workId: "essay", date: "2026-12-08", hours: 1, block: "day" },
  { id: "c2", at: 2, kind: "checkin", workId: "gym", date: "2026-11-20", hours: 2, block: "day" },
  { id: "d1", at: 3, kind: "done", workId: "gym", date: "2026-11-20" },
];

function Harness() {
  const [range, setRange] = useState(() => presetRange("this-week", "2026-12-09", HORIZON));
  return <ReviewView inputs={plan()} sched={null} log={log} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={range} onRange={setRange} />;
}
const title = () => screen.getByTestId("review-dates").textContent;
const preset = (name: string) => within(screen.getByRole("group", { name: "Dates to review" })).getByRole("button", { name });

beforeEach(() => {
  // (the sections with nothing to say are in review-empty.test.tsx)
  showEmptySections(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
});
afterEach(() => vi.useRealTimers());

describe("Review's dates", () => {
  it("opens on this week, worded as before", () => {
    render(<Harness />);
    expect(title()).toBe("Week of Dec 7 – Dec 13");
    expect(preset("This week").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Done this week (0)")).toBeTruthy();
    expect(screen.getByText("Coming up next week")).toBeTruthy();
    expect(screen.getByTitle("planned 0m, done 1h")).toBeTruthy();
  });

  it("another range: its hours and what was finished in it; the arrows step by its length", () => {
    render(<Harness />);
    fireEvent.click(preset("Last month"));
    expect(title()).toBe("Nov 2026");
    expect(screen.getByText("Done last month (1)")).toBeTruthy();
    expect(screen.getByTitle("planned 0m, done 2h")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(title()).toBe("Dec 2026");
    expect(preset("This month").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(preset("Last 4 weeks"));
    expect(title()).toBe("Nov 12 – Dec 9");
    expect(screen.getByLabelText("All areas").textContent).toBe("3h done of 0m planned");
    fireEvent.click(screen.getByRole("button", { name: "Previous 28 days" }));
    expect(title()).toBe("Oct 15 – Nov 11");
  });

  it("from and to of your own; a start after the end moves the end", () => {
    render(<Harness />);
    const type = (field: string, text: string) => {
      fireEvent.click(screen.getByRole("button", { name: field }));
      const box = screen.getByRole("textbox", { name: "Type a day" });
      fireEvent.change(box, { target: { value: text } });
      fireEvent.keyDown(box, { key: "Enter" });
    };
    type("Review from", "2026-12-20");
    expect(title()).toBe("Dec 20 – Dec 20");
    type("Review to", "2026-12-24");
    expect(title()).toBe("Dec 20 – Dec 24");
  });

  it("each choice is a command", () => {
    const ids = COMMANDS.map((c) => c.id);
    for (const k of [...REVIEW_PRESETS.map((p) => p.key), "pick", "next", "prev"]) expect(ids).toContain(`review-range-${k}`);
  });
});

describe("Review by area", () => {
  afterEach(() => localStorage.clear());
  const inputs: PlanInput = { ...plan(), work: [...plan().work, { id: "cards", name: "Cards", color: "#333", demand: { kind: "fixed", hours: 1 }, priority: 1, repeat: { every: 1 } }] };
  const cards: LogEntry[] = [{ id: "c3", at: 4, kind: "checkin", workId: "cards@2026-12-08", date: "2026-12-08", hours: 1, block: "day" }];

  it("a repeating task's hours are apart, or in its area with the switch; there's a command for it", () => {
    render(<ReviewView inputs={inputs} sched={null} log={cards} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />);
    const areas = () => within(screen.getByRole("list", { name: "Hours by area" })).queryAllByRole("listitem").map((x) => x.textContent);
    const button = screen.getByRole("button", { name: "Count repeating tasks in their areas" });
    expect(areas()).toEqual([]);
    expect(screen.getByLabelText("All areas").textContent).toContain("on repeating tasks and what events make");
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(areas()).toEqual(["Cards1h / 0m"]);
    expect(screen.getByLabelText("All areas").textContent).toBe("1h done of 0m planned");
    fireEvent.click(button);
    expect(areas()).toEqual([]);
    expect(COMMANDS.some((c) => c.id === "review-together")).toBe(true);
  });
});

describe("Find in Review", () => {
  it("narrows the lists and goes from match to match across them", async () => {
    const p = plan();
    p.work.push(
      { id: "i1", name: "Call the bank", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "inbox" },
      { id: "i2", name: "Water plants", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "inbox" },
      { id: "b1", name: "Call grandma", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "backlog" },
    );
    render(<ReviewView inputs={p} sched={null} log={[]} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={presetRange("this-week", "2026-12-09", HORIZON)} onRange={vi.fn()} />);
    act(() => findInView("review"));
    const box = screen.getByLabelText("Find in this view");
    fireEvent.change(box, { target: { value: "call" } });
    const at = () => document.querySelector("[data-find-current]")?.textContent;
    await waitFor(() => expect(screen.getByTestId("find-count").textContent).toBe("1 of 3"));
    expect(screen.queryByText("Water plants")).toBeNull();
    // the first is in the inbox; then the backlog, and what holds work up, its row opened
    expect(at()).toContain("Call the bank");
    const inHolding = () => !!document.querySelector("[data-find-current]")?.closest('[data-catchup="holding"]');
    expect(inHolding()).toBe(false);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(at()).toContain("Call grandma");
    fireEvent.keyDown(box, { key: "Enter" });
    expect([at()?.includes("Call the bank"), inHolding()]).toEqual([true, true]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect([at()?.includes("Call the bank"), inHolding()]).toEqual([true, false]);
  });
});
