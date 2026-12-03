import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { matches, projectRows, similarTask, taskRows } from "./task-rows";

const D = "2026-12-01";

function plan() {
  const p = emptyPlan(D);
  p.work = [
    { id: "so", name: "SO", color: "#111111", demand: { kind: "fixed", hours: 0 } },
    { id: "irm", name: "IRM", color: "#222222", demand: { kind: "fixed", hours: 0 } },
    { id: "a", parent: "so", name: "Write flashcards Tue 1 Dec", color: "#111111", when: "evening", demand: { kind: "fixed", hours: 0.75 } },
    { id: "b", parent: "irm", name: "Prep Wed 2 Dec", color: "#222222", demand: { kind: "fixed", hours: 0.25 } },
    { id: "c", parent: "irm", name: "Write flashcards Thu 3 Dec", color: "#222222", demand: { kind: "fixed", hours: 0.5 } },
    { id: "loose", name: "Llamar al banco", color: "#333333", status: "inbox", demand: { kind: "fixed", hours: 0.5 } },
  ];
  return p;
}

describe("task rows", () => {
  it("list tasks (not projects) by project, with status", () => {
    const rows = taskRows(plan(), null, [], D);
    expect(rows.map((r) => [r.w.id, r.project?.name ?? null, r.status])).toEqual([
      ["b", "IRM", "next"],
      ["c", "IRM", "next"],
      ["a", "SO", "next"],
      ["loose", null, "inbox"],
    ]);
    expect(projectRows(plan(), rows).map((x) => [x.p.name, x.open])).toEqual([
      ["SO", 1],
      ["IRM", 2],
    ]);
  });

  it("the task browser also finds each repeat of a repeating task", () => {
    const p = plan();
    p.horizon.end = "2026-12-31";
    p.work.push({ id: "plants", name: "Water the plants", color: "#34d399", demand: { kind: "fixed", hours: 0.5 }, repeat: { every: 10 } });
    expect(taskRows(p, null, [], D).filter((r) => matches(r, "plants")).map((r) => r.w.id)).toEqual(["plants"]);
    const found = taskRows(p, null, [], D, { generated: true }).filter((r) => matches(r, "plants"));
    expect(found.length).toBe(4);
    expect(found.filter((r) => r.w.id !== "plants").every((r) => r.w.name.includes("↻") && r.status === "next" && !r.done)).toBe(true);
    // removed ones stay out
    p.dismissed = [found.find((r) => r.w.id !== "plants")!.w.id];
    expect(taskRows(p, null, [], D, { generated: true }).filter((r) => matches(r, "plants")).length).toBe(3);
  });

  it("search ignores case and accents", () => {
    const rows = taskRows(plan(), null, [], D);
    expect(rows.filter((r) => matches(r, "LLAMAR")).map((r) => r.w.id)).toEqual(["loose"]);
    expect(rows.filter((r) => matches(r, "irm")).map((r) => r.w.id)).toEqual(["b", "c"]);
  });

  it("find the most similar task to pre-fill a new one, preferring the same project", () => {
    expect(similarTask(plan(), "Write flashcards Fri 4 Dec", "so")?.id).toBe("a");
    expect(similarTask(plan(), "Write flashcards Fri 4 Dec", "irm")?.id).toBe("c");
    expect(similarTask(plan(), "Something new")).toBeNull();
  });
});

describe("series of generated tasks", async () => {
  const { groupSeries, seriesKey, occurrenceDate } = await import("./task-rows");
  const row = (id: string, name: string, extra: Partial<import("./task-rows").TaskRow> = {}) =>
    ({ w: { id, name, color: "#111111", demand: { kind: "fixed", hours: 1 } }, project: null, status: "next", done: false, deadline: null, left: 1, today: 0, shortfall: 0, next: null, toPick: false, ...extra }) as import("./task-rows").TaskRow;

  it("keys an occurrence by its id without the date", () => {
    expect(seriesKey("ev@2026-12-07#s0:Work")).toBe("ev@#s0:Work");
    expect(seriesKey("prep@2026-12-14")).toBe("prep@");
    expect(seriesKey("essay")).toBeNull();
    expect(occurrenceDate("ev@2026-12-07#s0")).toBe("2026-12-07");
  });

  it("folds each series into one item, by date, where its first one was; a lone occurrence stays a task", () => {
    const rows = [
      row("essay", "Essay"),
      row("ev@2026-12-14#s0", "Prepare for work ↻ Mon Dec 14", { next: { date: "2026-12-14", start: 540 } }),
      row("ev@2026-12-07#s0", "Prepare for work ↻ Mon Dec 7", { done: true }),
      row("ev@2026-12-21#s0", "Prepare for work ↻ Mon Dec 21", { next: { date: "2026-12-21", start: 540 } }),
      row("gym@2026-12-08", "Gym ↻ Tue Dec 8"),
    ];
    const items = groupSeries(rows, (n) => n.split(" ↻")[0]);
    expect(items.map((x) => (x.kind === "task" ? x.row.w.id : x.group.key))).toEqual(["essay", "ev@#s0", "gym@2026-12-08"]);
    const g = items[1].kind === "series" ? items[1].group : null;
    expect(g).toMatchObject({ name: "Prepare for work", open: 2, left: 2, next: { date: "2026-12-14", start: 540 } });
    expect(g!.rows.map((r) => r.w.id)).toEqual(["ev@2026-12-07#s0", "ev@2026-12-14#s0", "ev@2026-12-21#s0"]);
  });
});
