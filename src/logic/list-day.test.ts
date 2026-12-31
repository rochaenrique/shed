import { describe, expect, it } from "vitest";
import { compileCapacity } from "@/core/compile";
import { emptyPlan } from "@/core/examples";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { schedule, type Schedule } from "@/core/schedule";
import { applyEdit } from "@/core/schedule-edits";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { setDevice } from "./device";
import { addToDay, daysAsUsual, daysOn, didChoices, didMinutes, followWeek, headText, hoursByWeek, hoursToOffer, hoursTyped, keepMoved, listSort, listView, makeListDays, makeTimelineDays, movedBy, movedText, putRow, rowProgress, setListSort, setPickedDays, setShownDay, skipRow, tickRow, toAdd, undoDid, usualMinutes } from "./list-day";
import { paintDay } from "./timeline";

const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });

/** A plan, its log and its schedule, changed as the app would. */
async function app(change: (p: PlanInput) => void = () => {}, now = 12 * 60) {
  const inputs = emptyPlan(D);
  inputs.horizon.end = "2026-12-20";
  inputs.capacity.weekday = [6, 6, 6, 6, 6, 0, 0];
  inputs.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 3 }];
  inputs.work = [w("essay", 2, { deadline: "2026-12-08", priority: 2 }), w("slides", 1), w("read", 20, { priority: 0.5 })];
  change(inputs);
  const s = {
    inputs,
    log: [] as LogEntry[],
    sched: null as Schedule | null,
    date: D,
    today: D,
    now,
    update: (m: (d: PlanInput) => void) => m(inputs),
    record: (made: LogEntry[]) => void (s.log = [...s.log, ...made]),
    resolve: () => {},
    ask: async () => null as string[] | null,
    plan: async () => {
      s.sched = await schedule(structuredClone(inputs), createNodeSolver(), s.log, { now: { date: D, minute: s.now } });
      return s.view();
    },
    view: () => listView(inputs, s.sched, s.log, s.date, s.now, listSort())!,
  };
  await s.plan();
  return s;
}
const ids = (v: { rows: { workId: string }[] }) => v.rows.map((r) => r.workId);

