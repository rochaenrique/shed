import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { resetKeys } from "@/logic/keymap";
import type { PlanInput } from "@/core/schema";
import { KeysView } from "./keys-dialog";
import { EventsView } from "./list-views";
import { TaskBrowser } from "./task-browser";
import { ProjectList } from "./task-list";
import { WorkTree } from "./work-tree";

function plan(): PlanInput {
  const p = emptyPlan("2027-01-11");
  p.work = [
    { id: "p", name: "Cálculo II", color: "#888", demand: { kind: "fixed", hours: 0 } },
    { id: "a", name: "Problem set", color: "#888", parent: "p", demand: { kind: "fixed", hours: 2 } },
    { id: "b", name: "Calculator, buy one", color: "#888", demand: { kind: "fixed", hours: 1 } },
  ];
  p.events = [{ id: "e", title: "Final exam", category: "exam", project: "Cálculo II", date: "2027-01-20", start: "09:00", end: "11:00" }] as PlanInput["events"];
  return p;
}
const lit = () => [...document.querySelectorAll("mark")].map((m) => m.textContent);
const type = (label: string, value: string) => act(() => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
afterEach(() => resetKeys());

it("the palette: the letters of tasks, of their project and of commands; nothing before anything is typed", () => {
  render(<TaskBrowser open onOpenChange={() => {}} inputs={plan()} sched={null} log={[]} update={() => {}} record={() => {}} onFind={() => {}} />);
  expect(lit()).toEqual([]);
  type("Search tasks", "calc");
  // accents don't count; a command found by a close spelling has the whole word lit
  expect(new Set(lit())).toEqual(new Set(["Cálc", "Calc", "Calendar"]));
  // a task its project finds: the letters are the project's, in the heading over it
  const row = screen.getAllByRole("option").find((r) => /Problem set/.test(r.textContent!))!;
  expect(row.previousElementSibling!.querySelector("mark")!.textContent).toBe("Cálc");
  type("Search tasks", ">undo");
  expect(lit()).toContain("Undo");
  // results only: the prefix isn't part of it
  type("Search tasks", "/problem");
  expect(lit()).toContain("Problem");
});

it("the tree lights the letters, not the whole name", () => {
  render(<WorkTree work={plan().work} query="lem s" />);
  expect(lit()).toEqual(["lem s"]);
});

it("the lists of events, projects and shortcuts", () => {
  const a = render(<EventsView inputs={plan()} update={() => {}} onShow={() => {}} onBrowse={() => {}} />);
  // a kind asked for, not only its words
  type("Search events", "exams");
  expect(lit()).toEqual(["exam", "exam"]);
  a.unmount();
  const b = render(<ProjectList projects={[{ p: plan().work[0], open: 1, left: 2 }]} value={null} onPick={() => {}} />);
  type("Search projects", "ii");
  expect(lit()).toEqual(["II"]);
  b.unmount();
  render(<KeysView />);
  type("Find a shortcut", "ctrl+k");
  expect(lit()).toContain("Ctrl+K");
});
