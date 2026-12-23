import { describe, expect, it } from "vitest";
import { applyCapture, describeCapture, parseCapture } from "./capture";
import { readFieldRef, refDate, refOf, refText, setDay } from "./date-ref";
import { findEvents } from "./event-query";
import { emptyPlan } from "./examples";
import { editResolved } from "./horizon";
import { parsePlanText, planToText } from "./plan-text";
import { refChoices } from "./ref-choices";
import { DateRefSchema, PlanInputSchema, type PlanInput, type Work } from "./schema";
import { theReturn, theTrip } from "./trips";

const TODAY = "2026-12-08"; // a Tuesday
let n = 0;
const newId = () => `n${++n}`;
const task = (id: string, name: string, extra: Partial<Work> = {}): Work => ({ id, name, color: "#60a5fa", demand: { kind: "fixed", hours: 2 }, ...extra });

/** Lisbon from the 20th to the 30th, "Return home" marked on the 27th; Oslo in January. */
function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan("2026-12-07");
  p.horizon.end = "2027-03-31";
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.places = [{ name: "Home", home: true }, { name: "Lisbon" }, { name: "Oslo" }] as PlanInput["places"];
  p.routines = [{ id: "lis", name: "Lisbon", place: "Lisbon" }, { id: "osl", name: "Oslo", place: "Oslo" }];
  p.ranges = [
    { id: "osl-r", routine: "osl", from: "2027-01-20", to: "2027-01-25" },
    { id: "lis-r", routine: "lis", from: "2026-12-20", to: "2026-12-30" },
  ];
  p.markers = [{ id: "back", date: "2026-12-27", title: "Return home", kind: "other" }];
  p.events = [
    { id: "alg", title: "Algebra", category: "exam", start: "09:00", end: "11:00", date: "2026-12-29" },
    { id: "net", title: "Networks", category: "exam", start: "09:00", end: "11:00", date: "2027-01-08" },
  ];
  p.work = [task("essay", "Essay")];
  patch(p);
  return p;
}
const day = (text: string, p = plan(), today = TODAY) => {
  const r = readFieldRef(text, { input: p, today, due: true });
  return r.ok ? r.date : r.error;
};
const capture = (line: string, p = plan(), today = TODAY) => parseCapture(line, today, p.work, { plan: p })!;

describe("the trip is the days away, not a marker for coming back", () => {
  it("after counts from its last day and before from its first, in the searches and the date fields", () => {
    const q = (t: string) => findEvents(t, plan(), TODAY).hits.map((h) => h.title);
    expect(q("exams after the trip")).toEqual(["Networks"]);
    expect(q("exams during the trip")).toEqual(["Algebra"]);
    expect(q("exams before the trip")).toEqual([]);
    expect(day("the day after the trip")).toBe("2026-12-31");
    expect(day("after the trip")).toBe("2026-12-31");
    expect(day("the trip + 2 days")).toBe("2027-01-01");
    expect(day("the day before the trip")).toBe("2026-12-19");
    expect(day("before my trip")).toBe("2026-12-19");
    expect(day("the trip")).toBe("2026-12-20");
    expect(day("end of the trip")).toBe("2026-12-30");
  });

  it("the return is the marker when there is one, else the trip's last day", () => {
    for (const t of ["I return", "when I return", "the return", "end of the return"]) expect(day(t), t).toBe("2026-12-27");
    expect(findEvents("exams once I return", plan(), TODAY).hits.map((h) => h.title)).toEqual(["Algebra", "Networks"]);
    const none = plan((p) => void (p.markers = []));
    expect(day("the return", none)).toBe("2026-12-30");
    expect(day("the day after I return", none)).toBe("2026-12-31");
    expect(day("after the trip", plan((p) => void ((p.ranges = []), (p.markers = []))))).toMatch(/No trip/);
  });

  it("with several, the next one from today; a named one by its name", () => {
    expect(theTrip(plan(), TODAY)?.id).toBe("lis-r");
    expect(theTrip(plan(), "2026-12-25")?.id).toBe("lis-r");
    expect(theTrip(plan(), "2027-01-02")?.id).toBe("osl-r");
    expect(day("the day after the Oslo trip")).toBe("2027-01-26");
    expect(day("the day before the trip to Oslo")).toBe("2027-01-19");
    expect(day("the day after Lisbon")).toBe("2026-12-31");
    // Lisbon's marker isn't Oslo's
    expect(theReturn(plan(), "2027-01-02")).toMatchObject({ period: { id: "osl-r" } });
    expect(day("I return from Oslo")).toBe("2027-01-25");
  });

  it("days away inside a longer trip are part of it", () => {
    const p = plan((d) => void d.ranges!.push({ id: "in", routine: "osl", from: "2026-12-22", to: "2026-12-23" }));
    expect(day("after the trip", p)).toBe("2026-12-31");
  });

  it("an event, a marker or a task really called that keeps meaning it", () => {
    const ev = plan((p) => void p.events.push({ id: "t", title: "Trip", category: "", start: "10:00", end: "11:00", date: "2026-12-12" }));
    expect(day("the day after the trip", ev)).toBe("2026-12-13");
    const tk = plan((p) => void p.work.push(task("t", "The trip", { deadline: "2026-12-14" })));
    expect(day("the day after the trip", tk)).toBe("2026-12-15");
    expect(capture("Laundry 1h after the trip", tk)).toMatchObject({ name: "Laundry", hours: 1, after: { id: "t" } });
    expect(capture("Laundry 1h after the trip", tk).from).toBeUndefined();
  });
});