describe("the kind of a day", () => {
  it("asks for the hours from now, and adds what's done", async () => {
    const s = await app((p) => delete p.dayKinds);
    didMinutes(s, { workId: "essay", left: 2 }, 120);
    s.ask = async () => ["3h"];
    expect(await makeListDays(s, [D])).toBe(true);
    expect(s.inputs.dayKinds).toMatchObject([{ from: D, to: D, kind: "list", hours: 5 }]);
    expect(headText(await s.plan())).toBe("2h done · 3h left of about 5h");
  });
  it("offers what's left of the day's free time", async () => {
    const s = await app((p) => delete p.dayKinds, 21 * 60);
    expect(hoursToOffer(s, D)).toBeLessThan(6);
    expect(hoursToOffer(s, "2026-12-08")).toBe(6);
  });
  it("the number offered, left as it is, follows the week and its events; one of your own stays, and can go back", async () => {
    const s = await app((p) => delete p.dayKinds);
    const day = "2026-12-08";
    const trip = { id: "trip", title: "Trip", category: "", start: "10:00", end: "12:00", date: day };
    let offered = "";
    s.ask = (async (o: { fields: { value: string }[] }) => [(offered = o.fields[0].value)]) as never;
    await makeListDays(s, [day]);
    expect(offered).toBe("6h");
    expect(s.inputs.dayKinds).toEqual([{ id: expect.any(String), from: day, to: day, kind: "list" }]);
    // a trip that comes later takes its time
    s.inputs.events.push(trip);
    expect(compileCapacity(s.inputs, [day])[0].capacity).toBe(4);
    s.ask = async () => ["5h"];
    await makeListDays(s, [day]);
    expect(compileCapacity(s.inputs, [day])[0].capacity).toBe(5);
    expect(hoursByWeek(s.inputs, day)).toBe(4);
    followWeek(s, [day]);
    expect(compileCapacity(s.inputs, [day])[0].capacity).toBe(4);
    expect(hoursByWeek(s.inputs, day)).toBeNull();
    // made a Timeline day and a list again: what the day has is offered, not the old number
    await makeListDays(s, [day]);
    makeTimelineDays(s, [day]);
    expect(hoursToOffer(s, day)).toBe(4);
  });
  it("several days keep their own hours unless one number is typed", async () => {
    const s = await app();
    const days = ["2026-12-08", "2026-12-09"];
    s.ask = async () => [""];
    await makeListDays(s, days);
    expect(s.inputs.dayKinds!.at(-1)).toEqual({ id: expect.any(String), from: days[0], to: days[1], kind: "list" });
    s.ask = async () => ["2h30"];
    await makeListDays(s, days);
    expect(s.inputs.dayKinds!.at(-1)).toMatchObject({ from: days[0], to: days[1], hours: 2.5 });
  });
  it("back to a Timeline day and as usual", async () => {
    const s = await app();
    makeTimelineDays(s, [D]);
    expect(s.inputs.dayKinds).toMatchObject([{ kind: "timeline", hours: 3 }]);
    await s.plan();
    expect(s.sched!.days[0].list).toBeUndefined();
    daysAsUsual(s, [D]);
    expect(s.inputs.dayKinds).toBeUndefined();
  });
  it("the day's hours changed elsewhere are the list's", async () => {
    const s = await app();
    applyEdit(s.inputs, { kind: "hours", from: D, to: D, hours: 1, label: "" }, () => "x");
    expect((await s.plan()).of).toBe(1);
    paintDay(s.inputs, D, 2);
    expect((await s.plan()).of).toBe(2);
    applyEdit(s.inputs, { kind: "normal-hours", date: D }, () => "x");
    expect((await s.plan()).of).toBe(6);
  });
  it("commands are on the Calendar's days, else the day Today shows, else today", () => {
    const p = emptyPlan(D);
    expect(daysOn(p, D)).toEqual([D]);
    setShownDay("2026-12-09");
    expect(daysOn(p, D)).toEqual(["2026-12-09"]);
    setPickedDays(["2026-12-01", "2026-12-10", "2026-12-11"]);
    expect(daysOn(p, D)).toEqual(["2026-12-10", "2026-12-11"]);
    setPickedDays([]);
    setShownDay(null);
  });
  it("reads a length", () => {
    expect(["3", "3h", "2h30", "90m", "x", "25", ""].map(hoursTyped)).toEqual([3, 3, 2.5, 1.5, null, null, null]);
  });
});

