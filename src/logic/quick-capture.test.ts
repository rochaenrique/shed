import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { dayPlan } from "@/test/day-plan";
import { addCapture, addForDay, applyDuring, capturePlaceText, completions, clearSaid, linkable, readDuring, readForDay, readTaskLine, recentTasks, takeOut, withClicked, type Said } from "./quick-capture";
import type { LogEntry } from "@/core/log";

const today = "2026-12-08";
const now = 9 * 60;
const read = (text: string) => readTaskLine(text, dayPlan(), today, now)!;

describe("Add a task", () => {
  it("a click wins over the line; what was pre-filled doesn't", () => {
    const line = read("Call the bank 30m");
    expect(withClicked(line, { hours: 2 }, {}, today).c?.hours).toBe(2);
    expect(withClicked(line, { hours: 2 }, { hours: 2 }, today)).toMatchObject({ clicked: {}, c: { hours: 0.5 } });
    expect(withClicked(read("Call the bank"), { hours: 2 }, { hours: 2 }, today).c?.hours).toBe(2);
    // a time it's due by, with no day, is today's
    expect(withClicked(line, { by: "18:00" }, {}, today).c?.date).toBe(today);
    expect(withClicked(null, { hours: 2 }, {}, today).c).toBeNull();
  });

  it("adds it at an exact place, in its parent's colour", () => {
    const d = dayPlan();
    const place = { parent: "admin", before: "letters" };
    expect(capturePlaceText(d.work, place)).toMatch(/, before Send the letters$/);
    addCapture(d, read("Buy stamps 15m"), today, now, place);
    const i = d.work.findIndex((w) => w.name === "Buy stamps");
    expect(d.work[i]).toMatchObject({ parent: "admin", color: d.work.find((w) => w.id === "admin")!.color });
    expect(i).toBeLessThan(d.work.findIndex((w) => w.id === "letters"));
  });

  it("completes a task after “before” and a project after #, until closed", () => {
    const inputs = dayPlan();
    const all = linkable(inputs, null, [], today, now);
    const at = (text: string, closed: string[] = []) => completions(text, read(text), all, closed, inputs, "words", today);
    const tasks = at("Buy stamps before lett");
    expect(tasks.list).toMatchObject([{ key: "letters", set: { before: { id: "letters" }, after: undefined }, text: "Buy stamps " }]);
    expect(at("Buy stamps before lett", tasks.keys).list).toEqual([]);
    // the whole name typed needs no list
    expect(at("Buy stamps before Send the letters").list).toEqual([]);
    const name = inputs.work.find((w) => w.id === "admin")!.name;
    expect(at(`Buy stamps #${name.slice(0, 2)}`).list).toContainEqual(expect.objectContaining({ label: `#${name}`, set: { parentRef: name, projects: undefined }, text: "Buy stamps " }));
  });

  it("“work during” is a change to today, not a task", () => {
    const d = dayPlan();
    d.events = [{ id: "talk", title: "Talk", category: "class", start: "10:00", end: "12:00", date: today }];
    const r = readDuring("work during Talk at 50%", d, today);
    if (!r?.ok) throw new Error("not read");
    expect(r.says).toMatch(/^Work during Talk on .*50% of it$/);
    applyDuring(d, r.edits, today);
    expect(d.eventChanges).toHaveLength(1);
    expect(d.replanFrom).toBe(today);
    expect(readDuring("Buy stamps", d, today)).toBeNull();
  });
});

describe("a new task typed over a List day's list", () => {
  it("is on that day: all of it when short, an hour of a longer one, an hour when nobody knows", () => {
    const d = emptyPlan("2026-12-07");
    const c = { update: (m: (x: typeof d) => typeof d | void) => void m(d), resolve: () => {}, date: "2026-12-09", today: "2026-12-09", now: 600 };
    for (const line of ["Write the letter 30m", "Fix the bike 3h", "Call the bank", "Water the plants every 2 days 15m"]) addForDay(c, readForDay(line, d, "2026-12-09", 600)!);
    expect(d.work.map((w) => [w.name, !!w.noLength, w.status])).toEqual([["Write the letter", false, undefined], ["Fix the bike", false, undefined], ["Call the bank", true, undefined], ["Water the plants", false, undefined]]);
    expect(d.locks.map((l) => [d.work.find((w) => w.id === l.workId)!.name, l.date, l.hours])).toEqual([["Write the letter", "2026-12-09", 0.5], ["Fix the bike", "2026-12-09", 1], ["Call the bank", "2026-12-09", 1]]);
    expect(readForDay("  ", d, "2026-12-09", 600)).toBeNull();
  });
});

describe("× on what a line says", () => {
  const out = (text: string, key: Said) => takeOut(text, key, read);
  it("takes the words of that value and no other", () => {
    expect(out("Call the bank 30m due fri", "hours")).toBe("Call the bank due fri");
    expect(out("Call the bank 30m due fri", "date")).toBe("Call the bank 30m");
    expect(out("Essay 3h due next friday !", "date")).toBe("Essay 3h !");
    expect(out("Essay 3h due next friday !", "essential")).toBe("Essay 3h due next friday");
    expect(out("Clean about 1h-2h", "hours")).toBe("Clean");
    expect(out("Drops 5m for 3 days", "until")).toBe("Drops 5m");
    expect(out("Water them every 2 days", "repeat")).toBe("Water them");
    expect(out("Call mum 10m this evening", "when")).toBe("Call mum 10m");
    expect(out("Remind me to call mum", "reminder")).toBe("call mum");
    expect(out("Post it #Admin #Home", "project")).toBe("Post it");
    expect(out("Post it before Send the letters", "before")).toBe("Post it");
  });
  it("a day with a time falls back to today; a time goes with the day it brought", () => {
    expect(out("Dentist fri 15:00", "date")).toBe("Dentist 15:00");
    expect(out("Dentist next friday 15:00", "date")).toBe("Dentist 15:00");
    expect(out("Dentist 15:00", "time")).toBe("Dentist");
    expect(out("Dentist by 18:00", "by")).toBe("Dentist");
  });
  it("words that can't go alone stay, and only the value goes", () => {
    expect(out("Dentist 15:00", "date")).toBeNull();
    expect(clearSaid("Dentist 15:00", { hours: 1 }, "date", read)).toEqual({ text: "Dentist 15:00", extra: { hours: 1, date: undefined } });
    // clicked only: the line isn't touched
    expect(clearSaid("Dentist", { hours: 1 }, "hours", read)).toEqual({ text: "Dentist", extra: {} });
  });
});

describe("tasks to add again", () => {
  it("are those lately done or worked on, one of each name", () => {
    const p = dayPlan();
    const log = [
      { id: "1", at: 1, kind: "done", workId: "letters", date: today },
      { id: "2", at: 2, kind: "checkin", workId: "gone", date: today, hours: 1, block: "day" },
      { id: "3", at: 3, kind: "checkin", workId: "letters", date: today, hours: 1, block: "day" },
    ] as LogEntry[];
    expect(recentTasks(p, log).map((w) => w.id)).toEqual(["letters"]);
  });
});