describe("a date that follows a trip", () => {
  const following = () =>
    plan((p) => {
      const input = structuredClone(p);
      for (const [id, field, text] of [["a", "deadline", "the day before the trip"], ["b", "start", "the day after the trip"], ["c", "deadline", "end of the trip"]] as const) {
        const w = task(id, `Task ${id}`);
        const r = readFieldRef(text, { input, today: TODAY });
        if (r.ok) setDay(w, field, r.date!, r.ref);
        p.work.push(w);
      }
    });

  it("moves when the trip's dates do, and keeps its day when they are deleted", () => {
    const moved = editResolved(following(), TODAY, (d) => void Object.assign(d.ranges!.find((r) => r.id === "lis-r")!, { from: "2026-12-22", to: "2027-01-03" }));
    const get = (p: PlanInput, id: string) => p.work.find((w) => w.id === id)!;
    expect([get(moved, "a").deadline, get(moved, "b").start, get(moved, "c").deadline]).toEqual(["2026-12-21", "2027-01-04", "2027-01-03"]);
    const gone = editResolved(moved, TODAY, (d) => void (d.ranges = []));
    expect(get(gone, "a").deadline).toBe("2026-12-21");
    expect(planToText(gone)).toContain("deadline: 2026-12-21");
  });

  it("is kept where an older build doesn't refuse it", () => {
    const w = following().work.find((x) => x.id === "a")!;
    expect(w).toMatchObject({ deadline: "2026-12-19", deadlinePeriod: { kind: "period", id: "lis-r", edge: "start", days: -1 } });
    expect(w.deadlineRef).toBeUndefined();
    expect(DateRefSchema.safeParse(w.deadlinePeriod).success).toBe(false);
  });

  it("goes back to a plain date or another thing without leaving the trip behind", () => {
    const w = following().work.find((x) => x.id === "a")!;
    setDay(w, "deadline", "2026-12-28", { kind: "event", id: "alg", days: -1 });
    expect(w.deadlinePeriod).toBeUndefined();
    setDay(w, "deadline", "2026-12-28");
    expect(refOf(w, "deadline")).toBeUndefined();
  });

  it("round-trips through the plan's text", () => {
    const p = PlanInputSchema.parse(following());
    const text = planToText(p);
    expect(text).toContain("deadline: the day before Lisbon");
    expect(text).toContain("start: the day after Lisbon");
    expect(text).toContain("deadline: end of Lisbon");
    const back = parsePlanText(text, { base: p, palette: ["#60a5fa"], newId });
    expect(back.ok, back.ok ? "" : back.errors.join("; ")).toBe(true);
    if (!back.ok) return;
    expect(back.value.work).toEqual(p.work);
    expect(planToText(back.value)).toBe(text);
  });

  it("reads back from its text whatever else has the name", () => {
    const twins = plan((p) => {
      p.routines = [{ id: "t", name: "Trip", place: "Lisbon" }];
      p.ranges = [{ id: "one", routine: "t", from: "2026-12-20", to: "2026-12-30" }, { id: "two", routine: "t", from: "2027-01-20", to: "2027-01-25" }];
    });
    const same = plan((p) => void p.markers.push({ id: "m", title: "Lisbon", date: "2026-12-11", kind: "other" }));
    for (const [p, ids] of [[twins, ["one", "two"]], [same, ["lis-r", "osl-r"]], [plan(), ["lis-r", "osl-r"]]] as const)
      for (const id of ids)
        for (const ref of [{ edge: "start" }, { edge: "end" }, { edge: "end", days: 1 }, { edge: "start", days: 1 }, { edge: "end", days: -14 }, { edge: "start", days: -1 }] as const) {
          const want = { kind: "period" as const, id, ...ref };
          const text = refText(want, p);
          const r = readFieldRef(text, { input: p, today: TODAY });
          expect(r.ok && r.ref, text).toEqual(want);
          expect(r.ok && r.date).toBe((refDate(p, want, TODAY) as { date: string }).date);
        }
    expect(refText({ kind: "period", id: "two", edge: "end", days: 1 }, twins)).toBe("the day after period Trip from 2027-01-20");
  });
});

