import { describe, expect, it } from "vitest";
import type { PlanInput } from "@/core/schema";
import { dayPlan } from "@/test/day-plan";
import { busyDuringEvent, changeEventOn, workDuringEvent, type EventAction } from "./event-day";

const MON = "2026-12-07";
const TUE = "2026-12-08";
const sync = { eventId: "standup", title: "Team sync", start: 600, end: 630 };

/** The change made to the team sync, with these answers; `today`: the day it is. */
async function change(action: EventAction, answers: string[] | null = null, { today = MON, date = MON, d = dayPlan(), now = 612 }: { today?: string; date?: string; d?: PlanInput; now?: number } = {}) {
  let resolved = 0;
  await changeEventOn({ inputs: structuredClone(d), update: (m) => void m(d), resolve: () => void resolved++, ask: async () => answers, date, today, now }, sync, action);
  return { changes: d.eventChanges.map(({ id, ...c }) => (expect(id).toBeTruthy(), c)), replanFrom: d.replanFrom, resolved, d };
}

describe("an event changed on one day", () => {
  it("cancelled: that day only, and today re-plans", async () => {
    expect(await change("cancel")).toMatchObject({ changes: [{ eventId: "standup", date: MON, cancel: true }], replanFrom: MON, resolved: 1 });
    expect(await change("cancel", null, { date: TUE })).toMatchObject({ changes: [{ date: TUE, cancel: true }], replanFrom: undefined, resolved: 0 });
  });

  it("moved and replaced say what was answered, in place of the change it had", async () => {
    const { d } = await change("cancel");
    expect((await change("move", ["11:00-11:45"], { d })).changes).toEqual([{ eventId: "standup", date: MON, start: "11:00", end: "11:45" }]);
    expect((await change("replace", ["exam: Midterm"], { d })).changes).toEqual([{ eventId: "standup", date: MON, category: "exam", title: "Midterm" }]);
    expect((await change("replace", [" Lunch "])).changes).toEqual([{ eventId: "standup", date: MON, title: "Lunch" }]);
    expect(await change("move", null)).toMatchObject({ changes: [], resolved: 0 });
  });

  it("put on another day: both days count for re-planning today", async () => {
    const to = await change("day", ["2026-12-12"], { date: TUE, today: "2026-12-12" });
    expect(to.changes).toMatchObject([{ eventId: "standup", date: TUE, day: "2026-12-12" }]);
    expect([to.replanFrom, to.resolved]).toEqual(["2026-12-12", 1]);
  });

  it("worked during: from now on when it's on, else from its start; busy again takes that back", async () => {
    const { changes, d } = await change("free");
    expect(changes).toEqual([{ eventId: "standup", date: MON, free: "10:10" }]);
    // only the amount changes: it keeps since when
    expect((await change("free", null, { d, now: 625 })).changes).toMatchObject([{ free: "10:10" }]);
    expect((await change("free", null, { today: TUE })).changes).toMatchObject([{ free: "10:00" }]);
    expect((await change("busy", null, { d })).changes).toEqual([]);
  });

  it("the amount worked: a share or minutes, all of it when neither; another change of that day stays", () => {
    const d = dayPlan();
    d.eventChanges = [{ id: "c", eventId: "standup", date: MON, title: "Call" }];
    workDuringEvent(d, "standup", MON, "10:00", { share: 0.5 });
    expect(d.eventChanges).toEqual([{ id: "c", eventId: "standup", date: MON, title: "Call", free: "10:00", freeShare: 0.5 }]);
    workDuringEvent(d, "standup", MON, "10:00", {});
    expect(Object.keys(d.eventChanges[0])).not.toContain("freeShare");
    busyDuringEvent(d, "standup", MON);
    expect(d.eventChanges).toEqual([{ id: "c", eventId: "standup", date: MON, title: "Call" }]);
  });
});
