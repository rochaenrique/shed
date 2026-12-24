import { describe, expect, it } from "vitest";
import { commit, createTree } from "@/core/history";
import { toPieces } from "@/core/sync";
import { dayFile, dayPlan } from "@/test/day-plan";
import { CALENDAR_DEFAULTS, calendarFile, calendarFrom, calendarUntil } from "./calendar-file";
import { cantFollow, projectsIn, searchEvents } from "./event-search";
import { addNotionRows, guessColumns, previewRows, readNotionFile } from "./notion";
import { isOtherPlan, planText, readPlan, textSections } from "./plan-as-text";
import { withCame } from "./synced";

/** What goes in and out of the plan as something else: text, other calendars, Notion, another device, and the search of its dates. */

describe("the plan as text", () => {
  it("reads back as the same plan, and an edit as another one", () => {
    const p = dayPlan();
    const source = planText(p);
    expect(isOtherPlan(readPlan(source, p), source)).toBe(false);
    expect(isOtherPlan(readPlan(source.replace("Send the letters", "Send the cards"), p), source)).toBe(true);
    expect(isOtherPlan(readPlan(source + "\n# events\nnonsense", p), source)).toBe(false);
  });
  it("its sections: where each starts and how many lines it has", () => {
    expect(textSections("# a\none\n\ntwo\n# b\n")).toEqual([{ name: "a", at: 0, lines: 2 }, { name: "b", at: 13, lines: 0 }]);
  });
});

describe("another calendar", () => {
  it("from today only while the plan is under way", () => {
    const h = dayPlan().horizon;
    expect([calendarFrom(h, true, "2026-12-09"), calendarFrom(h, false, "2026-12-09"), calendarFrom(h, true, "2026-12-01"), calendarFrom(h, true, "2027-01-01")]).toEqual(["2026-12-09", "2026-12-07", "2026-12-07", "2026-12-07"]);
    expect(calendarUntil(dayPlan(), "2026-12-09")).toBe("2026-12-20");
    const file = calendarFile(dayPlan(), null, [], CALENDAR_DEFAULTS, "2026-12-09");
    expect(file.name).toBe("Test days.ics");
    expect(file.text).toContain("BEGIN:VCALENDAR");
    expect(file.text).not.toContain("DTSTART:20261208");
  });
});

describe("Notion", () => {
  it("columns by their headers, rows as tasks, and only the included ones added", () => {
    const rows = readNotionFile("Name,Estimate\nWrite,2h\nRead,1h\n");
    const preview = previewRows(rows, guessColumns(rows));
    expect(preview.map((r) => r.name)).toEqual(["Write", "Read"]);
    const d = dayPlan();
    addNotionRows(d, [preview[0], { ...preview[1], include: false }]);
    expect(d.work.filter((w) => w.name === "Write" || w.name === "Read").map((w) => w.name)).toEqual(["Write"]);
    expect(() => readNotionFile("Name\n")).toThrow("The file has no rows.");
  });
});

describe("the search of events and markers", () => {
  const p = dayPlan();
  p.events = [{ id: "a", title: "Algebra", category: "exam", date: "2026-12-10", start: "09:00", end: "11:00" }];
  p.eventChanges = [{ id: "c", eventId: "a", date: "2026-12-10", cancel: true }];
  p.markers = [{ id: "m", date: "2026-12-01", title: "Grades", kind: "other" }];
  const found = (q: string, category: string, when: string) => searchEvents(q, category, "", when, p, "2026-12-08").hits;
  it("from today unless asked, with the filters beside the words", () => {
    expect(found("", "", "").map((h) => h.title)).toEqual(["Algebra"]);
    expect(found("", "", "past").map((h) => h.title)).toEqual(["Grades"]);
    expect(found("", "exam", "all").map((h) => h.title)).toEqual(["Algebra"]);
    expect(projectsIn(p.work).every((w) => !w.parent)).toBe(true);
  });
  it("what doesn't happen can't be followed", () => {
    expect(cantFollow(found("algebra", "", "")[0])).toMatch(/^Algebra doesn't happen on Dec 10 \(/);
    expect(cantFollow(found("grades", "", "past")[0])).toBeNull();
  });
});

describe("what sync brought", () => {
  it("goes into the plan as it is by now; nothing new, or another plan, changes nothing", () => {
    const mine = dayFile();
    const theirs = { ...mine, tree: commit(mine.tree, { ...dayPlan(), name: "Theirs" }) };
    const came = toPieces(theirs, "phone", "Phone");
    const none = { nodes: 0, entries: 0, changes: [], review: [] };
    const id = mine.tree.planId;
    expect(withCame(mine, id, came, { ...none, nodes: 1 }, "laptop", "apply")?.tree.nodes).toHaveProperty(theirs.tree.head);
    expect(withCame(mine, id, [], none, "laptop", "apply")).toBeNull();
    expect(withCame({ tree: createTree(dayPlan()), log: [] }, id, came, none, "laptop", "apply")).toBeNull();
  });
});