describe("a trip in the names to pick", () => {
  const ask = (text: string, field: "deadline" | "start" = "deadline") => refChoices(text, { input: plan(), today: TODAY, field });
  it("lists it by its name or as the trip, with the day it gives", () => {
    expect(ask("the day after the tr").list.map((c) => [c.name, c.what, c.date, c.text])).toEqual([
      ["Lisbon", "trip", "2026-12-31", "the day after Lisbon"],
      ["Oslo", "trip", "2027-01-26", "the day after Oslo"],
    ]);
    expect(ask("before the lisbon trip").list.map((c) => [c.name, c.date])).toEqual([["Lisbon", "2026-12-19"]]);
    expect(ask("end of lis").list[0]).toMatchObject({ date: "2026-12-30", text: "end of Lisbon" });
    expect(ask("the day before ").list.map((c) => c.name)).toContain("Lisbon");
    expect(ask("the day after I return").none).toBeUndefined();
  });
  it("its text reads as what it says", () => {
    for (const t of ["the day after the tr", "before osl", "end of lis", "lis"]) for (const c of ask(t).list) expect(day(c.text), c.text).toBe(c.date);
  });
});

describe("a trip in quick add", () => {
  it("before it: due the day before, and following it", () => {
    for (const line of ["Pack 1h before the trip", "Pack 1h due before the trip", "Pack before the trip 1h", "Pack 1h antes del viaje", "Pack 1h due the day before the trip"]) {
      const c = capture(line);
      expect(c, line).toMatchObject({ name: "Pack", hours: 1, due: { date: "2026-12-19", ref: { kind: "period", id: "lis-r", edge: "start", days: -1 } } });
    }
    const p = plan();
    const w = applyCapture(p, capture("Pack 1h before the trip"), newId, "#60a5fa");
    expect(w).toMatchObject({ deadline: "2026-12-19", deadlinePeriod: { id: "lis-r" } });
  });

  it("after it: from the day after its last day", () => {
    const c = capture("Laundry 1h after the trip");
    expect(c).toMatchObject({ name: "Laundry", hours: 1, from: { date: "2026-12-31", name: "Lisbon" } });
    expect(c.due ?? c.after ?? c.date).toBeUndefined();
    expect(describeCapture(c)).toContain("from 2026-12-31, after Lisbon");
    expect(applyCapture(plan(), c, newId, "#60a5fa")).toMatchObject({ start: "2026-12-31", startPeriod: { id: "lis-r", edge: "end", days: 1 } });
    expect(capture("Report 3h after the Oslo trip")).toMatchObject({ name: "Report", from: { date: "2027-01-26" } });
    expect(capture("Report 3h after the trip due 2027-01-20")).toMatchObject({ name: "Report", date: "2027-01-20", from: { date: "2026-12-31" } });
    expect(applyCapture(plan(), capture("Water the plants after the trip reminder"), newId, "#60a5fa")).toMatchObject({ reminder: {}, start: "2026-12-31" });
  });

  it("when I return: from the day after the marker; without a trip the words stay in the name", () => {
    expect(capture("Laundry 1h when I return")).toMatchObject({ name: "Laundry", from: { date: "2026-12-28", name: "Return home", ref: { kind: "marker", id: "back", days: 1 } } });
    const none = plan((p) => void ((p.ranges = []), (p.markers = [])));
    expect(capture("Laundry 1h after the trip", none).name).toBe("Laundry 1h after the trip");
    expect(capture("Ask Ana when she calls 1h").name).toBe("Ask Ana when she calls");
  });

  it("other days counted from something, after due", () => {
    expect(capture("Slides 2h due 2 days before Networks")).toMatchObject({ name: "Slides", due: { date: "2027-01-06" } });
    expect(describeCapture(capture("Slides 2h due the day after the trip"))).toContain("due 2026-12-31, the day after Lisbon");
  });
});