describe("the list's buttons", () => {
  it("a tick logs its part; the last part finishes the task; undo takes both back", async () => {
    const s = await app();
    const v = s.view();
    expect(ids(v)).toEqual(["essay", "slides"]);
    tickRow(s, v.rows[0]);
    expect(viewLog(s.log).done.has("essay")).toBe(true);
    const after = await s.plan();
    expect(headText(after)).toBe("2h done · 1h left of about 3h");
    expect(after.did).toMatchObject([{ workId: "essay", hours: 2, finished: true }]);
    undoDid(s, after.did[0]);
    expect(viewLog(s.log).done.size + viewLog(s.log).checkins.size).toBe(0);
    expect(ids(await s.plan())).toEqual(["essay", "slides"]);
  });
  it("a part of a long task doesn't finish it, unless you say so", async () => {
    const s = await app((p) => (p.work = [w("read", 20)]));
    tickRow(s, s.view().rows[0]);
    expect(viewLog(s.log).done.size).toBe(0);
    const v = await s.plan();
    expect(v.allDone).toBe(true);
    // the next is offered, as extra
    expect(v.extra.map((t) => t.workId)).toEqual(["read"]);
    tickRow(s, v.extra[0], true);
    expect(viewLog(s.log).done.has("read")).toBe(true);
  });
  it("logs odd minutes as they are; less than planned leaves the rest", async () => {
    const s = await app();
    didMinutes(s, s.view().rows[0], 7);
    const v = await s.plan();
    expect(v.worked * 60).toBeCloseTo(7);
    expect(v.rows[0].workId).toBe("essay");
    expect(viewLog(s.log).done.size).toBe(0);
  });
  it("puts a row elsewhere for that day, and off to the end", async () => {
    const s = await app();
    expect(putRow(s, s.view().rows, "slides", 0)).toBe(true);
    expect(ids(s.view())).toEqual(["slides", "essay"]);
    expect(s.view().rows[0].why).toBe("you put it on top");
    skipRow(s, "slides");
    expect(ids(s.view())).toEqual(["essay", "slides"]);
    expect(s.inputs.dayOrders).toEqual([{ date: D, first: [], last: ["slides"] }]);
    skipRow(s, "slides");
    expect(s.inputs.dayOrders).toBeUndefined();
  });
  it("never above what it waits for", async () => {
    const s = await app((p) => (p.work = [w("essay", 1), w("slides", 1, { after: ["essay"], priority: 3 })]));
    expect(ids(s.view())).toEqual(["essay", "slides"]);
    expect(putRow(s, s.view().rows, "slides", 0)).toBe(false);
  });
  it("an added task takes the place of what can best wait, says so, and can keep it", async () => {
    const s = await app((p) => (p.work = [w("essay", 2, { deadline: "2026-12-07" }), w("slides", 1), w("extra", 1, { priority: 0.2 })]));
    expect(ids(s.view())).toEqual(["essay", "slides"]);
    const add = toAdd(s.inputs, s.sched, s.log, D, s.now);
    expect(add.map((t) => t.workId)).toEqual(["extra"]);
    const a = addToDay(s, add[0])!;
    expect(movedBy(a, s.inputs, s.sched, s.log)).toEqual([]);
    const v = await s.plan();
    expect(ids(v)).toEqual(["essay", "extra"]);
    const moved = movedBy(a, s.inputs, s.sched, s.log);
    expect(movedText(moved)).toBe("slides 1h to Mon Dec 14");
    keepMoved(s, moved, v);
    const kept = await s.plan();
    expect(ids(kept).sort()).toEqual(["essay", "extra", "slides"]);
    expect(headText(kept)).toBe("3h left of about 3h · 1h over");
  });
  it("what you put on top doesn't make room", async () => {
    const s = await app((p) => (p.work = [w("a", 1, { priority: 0.2 }), w("b", 1), w("c", 1), w("d", 1, { priority: 0.1 })]));
    putRow(s, s.view().rows, "a", 0);
    addToDay(s, toAdd(s.inputs, s.sched, s.log, D, s.now)[0]);
    expect(ids(await s.plan())).toContain("a");
  });
});

it("sorts, kept on the device", async () => {
  const kept = new Map<string, string>();
  setDevice({ get: (k) => kept.get(k) ?? null, set: (k, v) => void kept.set(k, v), remove: (k) => void kept.delete(k), desktop: () => false, narrow: () => false, send: () => {} });
  const s = await app((p) => (p.work = [w("a", 1, { priority: 0.5, deadline: "2026-12-10" }), w("b", 1, { priority: 3 }), w("c", 1, { deadline: "2026-12-09" })]));
  setListSort("priority");
  expect(ids(s.view())).toEqual(["b", "c", "a"]);
  setListSort("deadline");
  expect(ids(s.view())).toEqual(["c", "a", "b"]);
  setListSort("best");
  expect(listSort()).toBe("best");
});

