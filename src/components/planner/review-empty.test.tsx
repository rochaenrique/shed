import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { COMMANDS } from "@/logic/commands";
import { emptyText, showEmptySections } from "@/logic/review-empty";
import type { ReviewPartId } from "@/logic/review-sections";
import { ReviewView } from "./review-view";

/** Sections of Review with nothing to say are left out, and it says so (user, 1 Jan 2027). */
const plan = (more: PlanInput["work"] = []): PlanInput => ({
  ...emptyPlan("2026-12-07"),
  horizon: { start: "2026-12-07", end: "2026-12-20" },
  work: [{ id: "essay", name: "Essay", color: "#111", demand: { kind: "fixed", hours: 4 }, priority: 1 }, ...more],
});
const draw = (inputs = plan(), log: LogEntry[] = []) =>
  render(<ReviewView inputs={inputs} sched={null} log={log} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />);
const has = (part: string) => !!document.querySelector(`[data-review-section][data-catchup="${part}"]`);
const line = (part: ReviewPartId) => screen.queryByTestId(`empty-sections-${part}`);
const named = (part: ReviewPartId) => within(line(part)!).getAllByRole("button").slice(1).map((b) => b.textContent!.replace("· ", ""));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
  showEmptySections(false);
});
afterEach(() => vi.useRealTimers());

describe("Sections of Review with nothing to say", () => {
  it("are left out, counted and named at the end of their part; a press shows them, another leaves them out again", () => {
    draw();
    expect([has("inbox"), has("backlog"), has("done"), has("overdue")]).toEqual([false, false, false, false]);
    // these have something to do even with nothing to say
    expect([has("summary"), has("give")]).toEqual([true, true]);
    expect(named("went")).toContain("Done");
    const names = named("decide");
    expect(names).toEqual(expect.arrayContaining(["Inbox", "Backlog", "Behind and overdue"]));
    const button = within(line("decide")!).getByRole("button", { expanded: false });
    expect(button.textContent).toBe(`${emptyText(names.length)}, not shown`);
    const before = document.querySelectorAll("[data-review-section]").length;
    fireEvent.click(button);
    expect(document.querySelectorAll("[data-review-section]").length).toBe(before + names.length);
    expect([has("inbox"), has("backlog"), has("done")]).toEqual([true, true, false]);
    expect(line("decide")!.textContent).toContain("Hide the");
    fireEvent.click(within(line("decide")!).getByRole("button", { expanded: true }));
    expect(has("inbox")).toBe(false);
  });

  it("one with something in it shows and isn't named", () => {
    draw(plan([{ id: "bank", name: "Call the bank", color: "#333", demand: { kind: "fixed", hours: 1 }, status: "inbox" }]), [{ id: "d", at: 1, kind: "done", workId: "essay", date: "2026-12-08" }]);
    expect([has("inbox"), has("done"), has("backlog")]).toEqual([true, true, false]);
    expect(named("decide")).not.toContain("Inbox");
    expect(named("went")).not.toContain("Done");
  });

  it("the search still finds one, and the line makes way for it", () => {
    draw();
    const box = screen.getByLabelText("Find in this view");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "going stale" } });
    expect(has("stale")).toBe(true);
    expect(line("decide")).toBeNull();
    fireEvent.change(box, { target: { value: "" } });
    expect(has("stale")).toBe(false);
  });

  it("showing them is a command", () => expect(COMMANDS.some((c) => c.id === "review-empty")).toBe(true));
});
