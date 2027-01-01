import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { OvercommitSummary } from "@/core/overcommit";
import type { Schedule } from "@/core/schedule";
import { IssuesBanner } from "./results";

const over = (more: Partial<OvercommitSummary>) =>
  ({ issues: [{ severity: "error", folded: true, message: "Essay is 15m short of its 2h by Dec 14." }], overcommit: { total: 2.25, byWhen: null, gapByWhen: 2.25, groups: [{ id: "e", name: "Essay", short: 2.25, items: [] }], suggestions: [], ...more } }) as unknown as Schedule;
const text = () => document.body.textContent!;

it("work left out by a plan the solver didn't finish isn't said to be too much, and names no task as short", () => {
  const { rerender } = render(<IssuesBanner sched={over({ unsure: "stopped" })} solveError={null} />);
  expect(screen.getByTestId("over-unsure").textContent).toContain("ran out of time");
  expect(text()).not.toMatch(/more than you have|Essay|Everything fits/);
  rerender(<IssuesBanner sched={over({ unsure: "working" })} solveError={null} />);
  expect(text()).toBe("Still working out if everything fits.");
});
it("what is sure is said as before, or as the least it is", () => {
  const { rerender } = render(<IssuesBanner sched={over({})} solveError={null} />);
  expect(screen.getByTestId("overcommit").textContent).toContain("2h15 more than you have.");
  rerender(<IssuesBanner sched={over({ unsure: "stopped", byWhen: "2026-12-14", gapByWhen: 1 })} solveError={null} />);
  expect(screen.getByTestId("overcommit").textContent).toContain("At least 1h more than you have, first by");
});
