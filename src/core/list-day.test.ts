import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { bestFirst, moveRow, offers, extraTasks, untilNext, whyFirst, type DayTask } from "./list-day";
import { entry, type LogEntry } from "./log";
import { schedule } from "./schedule";
import type { PlanInput, Work } from "./schema";
import { createNodeSolver } from "./solver-node";

const D = "2026-12-07";
const t = (workId: string, x: Partial<DayTask> = {}): DayTask => ({
  workId, bucketIndex: workId.charCodeAt(0), name: workId, label: workId, color: "#ffffff", hours: 1, done: 0, left: 1, logged: 0, taskLeft: 5, last: false, must: false, essential: false, priority: 1, deadline: null, unblocks: 0, waits: [], put: null, skipped: false, finished: false, ...x,
});
const order = (xs: DayTask[], hours: number | null = null, first: ("priority" | "deadline")[] = []) => [...xs].sort(bestFirst(hours, first)).map((x) => x.workId).join("");

describe("best next: each rule decides, and only breaks a tie of the ones before", () => {
  // each better than `z` by its own rule, worse by every rule after it
  const worse = { essential: false, priority: 0.1, deadline: null, unblocks: 0 };
  const better = { essential: true, priority: 9, deadline: "2026-12-08", unblocks: 9 };
  it.each<[string, Partial<DayTask>, Partial<DayTask>, string]>([
    ["needed today", { ...worse, must: true, deadline: "2026-12-10" }, { ...better, put: 0, taskLeft: 0.25 }, "needed today for Thu Dec 10"],
    ["you put it on top", { ...worse, put: 0 }, { ...better, put: 1, taskLeft: 0.25 }, "you put it on top"],
    ["on top at all", { ...worse, put: 1 }, { ...better, taskLeft: 0.25 }, "you put it on top"],
    ["can be finished", { ...worse, taskLeft: 0.5 }, better, "can be finished in that time"],
    ["a must-do", { essential: true, priority: 0.1 }, { ...better, essential: false }, "a must-do"],
    ["priority", { priority: 2 }, { ...better, essential: false, priority: 1 }, "the highest priority"],
    ["the earlier deadline", { deadline: "2026-12-09" }, { deadline: "2026-12-10", unblocks: 9 }, "due first, Wed Dec 9"],
    ["a deadline before none", { deadline: "2026-12-09" }, { unblocks: 9 }, "due first, Wed Dec 9"],
    ["what waits for it", { unblocks: 2 }, { unblocks: 1 }, "2 tasks wait for it"],
  ])("%s", (_, first, second, why) => {
    // the letter says the plan's own order, the last rule: against it
    const [z, a] = [t("z", first), t("a", second)];
    expect(order([a, z], 0.5)).toBe("za");
    expect(whyFirst(z, a, 0.5)).toBe(why);
  });
  it("all the same: the plan's order", () => {
    expect(order([t("b"), t("a")], 0.5)).toBe("ab");
    expect(whyFirst(t("a"), t("b"), 0.5)).toBe("next in the plan");
  });
  it("without a time given, what the day gives it counts for finishing", () => {
    expect(order([t("a"), t("b", { taskLeft: 1 })])).toBe("ba");
    expect(whyFirst(t("b", { taskLeft: 1 }), t("a"))).toBe("can be finished today");
    // with 30m it can't
    expect(order([t("a"), t("b", { taskLeft: 1 })], 0.5)).toBe("ab");
  });
  it("two needed today, one at a time of the day", () => {
    const by = t("b", { must: true, deadline: D, deadlineTime: "14:00", by: 14 * 60 });
    expect(whyFirst(by, t("a"), 0.5)).toBe("due today at 14:00");
    expect(order([t("a", { must: true, deadline: D }), by], 0.5)).toBe("ba");
  });
  it("one put off comes last, whatever it is", () => expect(order([t("a", { skipped: true, must: true }), t("b", { priority: 0.1 })])).toBe("ba"));
  it("the other sorts lead with theirs", () => {
    const xs = [t("a", { must: true, priority: 0.5, deadline: "2026-12-20" }), t("b", { priority: 3 }), t("c", { deadline: "2026-12-08" })];
    expect(order(xs)).toBe("abc");
    expect(order(xs, null, ["priority"])).toBe("bca");
    expect(order(xs, null, ["deadline"])).toBe("cab");
  });
});

