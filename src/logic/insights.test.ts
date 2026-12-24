import { beforeAll, describe, expect, it } from "vitest";
import { acceptEntry } from "@/core/accept";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { changesShown, daysOffShown, daysText, keptShown, reviewInsights, roomsShown, spanText, stagesShown, whereShown, type InsightsOf } from "./insights";

const TODAY = "2026-12-09";
const plan: PlanInput = {
  ...emptyPlan("2026-12-07"),
  horizon: { start: "2026-12-07", end: "2027-01-03" },
  events: [{ id: "lunch", title: "Lunch", category: "meal", start: "13:00", end: "14:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }] as PlanInput["events"],
  work: [{ id: "essay", name: "Essay", color: "#4488cc", demand: { kind: "fixed", hours: 10 }, deadline: "2026-12-18", priority: 1 }],
};
let sched: Schedule;
let log: LogEntry[];
beforeAll(async () => {
  sched = await schedule(plan, createNodeSolver());
  const at = Date.parse("2026-12-07T08:00:00Z");
  const accepted = { ...acceptEntry(sched, "2026-12-07"), at } as Extract<LogEntry, { kind: "accept" }>;
  log = [
    { ...accepted, alloc: [{ workId: "essay", date: "2026-12-07", hours: 3 }] },
    { id: "c", at: at + 1, kind: "checkin", workId: "essay", date: "2026-12-07", hours: 2, block: "day", outcome: "done" },
  ];
});
const of = (more: Partial<InsightsOf> = {}) => reviewInsights({ inputs: plan, sched, log, range: { from: "2026-12-07", to: "2026-12-13" }, together: false, today: TODAY, minute: 600, ...more });

describe("Review's sections", () => {
  it("say days one by one, and many as a span", () => {
    expect(spanText({ from: TODAY, to: TODAY })).toBe("Wed Dec 9");
    expect(daysText(["2026-12-07", "2026-12-08"])).toBe("Mon Dec 7, Tue Dec 8");
    expect(daysText(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-11"])).toBe("4 days, Dec 7 – Dec 11");
  });

  it("where the time went: rows with their share, and nothing for dates to come", () => {
    const w = whereShown(of(), TODAY)!;
    expect(w.rows.map((r) => [r.name, r.hours, r.share])).toEqual([["Essay", 2, "100%"]]);
    expect(w.periods[0].parts).toEqual([{ key: "essay", name: "Essay", color: "#4488cc", value: 2 }]);
    expect(whereShown(of({ range: { from: "2026-12-14", to: "2026-12-20" } }), TODAY)).toBeNull();
  });

  it("how much of the plan was kept: each kind of hour, or why there's no number", () => {
    const k = keptShown(of());
    expect(k.missing).toBeNull();
    expect(k.kinds.reduce((t, d) => t + d.hours, 0)).toBe(3);
    expect(k.periods[0]).toMatchObject({ when: "Mon Dec 7", of: 3 });
    expect(k.periods[0].tasks[0].text).toBe(k.periods[0].text);
    expect(keptShown(of({ log: [] })).missing).toMatch(/^Not enough logged yet/);
    expect(changesShown(of({ log: [] }))).toEqual({ replans: [], since: null });
  });

  it("where the hours ahead go: every stage, with the steps that took something", () => {
    const st = stagesShown(of(), TODAY)!;
    expect(st.dates).toMatch(/^Dec 9 – Dec 13/);
    expect(st.stages.map((g) => g.key)).toEqual(["routine", "around", "fixed", "due", "free"]);
    expect(st.stages[0].steps[0]).toMatchObject({ name: "Repeating events", });
    expect(st.stages[0].steps[0].parts[0]).toMatchObject({ name: "Lunch", text: "−5h · 5 days, Dec 9 – Dec 13" });
    expect(st.stages[0].steps[0].takes).toMatch(/^−/);
    // a day opens on its steps, a week on its days
    expect(st.periods[0].days).toBeNull();
    expect(st.periods[0].steps.length).toBeGreaterThan(0);
    const past = stagesShown(of({ range: { from: "2026-12-01", to: "2026-12-06" } }), TODAY)!;
    expect([past.dates, past.none]).toEqual([null, "These dates are over: pick a range that reaches past today to see where its hours go."]);
    expect(stagesShown(of({ sched: null }), TODAY)).toBeNull();
  });

  it("room before deadlines: about, until the solver has checked it", () => {
    const r = roomsShown(of(), TODAY)!;
    expect(r.estimate).toBe(true);
    expect(r.rooms[0]).toMatchObject({ when: "by Dec 18", critical: true, over: null });
    expect(r.rooms[0].free).toMatch(/^≈/);
    expect(r.rooms[0].tasks[0].text).toMatch(/ left · due Fri Dec 18$/);
    expect(roomsShown(of({ sched: null }), TODAY)).toBeNull();
  });

  it("a day off: what it costs, apart from what you fixed there", () => {
    expect(daysOffShown(of())).toBeNull();
    const miss = (kind: "short" | "fixed") => ({ workId: "essay", hours: 1, kind });
    const free = { check: { today: 1, by: {}, off: [{ key: "today" as const, dates: [TODAY], misses: [miss("short"), miss("fixed")] }, { key: "tomorrow" as const, dates: ["2026-12-10"], misses: [miss("fixed")] }, { key: "weekend" as const, dates: ["2026-12-12", "2026-12-13"], misses: [] }] }, fresh: true };
    const off = daysOffShown(of({ free }))!;
    expect(off.map((o) => [o.says, o.lost])).toEqual([["lost", 1], ["fixed", 0], ["fits", 0]]);
    expect(off[0].misses.map((m) => m.text)).toEqual(["1h short by Fri Dec 18", "1h you fixed there"]);
    expect(off[2].name).toBe("The weekend · Sat Dec 12, Sun Dec 13");
  });
});
