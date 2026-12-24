import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { createTree } from "@/core/history";
import { backlogText, presetRange } from "@/core/review";
import type { PlanInput, Work } from "@/core/schema";
import { backlogLooked, setBacklogLooked } from "@/logic/backlog-looked";
import { COMMANDS } from "@/logic/commands";
import { ReviewView } from "./review-view";
import { TaskBrowser } from "./task-browser";

const TODAY = "2026-12-09";
const w = (id: string, name: string, status?: Work["status"]): Work => ({ id, name, color: "#888888", demand: { kind: "fixed", hours: 2 }, ...(status && { status }) });
const plan = (work: Work[]): PlanInput => ({ ...emptyPlan("2026-12-07"), work });
const some = plan([w("a", "Essay"), w("b", "Learn to juggle", "backlog"), w("c", "Paint the shelf", "backlog")]);
const tree = (planId: string) => ({ ...createTree(some), planId });
const review = (inputs = some, planId = "p1") =>
  render(<ReviewView inputs={inputs} sched={null} log={[]} update={vi.fn()} record={vi.fn()} resolve={vi.fn()} range={presetRange("this-week", TODAY, inputs.horizon)} onRange={vi.fn()} tree={tree(planId)} />);
const line = () => screen.queryByTestId("backlog-line")?.textContent;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
});
afterEach(() => vi.useRealTimers());

describe("the backlog in Review", () => {
  it("says how many and when it was last looked at", () => {
    expect(backlogText(12, "2026-11-04", TODAY)).toBe("12 in the backlog, last looked at 5 weeks ago");
    expect(backlogText(1, undefined, TODAY)).toBe("1 in the backlog, not looked at yet");
    const ago = (d: string) => backlogText(2, d, TODAY).replace("2 in the backlog, last looked at ", "");
    expect(["2026-12-09", "2026-12-08", "2026-12-06", "2026-11-26", "2026-11-25", "2026-06-09"].map(ago)).toEqual(["today", "yesterday", "3 days ago", "13 days ago", "2 weeks ago", "6 months ago"]);
    // a clock that was ahead
    expect(ago("2026-12-20")).toBe("today");
  });

  it("nothing when it is empty; Review being open isn't looking", () => {
    review(plan([w("a", "Essay")]));
    expect(line()).toBeUndefined();
    review();
    expect(line()).toContain("2 in the backlog, not looked at yet");
    expect(backlogLooked("p1")).toBeUndefined();
  });

  it("Looked through it marks today, for this plan only", () => {
    setBacklogLooked("p1", "2026-11-04");
    review();
    expect(line()).toContain("last looked at 5 weeks ago");
    fireEvent.click(screen.getByRole("button", { name: "Looked through it" }));
    expect(line()).toContain("last looked at today");
    expect(screen.queryByRole("button", { name: "Looked through it" })).toBeNull();
    expect([backlogLooked("p1"), backlogLooked("p2")]).toEqual([TODAY, undefined]);
  });

  it("the palette's list of it counts: its filter, or a search for it", () => {
    const browser = (planId: string) => render(<TaskBrowser open planId={planId} onOpenChange={() => {}} inputs={some} sched={null} log={[]} update={() => {}} record={() => {}} onFind={() => {}} />);
    const a = browser("p1");
    expect(backlogLooked("p1")).toBeUndefined();
    const box = () => screen.getByRole("dialog").querySelector("input[aria-label]") as HTMLInputElement;
    act(() => void fireEvent.change(box(), { target: { value: "-backlog" } }));
    act(() => void fireEvent.change(box(), { target: { value: "juggle" } }));
    expect(backlogLooked("p1")).toBeUndefined();
    act(() => void fireEvent.change(box(), { target: { value: "backlog" } }));
    expect(backlogLooked("p1")).toBe(TODAY);
    a.unmount();
    browser("p2");
    act(() => void fireEvent.change(box(), { target: { value: "/" } }));
    const chip = screen.queryAllByRole("tab", { name: "Backlog" })[0] ?? screen.getByText("Backlog");
    fireEvent.click(chip);
    expect(backlogLooked("p2")).toBe(TODAY);
  });

  it("both have a command", () => {
    expect(COMMANDS.map((c) => c.id)).toEqual(expect.arrayContaining(["review-backlog", "backlog-looked"]));
  });
});
