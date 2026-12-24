import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { dueKey } from "@/core/due-time";
import type { Schedule } from "@/core/schedule";
import { addDays } from "@/core/dates";
import { FreeNote } from "./free-note";
import type { FreeAnswer } from "@/logic/free-check";

const TODAY = "2026-12-21";
/** 30 days of 4h; `due` hours of one task by Jan 13, spread from today */
function sched(due: number, deadline = "2027-01-13"): Schedule {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: addDays(TODAY, i), capacity: 4, frozen: false, windows: [[540, 780]], events: [] as { category: string }[] }));
  let left = due;
  const row = days.map(() => {
    const h = Math.min(4, left);
    left -= h;
    return h;
  });
  return { days: days.map((d, i) => ({ ...d, allocated: row[i] })), buckets: [{ id: "a", mode: "fixed", deadline, shortfall: 0 }], alloc: [row] } as unknown as Schedule;
}
const inputs = () => {
  const p = emptyPlan(TODAY);
  p.markers = [{ id: "m", title: "Exam", date: "2027-01-14", kind: "exam" }];
  return p;
};
const show = (s: Schedule, minute = 0, answer?: FreeAnswer) => {
  render(<FreeNote inputs={inputs()} sched={s} log={[]} today={TODAY} minute={minute} answer={answer} onClick={() => {}} />);
  return screen.getByTestId("free");
};

describe("the status bar's free time", () => {
  it("today's, then the room before the critical deadline, as an estimate until it is checked", () => {
    const b = show(sched(93));
    expect(b.textContent).toBe("Today ≈3h free of 4h · ≈3h free before Jan 14 (critical)");
    expect(b.title).toContain("Exam, Jan 14, is your critical deadline: the time before it is the fullest, 97% of 96h is needed");
    expect(b.title).toContain("An estimate");
  });
  it("the solver's numbers once they are in", () => {
    const b = show(sched(93), 0, { check: { today: 2, by: { [dueKey("2027-01-13")]: 94 }, off: [] }, fresh: true });
    expect(b.textContent).toBe("Today 2h free of 4h · 2h free before Jan 14 (critical)");
    expect(b.title).not.toContain("estimate");
  });
  it("all of today", () => {
    expect(show(sched(20)).textContent).toContain("All of today free (≈4h)");
  });
  it("nothing of it", () => {
    expect(show(sched(96)).textContent).toBe("Nothing free today · ≈0m free before Jan 14 (critical)");
  });
  it("a day with no hours left says so", () => {
    expect(show(sched(20), 800).textContent).toMatch(/^No hours left today · /);
  });
  it("with no deadline, only today", () => {
    expect(show(sched(20, "2027-01-19")).textContent).toBe("All of today free (≈4h)");
  });
});
