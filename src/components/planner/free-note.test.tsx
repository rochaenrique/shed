import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { Schedule } from "@/core/schedule";
import { addDays } from "@/core/dates";
import { FreeNote } from "./free-note";

const TODAY = "2026-12-21";
/** 30 days of 4h; `due` hours of one task by Jan 13, spread from today */
function sched(due: number): Schedule {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: addDays(TODAY, i), capacity: 4, frozen: false, events: [] as { category: string }[] }));
  let left = due;
  const row = days.map(() => {
    const h = Math.min(4, left);
    left -= h;
    return h;
  });
  return { days: days.map((d, i) => ({ ...d, allocated: row[i] })), buckets: [{ mode: "fixed", deadline: "2027-01-13", shortfall: 0 }], alloc: [row] } as unknown as Schedule;
}
const inputs = () => {
  const p = emptyPlan(TODAY);
  p.markers = [{ id: "m", title: "Exam", date: "2027-01-14", kind: "exam" }];
  return p;
};

describe("the status bar's free", () => {
  it("names the room before the exam first", () => {
    render(<FreeNote inputs={inputs()} sched={sched(93)} today={TODAY} onClick={() => {}} />);
    expect(screen.getByTestId("free").textContent).toBe("3h free before Jan 14 · 24h after");
  });
  it("reads as before with room to spare", () => {
    render(<FreeNote inputs={inputs()} sched={sched(20)} today={TODAY} onClick={() => {}} />);
    expect(screen.getByTestId("free").textContent).toBe("100h free");
  });
});
