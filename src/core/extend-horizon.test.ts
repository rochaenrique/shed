import { describe, expect, it } from "vitest";
import { acceptEntry } from "./accept";
import { emptyPlan } from "./examples";
import { entry, type LogEntry } from "./log";
import { schedule, type Schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

// Extending a plan's end (TODO "Longer plans", item 1): what happened before today stays as it was.
const START = "2026-11-30"; // Monday
const TODAY = "2026-12-03"; // Thursday
const NOW = { date: TODAY, minute: 13 * 60 };
const solver = createNodeSolver();

function plan(end: string): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = end;
  p.capacity.weekday = [4, 4, 4, 4, 4, 2, 0];
  p.events = [{ id: "lab", title: "Lab", category: "class", start: "10:00", end: "12:00", weekdays: [1], project: "Lab" }];
  p.series = [{ id: "s", project: "Lab", rules: [{ generates: { name: "prep", hours: 0.5, from: -1, to: -1 } }] }];
  p.work = [
    { id: "a", name: "Essay", color: "#111111", demand: { kind: "fixed", hours: 10 }, deadline: "2026-12-10" },
    { id: "b", name: "Reading", color: "#222222", demand: { kind: "fixed", hours: 6 } },
    { id: "c", name: "Report", color: "#333333", demand: { kind: "fixed", hours: 3 }, deadline: "2026-12-20" },
    { id: "r", name: "Weekly", color: "#444444", demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 } },
  ];
  return p;
}

const checkins: LogEntry[] = [
  entry({ kind: "checkin", workId: "a", date: "2026-11-30", hours: 2, block: "day" }),
  entry({ kind: "checkin", workId: "b", date: "2026-12-01", hours: 1, block: "day" }),
  entry({ kind: "checkin", workId: "a", date: "2026-12-02", hours: 1.5, block: "day" }),
];

/** hours per task on a date, and the day's blocks */
function day(s: Schedule, date: string) {
  const di = s.days.findIndex((d) => d.date === date);
  const hours: Record<string, number> = {};
  s.buckets.forEach((b, bi) => {
    if (s.alloc[bi][di] > 1e-9) hours[b.id] = s.alloc[bi][di];
  });
  const blocks = s.days[di].sessions.map((x) => [s.buckets[x.bucketIndex].id, x.start, x.duration]);
  return { frozen: s.days[di].frozen, hours, blocks };
}

describe("extending the plan's end", () => {
  it("keeps days before today as they were, and plans what was after the old end", async () => {
    const short = plan("2026-12-13");
    const first = await schedule(short, solver, checkins, { now: NOW });
    expect(first.afterEnd?.map((a) => a.workId)).toEqual(["c"]);
    const log = [...checkins, acceptEntry(first, TODAY)];
    const before = await schedule(short, solver, log, { now: NOW });
    const after = await schedule(plan("2027-01-31"), solver, log, { now: NOW });

    for (const date of ["2026-11-30", "2026-12-01", "2026-12-02"]) {
      expect(day(after, date)).toEqual(day(before, date));
      expect(day(after, date).frozen).toBe(true);
    }
    // the report due after the old end gets its time now
    expect(after.afterEnd).toBeUndefined();
    expect(after.buckets.find((b) => b.id === "c")!.allocated).toBeCloseTo(3);
    // a lab every Tuesday to the new end, each with its prep, and a weekly occurrence each week
    expect(after.buckets.filter((b) => b.id.startsWith("lab@")).length).toBe(9);
    expect(after.buckets.filter((b) => /^r@/.test(b.id)).length).toBe(9);
  });

  it("today's hours stay as accepted when the new days aren't needed for them", async () => {
    const short = plan("2026-12-13");
    const log = [...checkins, acceptEntry(await schedule(short, solver, checkins, { now: NOW }), TODAY)];
    const before = await schedule(short, solver, log, { now: NOW });
    const after = await schedule(plan("2027-01-31"), solver, log, { now: NOW });
    expect(Object.keys(day(before, TODAY).hours).length).toBeGreaterThan(0);
    expect(day(after, TODAY).hours).toEqual(day(before, TODAY).hours);
  });
});

describe("the accepted plan over a longer plan (TODO 'Before more days' A5)", () => {
  it("stores the last day it covered; days after it aren't 'accepted 0'", async () => {
    const short = plan("2026-12-13");
    const first = await schedule(short, solver, checkins, { now: NOW });
    const acc = acceptEntry(first, TODAY);
    expect(acc.kind === "accept" && acc.to).toBe("2026-12-13");
    const log = [...checkins, acc];
    const longer = await schedule(plan("2027-01-31"), solver, log, { now: NOW });
    const { changesSinceAccepted } = await import("./accept");
    const changes = changesSinceAccepted(longer, acc as Extract<LogEntry, { kind: "accept" }>, TODAY);
    // nothing after Dec 13 counts as a change from the accepted plan
    expect(changes.flatMap((c) => [...c.less, ...c.more]).every((x) => x.date <= "2026-12-13")).toBe(true);
  });

  it("reads an older entry (no `to`) as covering every day, as before", async () => {
    const { acceptedTo } = await import("./log");
    expect(acceptedTo({})).toBe("9999-12-31");
    expect(acceptedTo({ to: "2026-12-13" })).toBe("2026-12-13");
  });
});
