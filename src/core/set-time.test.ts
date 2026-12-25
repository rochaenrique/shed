import { describe, expect, it } from "vitest";
import { compile } from "./compile";
import { withCommutes } from "./events";
import { emptyPlan } from "./examples";
import { schedule } from "./schedule";
import type { PlanInput } from "./schema";
import { parseSetTime, pickTime, placedTasksOn, setTimeText, timePrompts, travelReserve, withSetTimes } from "./set-time";
import { createNodeSolver } from "./solver-node";
import { dayOverview } from "./today";
import { gridFromWeekday } from "./week-grid";

const solver = createNodeSolver();
const MON = "2026-12-07";
const WED = "2026-12-09";

function plan(patch: (p: PlanInput) => void = () => {}): PlanInput {
  const p = emptyPlan(MON);
  p.horizon.end = "2026-12-13";
  p.capacity.weekGrid = gridFromWeekday([4, 4, 4, 4, 4, 4, 4], 9); // 09:00-13:00
  p.capacity.weekday = [4, 4, 4, 4, 4, 4, 4];
  p.modifiers.buffer = 0;
  p.work = [{ id: "essay", name: "Essay", color: "#111111", demand: { kind: "fixed", hours: 100 } }];
  patch(p);
  return p;
}

const sessionsOn = async (p: PlanInput, date: string, now?: { date: string; minute: number }) => {
  const s = await schedule(p, solver, [], now ? { now } : {});
  const d = s.days.find((x) => x.date === date)!;
  return { s, d, rows: d.sessions.map((x) => ({ id: s.buckets[x.bucketIndex].id, start: x.start, duration: x.duration, pinned: !!x.pinned, outside: !!x.outside })) };
};

describe("a time you set", () => {
  it("outside the day's free time adds to the day instead of taking work time, and isn't 'outside'", async () => {
    const p = plan((x) => {
      x.work.push({ id: "pkg", name: "Get the package", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "15:00" } });
    });
    const { rows, d } = await sessionsOn(p, WED);
    expect(d.capacity).toBe(5);
    const pkg = rows.find((r) => r.id === "pkg")!;
    expect(pkg).toMatchObject({ start: 15, duration: 1, pinned: true, outside: false });
    // the essay still gets the whole morning
    expect(rows.filter((r) => r.id === "essay").reduce((a, r) => a + r.duration, 0)).toBe(4);
    expect(rows.some((r) => r.outside)).toBe(false);
  });

  it("an old-style timed pin outside the free time works the same", async () => {
    const p = plan((x) => {
      x.work.push({ id: "call", name: "Call", color: "#222222", demand: { kind: "fixed", hours: 1 } });
      x.locks.push({ workId: "call", date: WED, hours: 1, start: "19:00" });
    });
    const { rows } = await sessionsOn(p, WED);
    expect(rows.find((r) => r.id === "call")).toMatchObject({ start: 19, outside: false });
    expect(rows.filter((r) => r.id === "essay").reduce((a, r) => a + r.duration, 0)).toBe(4);
  });

  it("inside the free time it takes that time, and the rest of the day's work moves around it", async () => {
    const p = plan((x) => {
      x.work.push({ id: "pkg", name: "Get the package", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "10:00" } });
    });
    const { rows } = await sessionsOn(p, WED);
    expect(rows.find((r) => r.id === "pkg")).toMatchObject({ start: 10, duration: 1 });
    const essay = rows.filter((r) => r.id === "essay");
    expect(essay.reduce((a, r) => a + r.duration, 0)).toBe(3);
    expect(essay.every((r) => r.start + r.duration <= 10 || r.start >= 11)).toBe(true);
  });

  it("re-planning from now: 'a package at 15:00, 1h' added at noon leaves the rest of today planned around it", async () => {
    const p = plan((x) => {
      x.capacity.weekGrid = gridFromWeekday([8, 8, 8, 8, 8, 8, 8], 9); // 09:00-17:00
      x.capacity.weekday = [8, 8, 8, 8, 8, 8, 8];
      x.work.push({ id: "pkg", name: "Get the package", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "15:00" } });
      x.replanFrom = WED;
    });
    const { rows } = await sessionsOn(p, WED, { date: WED, minute: 12 * 60 });
    expect(rows.find((r) => r.id === "pkg")).toMatchObject({ start: 15, duration: 1 });
    const essay = rows.filter((r) => r.id === "essay");
    // 12:00-17:00 is 5h, the package takes 1h of it
    expect(essay.reduce((a, r) => a + r.duration, 0)).toBe(4);
    expect(essay.every((r) => r.start >= 12 && (r.start + r.duration <= 15 || r.start >= 16))).toBe(true);
  });

  it("on an event is marked as overlapping it", async () => {
    const p = plan((x) => {
      x.events = [{ id: "c", title: "Class", category: "class", weekdays: [2], start: "10:00", end: "11:00" }];
      x.work.push({ id: "m", name: "Meeting", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "10:30" } });
    });
    const s = await schedule(p, solver);
    const o = dayOverview(p, s, [], WED, null, MON);
    const row = o.rows.find((r) => r.kind === "session" && r.workId === "m");
    expect(row).toMatchObject({ pinned: true, outside: false, overlaps: "Class" });
  });

  it("work that doesn't fit the day is still marked as having no room", async () => {
    const p = plan((x) => {
      x.work = [{ id: "a", name: "A", color: "#111111", demand: { kind: "fixed", hours: 6 } }];
      x.locks.push({ workId: "a", date: WED, hours: 6 });
    });
    const { rows } = await sessionsOn(p, WED);
    expect(rows.some((r) => r.outside)).toBe(true);
  });
});

