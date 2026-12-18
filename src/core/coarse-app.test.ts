import { describe, expect, it } from "vitest";
import { acceptEntry, changeDates, changesSinceAccepted, seriesItem } from "./accept";
import { APP_COARSE, COARSE_AUTO_DAYS, coarseFor } from "./coarse";
import { emptyPlan } from "./examples";
import { fixBlock } from "./fixed";
import { isAggregate } from "./lazy";
import { entry, LogEntrySchema, viewLog, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { requestKey } from "./replan";
import { roughDay, schedule, summedOccurrence } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";
import { taskRows } from "./task-rows";

/**
 * Far days by week in the app (PlanInput.coarse, coarse.ts coarseFor): when it's on, what a summed far
 * task carries for the views (ScheduleBucket.summed), and acting on one of its occurrences.
 */
const solver = createNodeSolver();
const TODAY = "2026-12-07";

/** Mon 7 Dec 2026 to Sun 28 Feb 2027, 4 h a day: own work due 13 Jan, plants every 3 days */
function plan(): PlanInput {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2027-02-28";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  const c = "#60a5fa";
  p.work = [
    { id: "own", name: "Essay", color: c, demand: { kind: "fixed", hours: 6 }, deadline: "2027-01-13" },
    { id: "plants", name: "Plants", color: c, demand: { kind: "fixed", hours: 1 }, repeat: { every: 3 } },
  ];
  return PlanInputSchema.parse(p);
}

describe("far days by week: when it's on (coarseFor)", () => {
  const at = (end: string, more: Partial<PlanInput> = {}) => ({ ...plan(), ...more, horizon: { start: TODAY, end } });
  it("auto: on past six weeks from today, off within them", () => {
    expect(coarseFor(at("2027-01-17"), TODAY)).toBeUndefined();
    // 42 days from Mon 7 Dec is Sun 17 Jan; one more is on
    expect(COARSE_AUTO_DAYS).toBe(42);
    expect(coarseFor(at("2027-01-18"), TODAY)).toEqual(APP_COARSE);
    // counted from today, not the plan's start: a plan that started long ago and ends soon stays off
    expect(coarseFor({ ...at("2027-01-31"), horizon: { start: "2026-09-01", end: "2027-01-31" } }, "2027-01-10")).toBeUndefined();
    // planning past days too counts from the start
    expect(coarseFor({ ...at("2027-01-31"), horizon: { start: "2026-09-01", end: "2027-01-31" }, planAhead: true }, "2027-01-10")).toEqual(APP_COARSE);
  });
  it("always and off override the length", () => {
    expect(coarseFor(at("2026-12-20", { coarse: "always" }), TODAY)).toEqual(APP_COARSE);
    expect(coarseFor(at("2027-12-31", { coarse: "off" }), TODAY)).toBeUndefined();
  });
  it("is part of a re-plan request's identity", () => {
    const p = plan();
    expect(requestKey({ inputs: p, log: [] })).not.toBe(requestKey({ inputs: p, log: [], coarse: APP_COARSE }));
  });
  it("round-trips through the plan as text", () => {
    for (const mode of ["always", "off"] as const) {
      const p = { ...plan(), coarse: mode };
      const text = planToText(p);
      expect(text).toContain(`far days by week: ${mode}`);
      const back = parsePlanText(text, { base: p, palette: ["#60a5fa"], newId: () => "x" });
      expect(back.ok && back.value.coarse).toBe(mode);
    }
    expect(planToText(plan())).not.toContain("far days by week");
  });
});

describe("a summed far task in the views (ScheduleBucket.summed)", () => {
  it("names its occurrences and their windows, and acts on the one holding a day", async () => {
    const s = await schedule(plan(), solver, [], { now: { date: TODAY, minute: 0 }, coarse: { ...APP_COARSE, relaxFix: false } });
    const agg = s.buckets.filter((b) => isAggregate(b.id));
    expect(agg.length).toBeGreaterThan(0);
    // the one with most occurrences (a week holds two or three; the plan's last, maybe one)
    const b = agg.filter((x) => x.id.startsWith("plants@~")).sort((x, y) => y.summed!.ids.length - x.summed!.ids.length)[0];
    expect(b.summed!.ids.length).toBeGreaterThan(1);
    expect(b.summed?.series).toBe("plants");
    expect(b.summed?.parent).toBe("plants");
    expect(b.summed?.ids.length).toBe(b.summed?.windows.length);
    // a readable name: "Plants · 3 times, week of Jan 25"
    expect(b.name).toMatch(/^Plants · \d+ times, (week of \w+ \d+|\w+ \d+ – \w+ \d+)$/);
    // every occurrence id is what it would be one by one
    for (const id of b.summed!.ids) expect(id).toMatch(/^plants@\d{4}-\d{2}-\d{2}$/);
    // the one whose window holds the day; before them all, the first
    const [from, to] = b.summed!.windows[1];
    expect(summedOccurrence(b, from)).toBe(b.summed!.ids[from === b.summed!.windows[0][1] ? 0 : 1]);
    expect(summedOccurrence(b, to)).toBe(b.summed!.ids[1]);
    expect(summedOccurrence(b, "2026-01-01")).toBe(b.summed!.ids[0]);
    // a plain task: its own id
    expect(summedOccurrence(s.buckets.find((x) => x.id === "own")!, "2027-01-01")).toBe("own");
    // far days are rough
    expect(roughDay(s, s.stats.coarse!.nearEnd)).toBe(false);
    expect(roughDay(s, "2027-02-10")).toBe(true);
  }, 60_000);

  it("plans an occurrence one by one once it's acted on (logged, finished or removed)", async () => {
    const p = plan();
    const o = { now: { date: TODAY, minute: 0 }, coarse: { ...APP_COARSE, relaxFix: false } };
    const s = await schedule(p, solver, [], o);
    const b = s.buckets.find((x) => x.id.startsWith("plants@~"))!;
    const one = summedOccurrence(b, b.summed!.windows[0][0]);
    // finished: made one by one, and out of the summed task
    const log: LogEntry[] = [entry({ kind: "done", workId: one, date: TODAY })];
    const s2 = await schedule(p, solver, log, o);
    expect(s2.buckets.some((x) => x.id === one)).toBe(true);
    expect(s2.buckets.find((x) => x.id === b.id)?.summed?.ids ?? []).not.toContain(one);
    // removed: gone, and out of the summed task
    const s3 = await schedule({ ...p, dismissed: [one] }, solver, [], o);
    expect(s3.buckets.some((x) => x.id === one)).toBe(false);
    expect(s3.buckets.find((x) => x.id === b.id)?.summed?.ids ?? []).not.toContain(one);
  }, 60_000);

  it("fixes a dragged summed block on its occurrence, as a new block (fixed.ts)", async () => {
    const p = plan();
    const s = await schedule(p, solver, [], { now: { date: TODAY, minute: 0 }, coarse: { ...APP_COARSE, relaxFix: false } });
    const b = s.buckets.filter((x) => x.id.startsWith("plants@~")).sort((x, y) => y.summed!.ids.length - x.summed!.ids.length)[0];
    const [from] = b.summed!.windows[1];
    const d = structuredClone(p);
    fixBlock(d, s, { workId: b.id, date: from, start: "10:00", hours: 1, from: { date: from, start: "09:00" } }, TODAY);
    expect(d.locks).toEqual([{ workId: summedOccurrence(b, from), date: from, hours: 1, start: "10:00" }]);
    expect(d.locks.some((l) => isAggregate(l.workId))).toBe(false);
  }, 60_000);

  it("lists a far occurrence in the task browser with the summed task it's in", async () => {
    const p = plan();
    const s = await schedule(p, solver, [], { now: { date: TODAY, minute: 0 }, coarse: { ...APP_COARSE, relaxFix: false } });
    const b = s.buckets.find((x) => x.id.startsWith("plants@~"))!;
    const rows = taskRows(p, s, [], TODAY, { generated: true });
    const r = rows.find((x) => x.w.id === b.summed!.ids[0])!;
    expect(r.summed).toEqual({ id: b.id, name: b.name, n: b.summed!.ids.length, hours: b.allocated });
    expect(r.left).toBeCloseTo(b.demand / b.summed!.ids.length);
    // a near occurrence: its own bucket, nothing summed
    expect(rows.find((x) => x.w.id === "plants@2026-12-07")?.summed).toBeUndefined();
  }, 60_000);
});

describe("changes since accepted, with far days by week (accept.ts)", () => {
  it("compares a series' occurrences and its summed task as one inside far cells", async () => {
    const p = plan();
    const now = { date: TODAY, minute: 0 };
    // accepted without far days by week: every occurrence one by one
    const full = await schedule(p, solver, [], { now });
    const accepted = viewLog([acceptEntry(full, TODAY)]).accepted;
    // then planned with it: the far occurrences are summed, the totals per cell the same
    const coarse = await schedule(p, solver, [acceptEntry(full, TODAY)], { now, coarse: { ...APP_COARSE, relaxFix: false } });
    const changes = changesSinceAccepted(coarse, accepted, TODAY);
    // no summed task shows up as all new, and no occurrence as all gone
    const far = changes.filter((c) => c.workId.includes("plants@") && (isAggregate(c.workId) || c.more.some((x) => x.to) || c.less.some((x) => x.to)));
    const moved = far.reduce((a, c) => a + c.more.reduce((x, y) => x + y.hours, 0), 0);
    const plants = coarse.buckets.filter((x) => isAggregate(x.id) && x.id.startsWith("plants@")).reduce((a, x) => a + x.allocated, 0);
    expect(plants).toBeGreaterThan(0);
    expect(moved).toBeLessThan(plants);
  }, 60_000);

  it("reads a series the same in both forms, and shows a cell's dates", () => {
    expect(seriesItem("plants@2027-03-05")).toBe("plants@~");
    expect(seriesItem("plants@~2027-03-01")).toBe("plants@~");
    expect(seriesItem("ev@2027-03-04#s0:Math")).toBe("ev@~#s0:Math");
    expect(seriesItem("ev@~2027-03-01#s0:Math")).toBe("ev@~#s0:Math");
    expect(seriesItem("own")).toBeNull();
    expect(changeDates({ date: "2027-03-01" })).toBe("Mar 1");
    expect(changeDates({ date: "2027-03-01", to: "2027-03-28" })).toBe("Mar 1–28");
    expect(changeDates({ date: "2027-03-29", to: "2027-04-25" })).toBe("Mar 29–Apr 25");
  });

  it("keeps the new accept fields through the log (sync carries log entries as they are)", async () => {
    const s = await schedule(plan(), solver, [], { now: { date: TODAY, minute: 0 }, coarse: { ...APP_COARSE, relaxFix: false } });
    const e = acceptEntry(s, TODAY);
    const back = LogEntrySchema.parse(JSON.parse(JSON.stringify(e)));
    const a = viewLog([back]).accepted!;
    expect(a.near).toBe(s.stats.coarse!.nearEnd);
    expect(a.cells?.length).toBe(s.stats.coarse!.farCells.length);
  }, 60_000);
});
