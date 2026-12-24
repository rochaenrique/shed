import { describe, expect, it } from "vitest";
import { dayPlan } from "@/test/day-plan";
import { changeApplies, changeKind, editEvent, eventsText, readEvents, removeEvent, replaceEvents, setChangeKind, setChangeTime, setEventEndDate, setEventFollows, setEventOnce, setHolidayCategory, setHolidayFrom } from "./setup-events";
import type { CalendarEvent, EventChange, Holiday } from "@/core/schema";

const lab = (): CalendarEvent => ({ id: "lab", title: "Lab", category: "class", weekdays: [1], start: "09:00", end: "11:00" });
const withLab = () => {
  const d = dayPlan();
  d.events = [lab(), { id: "gym", title: "Gym", category: "sport", weekdays: [2], start: "18:00", end: "19:00" }];
  d.eventChanges = [{ id: "c", eventId: "lab", date: "2026-12-08", cancel: true }];
  return d;
};

describe("events, as text and as fields", () => {
  it("the text reads back as the same events, ids kept", () => {
    const d = withLab();
    const r = readEvents(eventsText(d.events, d.horizon, d.work), d.events, d.work);
    expect(r.ok && r.value.map((e) => e.id)).toEqual(["lab", "gym"]);
  });

  it("an event that goes, from the text or by hand, takes its one-off changes", () => {
    const d = withLab();
    replaceEvents(d, [d.events[1]]);
    expect(d.eventChanges).toEqual([]);
    const e = withLab();
    removeEvent(e, "lab");
    expect([e.events.map((x) => x.id), e.eventChanges]).toEqual([["gym"], []]);
    editEvent(e, "lab", () => expect.unreachable());
  });

  it("once: on the plan's first day; weekly again: on Mondays, and it ends the same day", () => {
    const x = lab();
    setEventOnce(x, true, "2026-12-07");
    expect(x).toMatchObject({ date: "2026-12-07" });
    expect(x.weekdays).toBeUndefined();
    setEventEndDate(x, "2026-12-08");
    expect(x.endDay).toBe(1);
    setEventOnce(x, false, "2026-12-07");
    expect(x).toMatchObject({ weekdays: [0] });
    expect([x.date, x.endDay]).toEqual([undefined, undefined]);
  });

  it("following keeps its other settings, and blank text ends it", () => {
    const x: CalendarEvent = { ...lab(), follows: { match: "bike", only: true } };
    setEventFollows(x, "ride");
    expect(x.follows).toEqual({ match: "ride", only: true });
    setEventFollows(x, " ");
    expect(x).not.toHaveProperty("follows");
  });
});

describe("one-off changes and holidays", () => {
  it("a change of another kind starts clean; the usual hour isn't written down", () => {
    const c: EventChange = { id: "c", eventId: "lab", date: "2026-12-08", cancel: true };
    setChangeKind(c, "replace", lab());
    expect(c).toEqual({ id: "c", eventId: "lab", date: "2026-12-08", title: "Lab test", category: "exam" });
    expect(changeKind(c)).toBe("replace");
    setChangeKind(c, "time", lab());
    expect(c).toEqual({ id: "c", eventId: "lab", date: "2026-12-08", start: "09:00" });
    setChangeTime(c, "end", "12:00", lab());
    setChangeTime(c, "start", "09:00", lab());
    expect(c).toEqual({ id: "c", eventId: "lab", date: "2026-12-08", end: "12:00" });
    expect(changeKind(c)).toBe("time");
    // a Tuesday class: not on a Wednesday
    expect([changeApplies(lab(), "2026-12-08"), changeApplies(lab(), "2026-12-09"), changeApplies(undefined, "2026-12-08")]).toEqual([true, false, false]);
  });

  it("a holiday's dates stay in order, and it always cancels something", () => {
    const h: Holiday = { id: "h", from: "2026-12-08", to: "2026-12-09", categories: ["class"], label: "" };
    setHolidayFrom(h, "2026-12-20");
    expect(h.to).toBe("2026-12-20");
    setHolidayCategory(h, "class", false);
    expect(h.categories).toEqual(["class"]);
    setHolidayCategory(h, "sport", true);
    setHolidayCategory(h, "class", false);
    expect(h.categories).toEqual(["sport"]);
  });
});