describe("tasks you pick the time of later", () => {
  it("with a day only, it is planned that day and asks for the time", async () => {
    const p = plan((x) => x.work.push({ id: "t", name: "Tutoring", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED } }));
    const { s } = await sessionsOn(p, WED);
    const bi = s.buckets.findIndex((b) => b.id === "t");
    expect(s.days.filter((d) => s.alloc[bi][s.days.indexOf(d)] > 0).map((d) => d.date)).toEqual([WED]);
    expect(timePrompts(p, MON)).toEqual([{ workId: "t", name: "Tutoring", date: WED, from: WED, to: WED, hours: 1, places: [] }]);
    // two days ahead by default
    expect(timePrompts(p, "2026-12-06")).toEqual([]);
  });

  it("with no day, it waits at the end of its window until picked, and is asked from `remind` days before", () => {
    const p = plan((x) => x.work.push({ id: "t", name: "Meeting", color: "#222222", demand: { kind: "fixed", hours: 1 }, start: "2026-12-10", deadline: "2026-12-12", setTime: { remind: 1 } }));
    const c = compile({ ...p, actuals: [] });
    const t = c.buckets.find((b) => b.bucket.id === "t")!;
    expect(c.days[t.days[0]].date).toBe("2026-12-11");
    expect(timePrompts(p, MON)).toEqual([]);
    expect(timePrompts(p, WED).map((x) => [x.workId, x.from, x.to])).toEqual([["t", "2026-12-10", "2026-12-12"]]);
  });

  it("picking sets the day, time and place, and drops older pins", () => {
    const p = plan((x) => {
      x.places = [{ name: "home", home: true }, { name: "office" }];
      x.work.push({ id: "t", name: "Tutoring", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: {}, places: ["home", "office"] });
      x.locks.push({ workId: "t", date: WED, hours: 1 });
    });
    pickTime(p, "t", WED, "17:00", "office");
    expect(p.work.find((w) => w.id === "t")).toMatchObject({ setTime: { date: WED, start: "17:00" }, places: ["office"] });
    expect(p.locks).toEqual([]);
    expect(timePrompts(p, WED)).toEqual([]);
  });
});

