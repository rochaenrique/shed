import { expect, it } from "vitest";
import type { TaskRow } from "@/core/task-rows";
import { listItems, nextText, occurrenceDay, removedDates, searchChips } from "./task-list";

const TODAY = "2026-12-08";
const row = (id: string, name: string): TaskRow => ({ w: { id, name, color: "#888", demand: { kind: "fixed", hours: 1 } }, project: null, status: "next", done: false, deadline: null, overdue: false, left: 1, today: 0, shortfall: 0, next: null, toPick: false });

it("folds a series into one item under its own name, unless asked not to", () => {
  const rows = [row("a", "Essay"), row("p@2026-12-10", "Plants ↻ Thu Dec 10"), row("p@2026-12-09", "Plants ↻ Wed Dec 9")];
  expect(listItems(rows, true)).toMatchObject([{ kind: "task" }, { kind: "series", group: { name: "Plants", open: 2, left: 2, rows: [{ w: { id: "p@2026-12-09" } }, {}] } }]);
  expect(listItems(rows, false)).toHaveLength(3);
});

it("reads back a search only when some of it is a filter", () => {
  expect(searchChips("essay plan", TODAY, "words")).toBeNull();
  expect(searchChips("essay overdue", TODAY, "words")!.map((c) => !!c.text)).toEqual([false, true]);
});

it("the dates of a series and of its next block", () => {
  expect(occurrenceDay("p@2026-12-10")).toBe("Thu Dec 10");
  expect(occurrenceDay("class@2026-12-10#0")).toBe("for Thu Dec 10");
  expect(occurrenceDay("essay")).toBeNull();
  expect(removedDates(["p@2026-12-10", "q@2026-12-10"], "p@")).toEqual(["p@2026-12-10"]);
  expect(nextText({ date: TODAY, start: 840 }, TODAY)).toBe("today 14:00");
  expect(nextText({ date: "2026-12-10", start: 840 }, TODAY)).toBe("Thu Dec 10 14:00");
  expect(nextText({ date: "2027-03-02", start: 840, rough: true }, TODAY)).toBe("in Mar 2027");
});
