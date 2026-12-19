import { describe, expect, it } from "vitest";
import { ACCEPT_DAYS, acceptEntry, changesSinceAccepted } from "./accept";
import { comparePlans } from "./branches";
import { coarseFor } from "./coarse";
import { endMoveReview, applyEndMove, rollingKeep } from "./end-move";
import { addDays } from "./dates";
import { emptyPlan } from "./examples";
import { drawnTo, editResolved, fixedEndFor, resolveHorizon, rollingEnd } from "./horizon";
import { icsUntil, planToIcs, DEFAULT_ICS } from "./ics";
import { viewLog, type LogEntry } from "./log";
import { parsePlanText, planToText } from "./plan-text";
import { prepareModel, schedule } from "./schedule";
import { PlanInputSchema, type PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const TODAY = "2026-12-07";
const NOW = { date: TODAY, minute: 8 * 60 };
const solver = createNodeSolver();
const c = "#60a5fa";

/** A semester plan ending 20 Dec: an essay, undated reading, a weekly habit, a Tuesday class that makes prep. */
function plan(): PlanInput {
  const p = emptyPlan(TODAY);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  delete p.capacity.weekGrid;
  p.work = [
    { id: "essay", name: "Essay", color: c, demand: { kind: "fixed", hours: 6 }, deadline: "2026-12-16" },
    { id: "reading", name: "Reading", color: c, demand: { kind: "fixed", hours: 3 } },
    { id: "gym", name: "Gym", color: c, demand: { kind: "fixed", hours: 1 }, repeat: { every: 7 } },
  ];
  p.events = [{ id: "calc", title: "Calculus", category: "class", start: "09:00", end: "10:30", weekdays: [1], generates: [{ name: "prep", hours: 0.5, from: -1, to: -1 }] }];
  return PlanInputSchema.parse(p);
}
const rolling = (p = plan()): PlanInput => ({ ...p, horizon: { ...p.horizon, rolling: true } });

describe("a rolling end (horizon.ts)", () => {
  it("is today plus two years, never before the start", () => {
    expect(rollingEnd(TODAY)).toBe("2028-12-07");
    expect(rollingEnd("2028-02-29")).toBe("2030-03-01");
    expect(rollingEnd("2020-01-01", "2026-12-07")).toBe("2026-12-07");
  });

  it("is computed when read; a fixed plan is the same object", () => {
    const fixed = plan();
    expect(resolveHorizon(fixed, TODAY)).toBe(fixed);
    const p = rolling();
    const view = resolveHorizon(p, TODAY);
    expect(view.horizon.end).toBe("2028-12-07");
    expect(resolveHorizon(p, TODAY)).toBe(view);
    expect(resolveHorizon(view, TODAY)).toBe(view);
    expect(resolveHorizon(p, "2026-12-08").horizon.end).toBe("2028-12-08");
    expect(p.horizon.end).toBe("2026-12-20");
  });

  it("changes nothing stored as days pass", async () => {
    const p = rolling();
    const before = JSON.stringify(p);
    for (const day of [TODAY, "2027-03-01"]) {
      expect(JSON.stringify(editResolved(p, day, () => {}))).toBe(before);
      await schedule(p, solver, [], { now: { date: day, minute: 0 }, coarse: coarseFor(p, day) });
      expect(JSON.stringify(p)).toBe(before);
    }
    // an edit of something else keeps the stored end; the text copy of the plan read back does too
    const named = editResolved(p, "2027-03-01", (d) => void (d.name = "x"));
    expect(named.horizon).toEqual(p.horizon);
    const view = resolveHorizon(p, "2027-03-01");
    const pasted = editResolved(p, "2027-03-01", () => {
      const r = parsePlanText(planToText(view), { base: view, palette: [c], newId: () => "n" });
      if (!r.ok) throw new Error(r.errors.join("; "));
      return r.value;
    });
    expect(pasted.horizon).toEqual(p.horizon);
  });

  it("becomes fixed when an edit sets a date", () => {
    const p = rolling();
    expect(editResolved(p, TODAY, (d) => void (d.horizon.end = "2027-02-01")).horizon).toEqual({ start: TODAY, end: "2027-02-01" });
    const on = editResolved(plan(), TODAY, (d) => void (d.horizon.rolling = true));
    expect(on.horizon).toEqual({ start: TODAY, end: "2026-12-20", rolling: true });
    // back to fixed: far enough that nothing dated drops out
    const view = resolveHorizon(p, TODAY);
    expect(fixedEndFor(view, TODAY)).toBe("2027-03-08");
    expect(fixedEndFor({ ...view, markers: [{ id: "m", date: "2027-06-20", title: "Exam", kind: "other" }] }, TODAY)).toBe("2027-06-20");
  });

  it("never leaves work after the end", async () => {
    const p = plan();
    p.work.push({ id: "later", name: "Thesis", color: c, demand: { kind: "fixed", hours: 8 }, deadline: "2028-05-01" });
    const fixed = await schedule(p, solver, [], { now: NOW });
    expect(fixed.afterEnd?.map((a) => a.workId)).toEqual(["later"]);
    const open = await schedule(rolling(p), solver, [], { now: NOW, coarse: coarseFor(rolling(p), TODAY) });
    expect(open.afterEnd ?? []).toEqual([]);
    expect(open.status).toBe("ok");
    expect(open.days.at(-1)!.date).toBe("2028-12-07");
  }, 60_000);

  it("keeps the model small: two years add rows for far cells, not switches", () => {
    const p = rolling();
    const size = (end: string | null) => {
      const x = end ? { ...plan(), horizon: { start: TODAY, end } } : p;
      return prepareModel(x, [], { now: NOW, coarse: coarseFor({ ...x, coarse: "always" }, TODAY) });
    };
    const two = size(null);
    const quarter = size("2027-03-07");
    expect(two.plan.days.length).toBe(732);
    expect(two.model.binaries).toBeLessThanOrEqual(quarter.model.binaries);
    // weekly repeats and class prep far out are summed per cell: far fewer tasks than occurrences (~208)
    expect(two.plan.buckets.length).toBeLessThan(90);
    expect(two.model.lp.length).toBeLessThan(400_000);
  });

  it("accepts six months of it, and a new day isn't a change", async () => {
    const p = rolling();
    const at = (date: string, log: LogEntry[] = []) => schedule(p, solver, log, { now: { date, minute: 8 * 60 }, coarse: coarseFor(p, date) });
    const e = acceptEntry(await at(TODAY), TODAY);
    if (e.kind !== "accept") throw new Error(e.kind);
    expect(e.to! <= addDays(TODAY, ACCEPT_DAYS)).toBe(true);
    expect(e.to! > "2027-05-01").toBe(true);
    expect(e.alloc.every((a) => a.date <= e.to!)).toBe(true);
    expect(e.cells!.at(-1)!.to).toBe(e.to);
    // the day after: the end moved a day, nothing else
    const next = addDays(TODAY, 1);
    const later = await at(next, [e]);
    const far = changesSinceAccepted(later, viewLog([e]).accepted, next).flatMap((c) => [...c.less, ...c.more]).filter((x) => x.date > "2027-03-01");
    expect(far).toEqual([]);
  }, 60_000);

  it("goes through Moving the end once: undated work and classes stop at the old end, the habit goes on", () => {
    const p = plan();
    const m = endMoveReview(p, rollingEnd(TODAY))!;
    expect(m.drifting.map((x) => x.id)).toEqual(["reading"]);
    expect(m.openRepeats.map((x) => x.id)).toEqual(["gym"]);
    expect(m.openClasses.map((x) => x.id)).toEqual(["calc"]);
    const keep = rollingKeep(m, TODAY);
    expect(keep).toEqual({ drifting: true, repeats: false, classes: true });
    applyEndMove(p, m, keep, true);
    expect(p.horizon).toEqual({ start: TODAY, end: "2026-12-20", rolling: true });
    expect(p.work.find((w) => w.id === "reading")!.deadline).toBe("2026-12-20");
    expect(p.work.find((w) => w.id === "gym")!.deadline).toBeUndefined();
    expect(p.events[0].to).toBe("2026-12-20");
    // an end already past: nothing is made overdue
    expect(rollingKeep(m, "2027-01-01")).toEqual({ drifting: false, repeats: false, classes: false });
  });

  it("round-trips as text: end: rolling", () => {
    const p = rolling();
    const text = planToText(resolveHorizon(p, TODAY));
    expect(text).toContain(`start: ${TODAY}\nend: rolling`);
    expect(text).not.toContain("dates:");
    const back = parsePlanText(text, { base: p, palette: [c], newId: () => "n" });
    expect(back.ok && back.value.horizon).toEqual(p.horizon);
    expect(back.ok && planToText(back.value)).toBe(text);
    // without a plan to take the last fixed end from
    const bare = parsePlanText(text, { palette: [c], newId: () => "n" });
    expect(bare.ok && bare.value.horizon).toEqual({ start: TODAY, end: TODAY, rolling: true });
    const dated = parsePlanText(text.replace("end: rolling", "end: 2027-01-10"), { base: p, palette: [c], newId: () => "n" });
    expect(dated.ok && dated.value.horizon).toEqual({ start: TODAY, end: "2027-01-10" });
    const short = parsePlanText(text.replace(`start: ${TODAY}\nend: rolling`, `dates: ${TODAY} to rolling`), { base: p, palette: [c], newId: () => "n" });
    expect(short.ok && short.value.horizon).toEqual(p.horizon);
  });

  it("exports three months, draws six, and compares two rolling plans as equal", () => {
    const view = resolveHorizon(rolling(), TODAY);
    expect(icsUntil(view, TODAY)).toBe("2027-03-08");
    expect(icsUntil(plan(), TODAY)).toBe("2026-12-20");
    const ics = planToIcs(view, null, [], { ...DEFAULT_ICS, now: new Date("2026-12-07T08:00:00") });
    expect(ics).toContain("DTSTART:20270302T090000");
    expect(ics).not.toContain("DTSTART:20270309T090000");
    expect(drawnTo(view.horizon, TODAY)).toBe("2027-06-07");
    expect(drawnTo(view.horizon, TODAY, "2028-01-05")).toBe("2028-01-05");
    expect(drawnTo(plan().horizon, TODAY, "2028-01-05")).toBe("2026-12-20");
    expect(comparePlans(rolling(), { ...rolling(), horizon: { start: TODAY, end: "2027-01-01", rolling: true } }).other).toBe(false);
  });
});