describe("places of tasks", () => {
  const where = (x: PlanInput) => {
    x.places = [{ name: "home", home: true }, { name: "office" }, { name: "uni" }];
    x.travel = [
      { a: "home", b: "office", minutes: 30 },
      { a: "home", b: "uni", minutes: 45 },
    ];
  };

  it("until the time is picked, the longest round trip is reserved (none for home only)", () => {
    const p = plan(where);
    expect(travelReserve(p, { setTime: {}, places: ["home", "office", "uni"] })).toBe(1.5);
    expect(travelReserve(p, { setTime: {}, places: ["home"] })).toBe(0);
    expect(travelReserve(p, { setTime: { date: WED, start: "10:00" }, places: ["office"] })).toBe(0);
    const w = withSetTimes({ ...p, work: [{ id: "t", name: "T", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: {}, places: ["home", "office"] }] });
    expect(w.work[0].demand).toEqual({ kind: "fixed", hours: 2 });
  });

  it("at a set time and place, the day gets the commutes there and back", () => {
    const p = plan((x) => {
      where(x);
      x.work.push({ id: "m", name: "Meeting", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "15:00" }, places: ["office"] });
    });
    expect(placedTasksOn(p, WED)).toEqual([{ start: 900, end: 960, place: "office", title: "Meeting" }]);
    const c = withCommutes(p, WED).filter((o) => o.commute);
    expect(c.map((o) => [o.start, o.end, o.commute!.to])).toEqual([
      [870, 900, "office"],
      [960, 990, "home"],
    ]);
  });

  it("a meeting with no place of its own is where its project's events are; other tasks of the project aren't", () => {
    const p = plan((x) => {
      where(x);
      x.series = [{ project: "Uni", place: "uni" } as NonNullable<PlanInput["series"]>[number]];
      x.work.push(
        { id: "u", name: "Uni", color: "#333333", demand: { kind: "fixed", hours: 0 } },
        { id: "m", name: "Office hours", color: "#222222", parent: "u", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "15:00" } },
        { id: "h", name: "Homework", color: "#222222", parent: "u", demand: { kind: "fixed", hours: 2 } },
      );
      x.locks.push({ workId: "h", date: WED, hours: 1, start: "18:00" });
    });
    expect(placedTasksOn(p, WED)).toEqual([{ start: 900, end: 960, place: "uni", title: "Office hours" }]);
  });
});

describe("text", () => {
  it("reads and writes set times", () => {
    expect(parseSetTime("2026-12-09 14:00")).toEqual({ date: WED, start: "14:00" });
    expect(parseSetTime("2026-12-09, remind 1d")).toEqual({ date: WED, remind: 1 });
    expect(parseSetTime("later, remind 3d")).toEqual({ remind: 3 });
    expect(parseSetTime("9:30")).toEqual({ start: "09:30" });
    expect(typeof parseSetTime("soon")).toBe("string");
    expect(setTimeText({ date: WED, start: "14:00" })).toBe("2026-12-09 14:00");
    expect(setTimeText({ remind: 3 })).toBe("later, remind 3d");
    expect(setTimeText({})).toBe("later");
  });
});

describe("work text", () => {
  it("round-trips set time and places", async () => {
    const { parseWorkText, workToText } = await import("./text-format");
    const work = [
      { id: "m", name: "Meeting", color: "#222222", demand: { kind: "fixed" as const, hours: 1 }, setTime: { date: WED, start: "14:00" }, places: ["office"] },
      { id: "t", name: "Tutoring", color: "#333333", demand: { kind: "fixed" as const, hours: 1 }, setTime: { remind: 3 }, places: ["home", "office"] },
    ];
    const text = workToText(work);
    expect(text).toContain("set time: 2026-12-09 14:00");
    expect(text).toContain("at: home or office");
    const r = parseWorkText(text, work, ["#222222"], () => "x");
    expect(r.ok && r.value.map((w) => [w.setTime, w.places])).toEqual([
      [{ date: WED, start: "14:00" }, ["office"]],
      [{ remind: 3 }, ["home", "office"]],
    ]);
  });
});

describe("where a task ended up", () => {
  it("lists its blocks from today, and the task list says when it's next", async () => {
    const { plannedBlocks, taskRows } = await import("./task-rows");
    const p = plan((x) => {
      x.work = [
        { id: "essay", name: "Essay", color: "#111111", demand: { kind: "fixed", hours: 3 }, deadline: "2026-12-13" },
        { id: "m", name: "Meeting", color: "#222222", demand: { kind: "fixed", hours: 1 }, setTime: { date: WED, start: "15:00" } },
        { id: "t", name: "Tutoring", color: "#333333", demand: { kind: "fixed", hours: 1 }, setTime: {} },
      ];
    });
    const s = await schedule(p, solver);
    const m = plannedBlocks(s, p.work, "m", MON);
    expect(m).toEqual([{ workId: "m", date: WED, start: 900, end: 960, pinned: true, outside: false }]);
    // nothing before `from`
    expect(plannedBlocks(s, p.work, "m", "2026-12-10")).toEqual([]);
    const essay = plannedBlocks(s, p.work, "essay", MON);
    expect(essay.reduce((a, b) => a + b.end! - b.start!, 0)).toBe(180);
    const rows = taskRows(p, s, [], MON);
    expect(rows.find((r) => r.w.id === "m")).toMatchObject({ next: { date: WED, start: 900 }, toPick: false });
    expect(rows.find((r) => r.w.id === "t")!.toPick).toBe(true);
  });
});
