import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { showEmptySections } from "@/logic/review-empty";
import { ReviewView } from "./review-view";
import { useKeylists } from "./roving";

const plan: PlanInput = {
  ...emptyPlan("2026-12-07"),
  horizon: { start: "2026-12-07", end: "2026-12-20" },
  work: [
    { id: "draft", name: "Draft", color: "#4488cc", demand: { kind: "fixed", hours: 4 }, priority: 1 },
    { id: "send", name: "Send it", color: "#4488cc", demand: { kind: "fixed", hours: 1 }, after: ["draft"], priority: 1 },
  ],
};
let sched: Schedule;
beforeAll(async () => void (sched = await schedule(plan, createNodeSolver())));
const onOpen = vi.fn();
function View() {
  useKeylists();
  return <ReviewView inputs={plan} sched={sched} log={[]} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} onOpen={onOpen} range={{ from: "2026-12-07", to: "2026-12-13" }} onRange={vi.fn()} />;
}
const section = (title: string) => within(screen.getByRole("heading", { name: title }).closest("section")!);

beforeEach(() => {
  // (the sections with nothing to say are in review-empty.test.tsx)
  showEmptySections(true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 8));
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Review: the rest (DESIGN §8.5)", () => {
  it("has the eight sections, and says what is missing instead of 0%", () => {
    render(<View />);
    for (const t of ["When there is time ahead", "When the work happens", "What holds work up", "Where more time could come from", "How the routine holds", "What gets done, and what gets skipped", "Estimates and pace", "Keeping the plan up"]) expect(screen.getByRole("heading", { name: t })).toBeTruthy();
    expect(section("What gets done, and what gets skipped").getByText(/^Not enough to say yet/)).toBeTruthy();
    expect(section("How the routine holds").getByText("No repeating event on the days so far.")).toBeTruthy();
    expect(section("When there is time ahead").getByRole("img", { name: "How full each day is" })).toBeTruthy();
  });

  it("opens a row on the tasks behind it, and a task from there", () => {
    render(<View />);
    const s = section("What holds work up");
    expect(s.queryByText(/waits for Draft/)).toBeNull();
    act(() => void fireEvent.click(s.getByRole("button", { name: /Waiting for another task/ })));
    expect(s.getByText(/^waits for Draft/)).toBeTruthy();
    act(() => void fireEvent.click(s.getByRole("button", { name: /^Send it/ })));
    expect(onOpen).toHaveBeenCalledWith("send");
  });
});
