import { describe, expect, it } from "vitest";
import { eventGives, giveHow, giveToCategory, givingOrder, moveGive, setGive } from "./event-give";
import { emptyPlan } from "./examples";
import { eventsToText, parseEventsText } from "./events-text";
import { gridFromWeekday } from "./week-grid";
import { labelOnly } from "./relabel";
import { PlanInputSchema, type CalendarEvent, type PlanInput } from "./schema";
import { parseSeriesText, seriesToText } from "./series-text";

// two weeks from a Monday, 09:00–17:00 every day
const MON = "2026-12-07";
const SUN = "2026-12-13";
const ev = (id: string, category: string, start: string, end: string, weekdays: number[], more: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title: id, category, start, end, weekdays, ...more }) as CalendarEvent;
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const base = (): CalendarEvent[] => [
  ev("calculus", "class", "09:00", "11:00", [0, 2]),
  ev("lunch", "meal", "12:00", "13:00", DAYS),
  ev("gym", "sport", "15:00", "16:00", [0, 1, 2, 3]),
  ev("supper", "meal", "20:00", "21:00", DAYS),
  { id: "dentist", title: "dentist", category: "health", start: "14:00", end: "15:00", date: "2026-12-08" } as CalendarEvent,
];
function plan(events = base(), more: Partial<PlanInput> = {}): PlanInput {
  const p = emptyPlan(MON);
  p.horizon = { start: MON, end: "2026-12-20" };
  p.capacity = { ...p.capacity, weekday: DAYS.map(() => 8), weekGrid: gridFromWeekday(DAYS.map(() => 8), 9) };
  return PlanInputSchema.parse({ ...p, events, ...more });
}
const NOW = { date: MON, minute: 0 };
const ask = (p: PlanInput, now = NOW, until: { date: string; time?: string } = { date: SUN }) => eventGives(p, now, until);
const hours = (g: ReturnType<typeof ask>) => Object.fromEntries(g.rows.map((r) => [r.eventId, Math.round(r.hours * 100) / 100]));
const set = (p: PlanInput, f: (d: PlanInput) => void) => {
  const d = structuredClone(p);
  f(d);
  return d;
};