it("offers what you usually log first, and never with less than three times to go by", () => {
  const p = emptyPlan(D);
  p.work = [w("g", 0), w("a", 9, { parent: "g" }), w("b", 9, { parent: "g" }), w("c", 9)];
  const did = (workId: string, m: number, i: number) => entry({ kind: "checkin", workId, date: D, hours: m / 60, block: `s:${workId}${i}`, outcome: "partial" });
  const log = [40, 45, 90].map((m, i) => did("a", m, i));
  expect(usualMinutes(p, log.slice(0, 2), "a")).toBeNull();
  expect(usualMinutes(p, log, "a")).toBe(45);
  // its project's, when it has none
  expect(usualMinutes(p, log, "b")).toBe(45);
  expect(usualMinutes(p, log, "c")).toBeNull();
  expect(didChoices(1, 45)).toEqual([{ minutes: 45, usual: true }, { minutes: 15 }, { minutes: 30 }, { minutes: 60, planned: true }]);
  expect(didChoices(0.5, 30)).toEqual([{ minutes: 30, usual: true, planned: true }, { minutes: 15 }]);
});

describe("how far a task is", () => {
  const of = (s: Awaited<ReturnType<typeof app>>, id: string, percents = true) => rowProgress([...s.view().rows, ...s.view().waiting].find((t) => t.workId === id)!, percents);
  const log = (s: Awaited<ReturnType<typeof app>>, workId: string, minutes: number, date = "2026-12-06") => s.record([entry({ kind: "checkin", workId, date, hours: minutes / 60, block: "10:00", outcome: "partial" })]);

  it("says where it is and where the day's time takes it, the hours on hover", async () => {
    const s = await app((p) => ((p.work = [w("report", 8)]), (p.dayKinds![0].hours = 2)));
    log(s, "report", 240);
    await s.plan();
    expect(of(s, "report")).toEqual({ text: "50% → 75%", title: "4h of 8h done. Its time here, 2h, takes it to 6h (+25%). Counted in hours logged of its length." });
  });
  it("as time with percentages off, and nothing when nothing is done", async () => {
    const s = await app((p) => ((p.work = [w("report", 8), w("other", 8)]), (p.dayKinds![0].hours = 6)));
    log(s, "report", 80);
    await s.plan();
    expect(of(s, "report", false)?.text).toBe("1h20 of 8h done");
    expect(of(s, "other", false)).toBeNull();
    expect(of(s, "other")?.text).toMatch(/^0% → \d+%$/);
  });
  it("its last part ends at 100%, also with odd minutes", async () => {
    const s = await app((p) => (p.work = [w("slides", 1)]));
    log(s, "slides", 7);
    await s.plan();
    expect(of(s, "slides")?.text).toBe("12% → 100%");
  });
  it("without a length, only the time done", async () => {
    const s = await app((p) => (p.work = [w("mess", 1, { noLength: true })]));
    expect(of(s, "mess")).toBeNull();
    log(s, "mess", 30);
    await s.plan();
    expect(of(s, "mess")?.text).toBe("30m done");
  });
  it("past its length it's 100%+, with no number", () => {
    expect(rowProgress({ logged: 3, way: { from: 3, to: 5, of: 4 }, last: true }, true)?.text).toBe("75% → 100%+");
    expect(rowProgress({ logged: 5, way: { from: 5, to: 6, of: 4 }, last: true }, true)?.text).toBe("100%+");
  });
  it("a day ahead starts where the one before it ends", async () => {
    const s = await app((p) => ((p.work = [w("report", 8)]), (p.dayKinds = [{ id: "k", from: D, to: "2026-12-10", kind: "list", hours: 2 }]), (p.horizon.end = "2026-12-10")));
    const texts = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map((d) => rowProgress(listView(s.inputs, s.sched, s.log, d, d === D ? s.now : null, "best")!.rows[0], true)!.text);
    expect(texts).toEqual(["0% → 25%", "25% → 50%", "50% → 75%", "75% → 100%"]);
  });
});
