import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { COMMANDS } from "@/logic/commands";
import type { GiveAsk } from "@/logic/run-command";
import { askGive } from "./review-gives";
import { ReviewView } from "./review-view";
import { useKeylists } from "./roving";

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const plan: PlanInput = {
  ...emptyPlan("2026-12-07"),
  horizon: { start: "2026-12-07", end: "2027-01-31" },
  events: [
    { id: "cls", title: "Calculus", category: "class", start: "10:00", end: "12:00", weekdays: [0] },
    { id: "lunch", title: "Lunch", category: "meal", start: "13:00", end: "14:00", weekdays: DAYS },
    { id: "snack", title: "Snack", category: "meal", start: "16:00", end: "16:30", weekdays: DAYS },
    { id: "gym", title: "Gym", category: "sport", start: "17:00", end: "18:00", weekdays: DAYS },
  ] as PlanInput["events"],
  work: [{ id: "essay", name: "Essay", color: "#4488cc", demand: { kind: "fixed", hours: 10 }, deadline: "2026-12-18", priority: 1 }],
};
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(plan, createNodeSolver())));
let now: PlanInput;

function View() {
  useKeylists();
  const [p, setP] = useState(plan);
  const update = (m: (d: PlanInput) => void) => {
    const d = structuredClone(p);
    m(d);
    now = d;
    setP(d);
  };
  return <ReviewView inputs={p} sched={sched} log={[]} update={update as never} record={vi.fn()} resolve={vi.fn()} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />;
}
const list = () => screen.getByRole("list", { name: /What events can give/ });
const row = (name: string) => within(within(list()).getByRole("listitem", { name }));
const order = () => within(list()).getAllByRole("listitem").map((r) => r.getAttribute("aria-label"));
const give = (id: string) => now.events.find((e) => e.id === id)!.give;
const ask = (a: GiveAsk) => act(() => askGive(a));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 8));
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView = vi.fn();
  now = plan;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Review: if events gave way (DESIGN §8.8)", () => {
  it("says how much more, and from which events, with nothing set", () => {
    render(<View />);
    expect(screen.getByTestId("gives").textContent).toMatch(/^Up to \S+ more by Dec 18 \(critical\), \S+ of it today$/);
    const table = within(screen.getByRole("table", { name: "If events gave way" }));
    expect(table.queryByText("Calculus")).toBeNull();
    const before = screen.getByTestId("gives").textContent;
    fireEvent.click(table.getByRole("button", { name: /Lunch/ }));
    expect(table.getByText(/^Without it: \d+ days, Dec 9 – Dec 18$/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    expect(row("Calculus").getByRole("button", { name: "Never" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(row("Gym").getByRole("button", { name: "Skipped" }));
    expect(give("gym")).toEqual({ how: "skip", min: 2 });
    expect(screen.getByTestId("gives").textContent).not.toBe(before);
    expect(table.getAllByText("not set, not in the total")).toHaveLength(2);
    // pressed again: undecided
    fireEvent.click(row("Gym").getByRole("button", { name: "Skipped" }));
    expect(give("gym")).toBeUndefined();
    expect(screen.getByTestId("gives").textContent).toBe(before);
  });

  it("sets the minimum, the order and the whole category, and the focus stays with the event", () => {
    render(<View />);
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(row("Lunch").getByRole("button", { name: "Shorter" }));
    fireEvent.change(row("Lunch").getByLabelText("At least this long"), { target: { value: "15m" } });
    expect(give("lunch")).toEqual({ how: "shorter", min: 15 });
    fireEvent.click(row("Lunch").getByRole("button", { name: "Apply to all in meal" }));
    expect(give("snack")).toEqual({ how: "shorter", min: 15 });
    expect(give("gym")).toBeUndefined();
    expect(order()).toEqual(["Lunch", "Snack", "Gym", "Calculus"]);
    fireEvent.click(row("Snack").getByRole("button", { name: "Gives sooner" }));
    expect(order().slice(0, 2)).toEqual(["Snack", "Lunch"]);
    // it's the first now: "sooner" is off, so another button of its row has the focus
    expect(document.activeElement?.closest("li")?.getAttribute("aria-label")).toBe("Snack");
  });

  it("goes from event to event with the moving keys, on the same button", () => {
    render(<View />);
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    const from = row("Lunch").getByRole("button", { name: "Shorter" });
    from.focus();
    fireEvent.keyDown(from, { key: "ArrowDown" });
    expect(document.activeElement).toBe(row("Snack").getByRole("button", { name: "Shorter" }));
  });

  it("does the same from the palette, on the event last used", () => {
    for (const id of ["review-give", "give-configure", "give-never", "give-shorter", "give-skip", "give-up", "give-down", "give-category"]) expect(COMMANDS.some((c) => c.id === id), id).toBe(true);
    render(<View />);
    // nothing picked yet: it opens the list and changes nothing
    ask("skip");
    expect(now).toBe(plan);
    expect(document.activeElement?.closest("li")?.getAttribute("aria-label")).toBe("Lunch");
    ask("shorter");
    ask("category");
    expect(give("snack")).toEqual({ how: "shorter", min: 30 });
    ask("down");
    expect(order().slice(0, 2)).toEqual(["Snack", "Lunch"]);
    ask("up");
    expect(order().slice(0, 2)).toEqual(["Lunch", "Snack"]);
    ask("never");
    expect(give("lunch")).toEqual({ how: "never" });
  });
});
