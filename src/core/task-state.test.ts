import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { entry } from "./log";
import { remindersOn } from "./reminders";
import { rangeReview } from "./review";
import type { PlanInput, Work } from "./schema";
import { matches, taskRows } from "./task-rows";
import { overdueIds } from "./task-state";
import { catchUpLists } from "./today";
import { viewLog } from "./log";

const START = "2026-11-30";
const TODAY = "2026-12-09";
const PAST = "2026-12-04";
const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#fff", demand: { kind: "fixed", hours: 2 }, deadline: PAST, ...extra });
function plan(work: Work[]): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.work = work;
  return p;
}

describe("overdue is one thing", () => {
  const p = plan([
    w("late"),
    w("undecided", { status: "inbox" }),
    w("someday", { status: "backlog" }),
    w("gone", { status: "dropped" }),
    w("ticked"),
    w("logged"),
    w("ahead", { deadline: "2026-12-15" }),
    w("nudge", { reminder: {} }),
    w("group", { demand: { kind: "fixed", hours: 0 } }),
    w("part", { parent: "group", deadline: undefined }),
    w("weekly", { repeat: { every: 7 }, start: START, deadline: undefined }),
  ]);
  const log = [entry({ kind: "done", workId: "ticked", date: PAST }), entry({ kind: "checkin", workId: "logged", date: PAST, hours: 2, block: "day" })];
  const expected = [...overdueIds(p, log, TODAY)].sort();

  it("past its deadline and not done; an inbox task counts, one put in the backlog or dropped doesn't", () => {
    expect(expected.filter((x) => !x.includes("@"))).toEqual(["late", "part", "undecided"]);
  });

  it("is the same in Catch up, Review, the task lists and the search", () => {
    const rows = taskRows(p, null, log, TODAY, { generated: true });
    expect(rows.filter((r) => r.overdue).map((r) => r.w.id).sort()).toEqual(expected);
    expect(rows.filter((r) => matches(r, "overdue", "words", TODAY)).map((r) => r.w.id).sort()).toEqual(expected);
    expect(catchUpLists(p, null, log, TODAY).overdue.map((x) => x.id).sort()).toEqual(expected);
    expect(rangeReview(p, null, log, { from: TODAY, to: TODAY }, TODAY).overdue.map((x) => x.id).sort()).toEqual(expected);
  });
});

it("a finished task isn't left in the inbox or the backlog", () => {
  const p = plan([w("a", { status: "inbox" }), w("b", { status: "inbox" }), w("c", { status: "backlog" })]);
  const log = ["a", "c"].map((workId) => entry({ kind: "done", workId, date: PAST }));
  const r = rangeReview(p, null, log, { from: TODAY, to: TODAY }, TODAY);
  expect([r.inbox.map((x) => x.id), r.backlog]).toEqual([["b"], []]);
});

it("a reminder waiting for a dropped task shows: nothing waits for what is dropped", () => {
  const p = plan([w("work", { status: "dropped" }), w("tell", { reminder: {}, deadline: undefined, after: ["work"] })]);
  expect(remindersOn(p, TODAY, viewLog([])).map((r) => r.work.id)).toEqual(["tell"]);
});
