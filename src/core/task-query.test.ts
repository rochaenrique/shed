import { describe, expect, it } from "vitest";
import { parseQuery } from "./task-query";
import { matches, type TaskRow } from "./task-rows";

const TODAY = "2026-12-04"; // Friday
const row = (name: string, extra: Partial<Omit<TaskRow, "project">> & { project?: string; notes?: string; id?: string } = {}): TaskRow => {
  const { project, notes, id, ...rest } = extra;
  return {
    w: { id: id ?? name, name, color: "#111111", demand: { kind: "fixed", hours: 1 }, ...(notes && { notes }) },
    project: project ? { id: project, name: project, color: "#111111", demand: { kind: "fixed", hours: 0 } } : null,
    status: "next",
    done: false,
    deadline: null,
    overdue: false,
    left: 1,
    today: 0,
    shortfall: 0,
    next: null,
    toPick: false,
    path: project ? [project] : [],
    ...rest,
  };
};
const find = (rows: TaskRow[], q: string, mode: "words" | "exact" = "words") => rows.filter((r) => matches(r, q, mode, TODAY)).map((r) => r.w.name);

describe("task search", () => {
  const rows = [
    row("Plan the essay outline", { project: "RC", deadline: "2026-12-09" }),
    row("Essay plan review", { project: "SD", deadline: "2026-12-02", overdue: true }),
    row("MAR2-1 Conferir que todas as funcionalidades ja existem", { project: "Marengos", path: ["Marengos", "Week 1"], next: { date: "2026-12-04", start: 900 }, today: 1 }),
    row("Shopping", { notes: "milk and eggs", done: true }),
    row("Call the bank", { status: "backlog", left: 0.5 }),
  ];

  it("words in any order, not only the exact text (the old search needed the order right)", () => {
    expect(find(rows, "essay plan")).toEqual(["Plan the essay outline", "Essay plan review"]);
    expect(find(rows, "essay plan", "exact")).toEqual(["Essay plan review"]);
    expect(find(rows, '"plan the"')).toEqual(["Plan the essay outline"]);
  });

  it("close spellings, accents, ids typed without their marks", () => {
    expect(find(rows, "esay")).toEqual(["Plan the essay outline", "Essay plan review"]);
    expect(find(rows, "funcionalidad conferir")).toEqual(["MAR2-1 Conferir que todas as funcionalidades ja existem"]);
    expect(find(rows, "mar21")).toEqual(["MAR2-1 Conferir que todas as funcionalidades ja existem"]);
    expect(find(rows, "milk")).toEqual(["Shopping"]);
  });

  it("#project (and its groups), and -#project to leave one out", () => {
    expect(find(rows, "#RC plan")).toEqual(["Plan the essay outline"]);
    expect(find(rows, "#rc #sd")).toHaveLength(2);
    expect(find(rows, "#week")).toEqual(["MAR2-1 Conferir que todas as funcionalidades ja existem"]);
    expect(find(rows, "plan -#RC")).toEqual(["Essay plan review"]);
    expect(find(rows, "p:mareng")).toHaveLength(1);
  });

  it("overdue (also as typed: overdone), states, and leaving one out", () => {
    expect(find(rows, "overdue")).toEqual(["Essay plan review"]);
    expect(find(rows, "overdone")).toEqual(["Essay plan review"]);
    expect(find(rows, "done")).toEqual(["Shopping"]);
    expect(find(rows, "backlog")).toEqual(["Call the bank"]);
    expect(find(rows, "-done -backlog")).toHaveLength(3);
    expect(parseQuery("overdue", TODAY).status).toBe(true);
    expect(parseQuery("essay", TODAY).status).toBe(false);
  });

  it("when: due or planned in a span; due / planned / by narrow it", () => {
    expect(find(rows, "next week")).toEqual(["Plan the essay outline"]);
    expect(find(rows, "due next week")).toEqual(["Plan the essay outline"]);
    expect(find(rows, "today")).toEqual(["MAR2-1 Conferir que todas as funcionalidades ja existem"]);
    expect(find(rows, "due today")).toEqual([]);
    expect(find(rows, "planned this week")).toEqual(["MAR2-1 Conferir que todas as funcionalidades ja existem"]);
    expect(find(rows, "due by dec 9")).toEqual(["Plan the essay outline", "Essay plan review"]);
    expect(find(rows, "due:wed")).toEqual(["Plan the essay outline"]);
    expect(find(rows, "no due")).toHaveLength(3);
    expect(find(rows, "semana que viene")).toEqual(["Plan the essay outline"]);
  });

  it("hours left, and a filter word searched as text when quoted", () => {
    expect(find(rows, "<1h")).toEqual(["Call the bank"]);
    expect(find(rows, "left>=1h #rc")).toEqual(["Plan the essay outline"]);
    expect(parseQuery('"today"', TODAY).chips).toEqual([{ label: '"today"', neg: false, text: true }]);
  });

  it("shows how the search was read", () => {
    expect(parseQuery("#RC plan due next week -done", TODAY).chips.map((c) => `${c.neg ? "-" : ""}${c.label}`)).toEqual(["due next week", "-done", "#RC", "plan"]);
  });
});