it("moves a row, and says no where it can't go", () => {
  const rows = [t("a"), t("b", { waits: ["a"] }), t("c"), t("d")];
  expect(moveRow(rows, "c", 0, [])).toEqual(["c"]);
  expect(moveRow(rows, "a", 1, [])).toBeNull();
  expect(moveRow(rows, "b", 0, [])).toBeNull();
  expect(moveRow(rows, "a", 0, [])).toBeNull();
  expect(moveRow(rows, "d", 1, ["a", "b"])).toEqual(["a", "d", "b"]);
  // moved down: everything down to it is as you left it
  expect(moveRow([t("a"), t("c"), t("d")], "a", 1, [])).toEqual(["c", "a"]);
});

describe("I have…", () => {
  const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });
  async function ask(hours: number, work: Work[], change: (p: PlanInput) => void = () => {}, log: LogEntry[] = []) {
    const p = emptyPlan(D);
    p.horizon.end = "2026-12-20";
    p.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
    p.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 3 }];
    p.work = work;
    change(p);
    const s = await schedule(p, createNodeSolver(), log, { now: { date: D, minute: 600 } });
    return { p, s, got: offers(p, s, log, D, 600, hours) };
  }
  it("one with its reason, and up to two others", async () => {
    const { got } = await ask(0.5, [w("a", 1, { minSession: 0.5 }), w("b", 0.5), w("c", 0.5, { priority: 2 }), w("d", 1, { minSession: 0.5 })]);
    expect(got.map((o) => [o.task.workId, o.hours, o.extra])).toEqual([["c", 0.5, false], ["b", 0.5, false], [expect.any(String), 0.5, false]]);
    expect(got[0].why).toBe("the highest priority");
    expect(got[1].why).toBe("can be finished in that time");
  });
  it("a longer task for the time there is, if it can be split that short", async () => {
    const { got } = await ask(0.5, [w("long", 2, { minSession: 1, priority: 3 }), w("split", 1, { minSession: 0.25 })]);
    expect(got.map((o) => o.task.workId)).toEqual(["split"]);
  });
  it("nothing fits: the shortest, and what it needs", async () => {
    const { got } = await ask(0.25, [w("x", 2, { minSession: 1 }), w("y", 1, { minSession: 0.75 })]);
    expect(got).toMatchObject([{ task: { workId: "y" }, needs: 0.75, why: "the shortest there is: it needs 45m" }]);
  });
  it("one that waits isn't offered; with the whole list waiting or done, ready ones of later days are", async () => {
    const { got } = await ask(1, [w("first", 1), w("then", 1, { after: ["first"] })]);
    expect(got.map((o) => o.task.workId)).toEqual(["first"]);
    const log = [entry({ kind: "checkin", workId: "a", date: D, hours: 3, block: "s:1", free: true, outcome: "done" })];
    const later = await ask(1, [w("a", 3), w("b", 4)], () => {}, log);
    expect(later.got).toMatchObject([{ task: { workId: "b" }, extra: true }]);
    expect(extraTasks(later.p, later.s, log, D, 600).map((x) => x.workId)).toEqual(["b"]);
  });
  it("one you set at a time is for that time", async () => {
    const { got } = await ask(1, [w("a", 1), w("b", 1)], (p) => (p.locks = [{ workId: "a", date: D, start: "15:00", hours: 1 }]));
    expect(got.map((o) => o.task.workId)).toEqual(["b"]);
  });
  it("nothing to do: nothing", async () => expect((await ask(1, [])).got).toEqual([]));
  it("on a Timeline day, the time until something with a time begins", () => {
    expect(untilNext([500, 660, 900], 600)).toBe(1);
    expect(untilNext([500], 600)).toBeNull();
  });
});
