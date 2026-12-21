import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { eventsToText, parseEventsText } from "./events-text";
import { genToText, keepGenIds, parseGen } from "./gen-text";
import { generatedWork, genTag, withGenIds, type Generator } from "./generate";
import { schedule } from "./schedule";
import type { CalendarEvent, PlanInput } from "./schema";
import { createNodeSolver } from "./solver-node";

const START = "2026-12-07"; // Monday

const trip: CalendarEvent = {
  id: "trip",
  title: "Trip",
  category: "travel",
  start: "14:00",
  end: "16:00",
  date: "2026-12-12",
  generates: [
    { id: "gpack", name: "Pack", hours: 1, from: -1, to: -1, edge: "start" },
    { id: "gnotes", name: "Review notes", hours: 0.5, from: 1, to: 1, edge: "end" },
  ],
};

function plan(patch?: (p: PlanInput) => void): PlanInput {
  const p = emptyPlan(START);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [6, 6, 6, 6, 6, 6, 6];
  p.events = [structuredClone(trip)];
  patch?.(p);
  return p;
}

describe("a single event that generates tasks", () => {
  it("makes a task a day before its start and one a day after its end", () => {
    const w = generatedWork(plan()).filter((x) => x.parent === "gen:trip");
    expect(w.map((x) => [x.id, x.start, x.deadline])).toEqual([
      ["trip@2026-12-12#gpack", "2026-12-11", "2026-12-11"],
      ["trip@2026-12-12#gnotes", "2026-12-13", "2026-12-13"],
    ]);
    expect(w[0].name).toContain("Pack · Trip");
    expect(w[0].name).toContain("↻");
  });

  it("follows the event when it moves, keeping the same ids", () => {
    const moved = generatedWork(plan((p) => (p.eventChanges = [{ id: "c", eventId: "trip", date: "2026-12-12", day: "2026-12-15" }]))).filter((x) => x.parent === "gen:trip");
    expect(moved.map((x) => [x.id, x.start])).toEqual([
      ["trip@2026-12-12#gpack", "2026-12-14"],
      ["trip@2026-12-12#gnotes", "2026-12-16"],
    ]);
  });

  it("is gone with the event: cancelled, deleted", () => {
    expect(generatedWork(plan((p) => (p.eventChanges = [{ id: "c", eventId: "trip", date: "2026-12-12", cancel: true }]))).filter((x) => x.parent)).toEqual([]);
    expect(generatedWork(plan((p) => (p.events = []))).length).toBe(0);
  });

  it("keeps a task's id when another row is removed or the rows are reordered", () => {
    const before = withGenIds<Generator>([{ name: "A", hours: 1, from: -1, to: -1 }, { name: "B", hours: 1, from: -1, to: -1 }]);
    // plans from before ids: a task is called by its position, and that stays its name
    expect(before.map((g) => g.id)).toEqual(["0", "1"]);
    const p = plan((x) => (x.events[0].generates = before.slice(1)));
    expect(generatedWork(p).filter((x) => x.parent === "gen:trip").map((x) => x.id)).toEqual(["trip@2026-12-12#1"]);
    expect(genTag({}, 3)).toBe("3");
  });

  it("before start, the same day, asks for the time ahead of the event; after end waits for it", () => {
    const p = plan((x) => {
      x.events[0].generates = [
        { name: "Get ready", hours: 0.5, from: 0, to: 0, edge: "start" },
        { name: "Unpack", hours: 0.5, from: 0, to: 0, edge: "end" },
      ];
    });
    const [ready, unpack] = generatedWork(p).filter((x) => x.parent === "gen:trip");
    expect(ready).toMatchObject({ when: "00:00-14:00" });
    expect(ready.notBefore).toBeUndefined();
    expect(unpack.notBefore).toMatchObject({ date: "2026-12-12", minute: 16 * 60 });
    expect(unpack.when).toBeUndefined();
  });

  it("is a normal scheduled task inside its window", async () => {
    const s = await schedule(plan(), createNodeSolver());
    const pack = s.buckets.find((b) => b.id === "trip@2026-12-12#gpack")!;
    expect(pack.allocated).toBe(1);
    const day = s.days.find((d) => d.date === "2026-12-11")!;
    expect(day.sessions.some((x) => s.buckets[x.bucketIndex].id === pack.id)).toBe(true);
  });
});

describe("event generators as text", () => {
  const t = "2026-12-12 14:00-16:00 travel: Trip, makes Pack 1h day before start, makes Review notes 30m day after end, makes Get ready 15m before start";

  it("reads and prints the edge", () => {
    const r = parseEventsText(t, [], () => "x");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0].generates).toEqual([
      { name: "Pack", hours: 1, from: -1, to: -1, edge: "start" },
      { name: "Review notes", hours: 0.5, from: 1, to: 1, edge: "end" },
      { name: "Get ready", hours: 0.25, from: 0, to: 0, edge: "start" },
    ]);
    expect(eventsToText(r.value, { start: START, end: "2026-12-20" })).toBe(t);
  });

  it("round-trips every window and edge", () => {
    for (const w of ["day before start", "within 2 days after end", "before start", "after end", "2 days before start", "within 3 days before end", "same day", "until next theory", "after, due next lab"]) {
      const g = parseGen(`Pack 1h ${w}`);
      expect(typeof g).not.toBe("string");
      if (typeof g !== "string") expect(genToText(g)).toBe(`Pack 1h ${w}`);
    }
    expect(parseGen("Pack 1h sometime")).toEqual(expect.stringContaining("should be like"));
  });

  it("an event's until works in its text too", () => {
    const r = parseEventsText("Mon 09:00-10:00 Class, makes review 1h until next", [], () => "x");
    expect(r.ok && r.value[0].generates?.[0].until).toEqual({});
    const back = eventsToText(r.ok ? r.value : [], { start: START, end: "2026-12-20" });
    expect(back).toBe("Mon 09:00-10:00 Class, makes review 1h until next");
  });

  it("an edited or reordered line keeps its id, so logged time stays on it", () => {
    const old = withGenIds<Generator>([
      { id: "ga", name: "Pack", hours: 1, from: -1, to: -1 },
      { id: "gb", name: "Review notes", hours: 0.5, from: 1, to: 1 },
    ]);
    const parsed = (names: string[]) => names.map((n) => parseGen(n) as ReturnType<typeof parseGen> & object) as never[];
    // swapped
    expect(keepGenIds(parsed(["Review notes 30m day after", "Pack 1h day before"]), old, () => "n").map((g) => g.id)).toEqual(["gb", "ga"]);
    // one removed, one longer, one new on top
    expect(keepGenIds(parsed(["Call 10m same day", "Pack 2h day before"]), old, () => "n").map((g) => g.id)).toEqual(["gn", "ga"]);
    // a rename
    expect(keepGenIds(parsed(["Pack bags 1h day before", "Review notes 30m day after"]), old, () => "n").map((g) => g.id)).toEqual(["ga", "gb"]);
  });

  it("text edits keep the event's task ids through the whole text path", () => {
    const first = parseEventsText(t, [{ ...trip }], () => "x");
    expect(first.ok && first.value[0].generates?.map((g) => g.id)).toEqual(["gpack", "gnotes", "gx"]);
    // the Review line moves up, Pack is removed
    const second = parseEventsText("2026-12-12 14:00-16:00 travel: Trip, makes Review notes 30m day after end", [{ ...trip }], () => "x");
    expect(second.ok && second.value[0].generates?.map((g) => g.id)).toEqual(["gnotes"]);
  });
});
