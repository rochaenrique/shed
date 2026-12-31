import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { emptyPlan } from "./examples";
import { entry, removeEntries, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { labelOnly } from "./relabel";
import type { PlanInput, Work } from "./schema";
import { staleTasks } from "./stale";

const TODAY = "2026-12-31";
const ago = (n: number) => addDays(TODAY, -n);
const at = (n: number) => new Date(`${ago(n)}T10:00:00`).getTime();
const task = (id: string, more: Partial<Work> = {}): Work => ({ id, name: id, color: "#888888", demand: { kind: "fixed", hours: 1 }, ...more });
function plan(work: Work[], more: Partial<PlanInput> = {}): PlanInput {
  const p = emptyPlan("2026-11-02");
  p.horizon.end = "2027-01-31";
  return { ...p, work, ...more };
}
/** Versions made so many days ago, the last one the plan as it is; each its own copy, as when a file is read. */
const stale = (made: [ago: number, p: PlanInput][], log: LogEntry[] = []) => staleTasks(made.at(-1)![1], log, structuredClone(made.map(([n, inputs]) => ({ at: at(n), inputs }))), TODAY);
const ids = (...a: Parameters<typeof stale>) => stale(...a).map((x) => `${x.workId} ${x.days}`);

describe("going stale (DESIGN §3.14)", () => {
  it("a task untouched for 15 days is, one edited since isn't; an edit of another task doesn't count", () => {
    const old = plan([task("a"), task("b"), task("c")]);
    const now = plan([task("a"), task("b", { name: "b2" }), task("c", { priority: 3 })]);
    expect(ids([[30, old], [20, plan([task("a"), task("b"), task("c", { priority: 3 })])], [3, now]])).toEqual(["a 30", "c 20"]);
    expect(ids([[15, plan([task("a")])]])).toEqual(["a 15"]);
    expect(ids([[14, plan([task("a")])]])).toEqual([]);
  });

  it("time logged, a mark on its checklist and being reopened count; skipping it doesn't", () => {
    const p = plan([task("time"), task("skip"), task("step"), task("again")]);
    const finished = { ...entry({ kind: "done", workId: "again", date: ago(25) }), at: at(25) };
    const log: LogEntry[] = [
      entry({ kind: "checkin", workId: "time", date: ago(4), hours: 1, block: "day", outcome: "done" }),
      entry({ kind: "checkin", workId: "skip", date: ago(4), hours: 0, block: "day", outcome: "skipped" }),
      entry({ kind: "step", workId: "step", step: "s", value: 1, date: ago(2) }),
      finished,
    ];
    expect(ids([[30, p]], log)).toEqual(["skip 30"]);
    const reopened = removeEntries(log, (e) => e.id === finished.id).map((e) => ({ ...e, at: at(3) }));
    expect(ids([[30, p]], [...log, ...reopened])).toEqual(["skip 30"]);
  });

  it("doesn't ask about what is finished, parked, repeating, a group, or has a day to come", () => {
    const p = plan(
      [
        task("P", { demand: { kind: "fixed", hours: 0 } }),
        task("part", { parent: "P" }),
        task("done"),
        task("gone", { status: "dropped" }),
        task("someday", { status: "backlog" }),
        task("daily", { repeat: { every: 1 } as Work["repeat"] }),
        task("later", { start: addDays(TODAY, 3) }),
        task("began", { start: ago(5) }),
        task("fixed"),
        task("inbox", { status: "inbox" }),
      ],
      { locks: [{ workId: "fixed", date: addDays(TODAY, 2), hours: 1 }] as PlanInput["locks"] },
    );
    const out = stale([[30, p]], [entry({ kind: "done", workId: "done", date: ago(20) })]);
    expect(out.map((x) => [x.workId, x.part])).toEqual([["part", true], ["inbox", false]]);
  });

  it("Keep starts its days again, the setting moves the line, and without versions nobody knows", () => {
    const p = plan([task("a", { kept: ago(2) }), task("b")]);
    expect(ids([[30, p]])).toEqual(["b 30"]);
    expect(ids([[30, { ...p, staleAfter: 31 }]])).toEqual([]);
    expect(ids([[30, { ...p, staleAfter: 2 }]])).toEqual(["b 30", "a 2"]);
    expect(ids([[30, { ...p, staleAfter: "never" }]])).toEqual([]);
    expect(staleTasks(p, [], undefined, TODAY)).toEqual([]);
  });

  it("both load back from the plan's text, and neither plans again", () => {
    const p = plan([task("a", { kept: "2026-12-30" })], { staleAfter: 20 });
    const r = parsePlanText(planToText(p), { base: p, palette: ["#888888"], newId: () => "n" });
    expect(r.ok && [r.value.work[0].kept, r.value.staleAfter]).toEqual(["2026-12-30", 20]);
    expect(labelOnly(plan([task("a")]), p)).toEqual([]);
    expect(labelOnly(plan([task("a")]), plan([task("a", { kept: "2026-12-30", priority: 3 })]))).toBeNull();
  });
});