describe("time events can give (DESIGN §8.8)", () => {
  it("with nothing set, counts repeating events whole, but no class, one-off event or time outside the work window", () => {
    const g = ask(plan());
    expect(hours(g)).toEqual({ lunch: 7, gym: 4 });
    expect(g).toMatchObject({ configured: false, total: { today: 2, hours: 11 } });
    expect(giveHow(ev("x", "Trip", "09:00", "10:00", [0]))).toBe("never");
    expect(giveHow(ev("x", "exam", "09:00", "10:00", [0]))).toBe("never");
  });

  it("follows the minimums: the gym at least 2 a week, lunch at least 30m; what isn't set leaves the total", () => {
    const g = ask(set(plan(), (d) => (setGive(d, "gym", "skip", 2), setGive(d, "lunch", "shorter", 30), d.events.push(ev("walk", "sport", "16:00", "17:00", [4])))));
    expect(hours(g)).toEqual({ gym: 2, lunch: 3.5, walk: 1 });
    expect(g.configured).toBe(true);
    expect(g.total.hours).toBeCloseTo(5.5);
    expect(g.rows.map((r) => r.how)).toEqual(["skip", "shorter", "unset"]);
  });

  it("never means never, and says nothing about the others", () => {
    const g = ask(set(plan(), (d) => setGive(d, "gym", "never")));
    expect(g.configured).toBe(false);
    expect(hours(g)).toEqual({ lunch: 7 });
  });

  it("counts an overlap once", () => {
    expect(ask(plan([ev("a", "", "10:00", "12:00", [0]), ev("b", "", "11:00", "13:00", [0])])).total.hours).toBeCloseTo(3);
  });

  it("counts from now today, and up to the deadline's time on its day", () => {
    expect(hours(ask(plan(), { date: MON, minute: 12 * 60 + 30 }, { date: MON }))).toEqual({ gym: 1 });
    expect(hours(ask(set(plan(), (d) => setGive(d, "lunch", "shorter", 30)), { date: MON, minute: 12 * 60 + 45 }, { date: MON }))).toEqual({ lunch: 0.25, gym: 1 });
    expect(hours(ask(plan(), NOW, { date: MON, time: "14:00" }))).toEqual({ lunch: 1 });
  });

  it("counts the times already gone this week towards the ones to keep", () => {
    // Wednesday: Monday's and Tuesday's gym are the two, so Wednesday's and Thursday's can go
    const g = ask(set(plan(), (d) => setGive(d, "gym", "skip", 2)), { date: "2026-12-09", minute: 0 });
    expect(g.rows[0]).toMatchObject({ eventId: "gym", dates: ["2026-12-09", "2026-12-10"] });
  });

  it("leaves a day changed by hand as it is", () => {
    const p = set(plan(), (d) => {
      setGive(d, "gym", "skip", 0);
      d.eventChanges = [{ id: "c", eventId: "gym", date: MON, start: "13:00", end: "14:00" }] as PlanInput["eventChanges"];
    });
    expect(ask(p).rows[0].dates).toEqual(["2026-12-08", "2026-12-09", "2026-12-10"]);
  });

  it("gives in the user's order, else skipped before shorter", () => {
    const p = set(plan(), (d) => (setGive(d, "lunch", "shorter"), setGive(d, "gym", "skip")));
    expect(givingOrder(p.events).map((e) => e.id)).toEqual(["gym", "lunch"]);
    const q = set(p, (d) => moveGive(d, "gym", 1));
    expect(givingOrder(q.events).map((e) => e.id)).toEqual(["lunch", "gym"]);
    expect(ask(q).rows.map((r) => r.eventId)).toEqual(["lunch", "gym"]);
  });

  it("applies one setting to its category's repeating events", () => {
    const p = set(plan(), (d) => (setGive(d, "lunch", "shorter", 45), giveToCategory(d, "lunch")));
    expect(p.events.map((e) => [e.id, e.give])).toEqual([["calculus", undefined], ["lunch", { how: "shorter", min: 45 }], ["gym", undefined], ["supper", { how: "shorter", min: 45 }], ["dentist", undefined]]);
  });

  it("doesn't plan again for it", () => {
    expect(labelOnly(plan(), set(plan(), (d) => setGive(d, "gym", "skip", 2)))).not.toBeNull();
  });

  it("is kept in the plan's text, for repeating events only", () => {
    const p = set(plan(), (d) => {
      setGive(d, "lunch", "shorter", 30);
      setGive(d, "gym", "skip", 2);
      setGive(d, "supper", "never");
      moveGive(d, "gym", 1);
    });
    const text = eventsToText(p.events, p.horizon);
    expect(text).toContain("gives 1st down to 30m");
    expect(text).toContain("gives 2nd down to 2 a week");
    expect(text).toContain("never gives");
    let n = 0;
    const back = parseEventsText(text, [], () => `n${++n}`);
    if (!back.ok) throw new Error(back.errors.join("; "));
    expect(Object.fromEntries(back.value.map((e) => [e.title, e.give]))).toEqual({ calculus: undefined, dentist: undefined, lunch: { how: "shorter", min: 30, rank: 1 }, gym: { how: "skip", min: 2, rank: 2 }, supper: { how: "never" } });
    for (const bad of [text.replace("down to 30m", "a little"), text.replace(/^(.*dentist.*)$/m, "$1, never gives")]) expect(parseEventsText(bad, [], () => `n${++n}`).ok).toBe(false);
  });

  it("is kept in a class block's text", () => {
    const p = emptyPlan(MON);
    let n = 0;
    const text = "SO\n  category: class\n  Tue 09:00-10:00, gives down to 30m";
    const r = parseSeriesText(text, p, () => `id${++n}`);
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(r.value.events[0].give).toEqual({ how: "shorter", min: 30 });
    expect(seriesToText({ ...p, events: r.value.events, series: r.value.series })).toContain("gives down to 30m");
    expect(parseSeriesText(text.replace("30m", "x"), p, () => `id${++n}`).ok).toBe(false);
  });
});
