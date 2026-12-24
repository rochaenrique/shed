import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import * as H from "@/core/history";
import { emptyPlan } from "@/core/examples";
import { selectedTask, selectTask } from "@/logic/selection";

// The planner renders every view. Moving a row in Tasks used to change its state, so each press of the arrow key
// worked out Today, Review and the calendar again (the user, 23 Dec 2026: "very very slow").

const plan = {
  ...emptyPlan("2026-12-07"),
  work: ["Read", "Write", "Sum up", "Send"].map((name, i) => ({ id: `t${i}`, name, color: "#888888", demand: { kind: "fixed" as const, hours: 1 } })),
};
const renders = vi.hoisted(() => ({ planner: 0 }));

vi.mock("./use-planner", async (original) => {
  const nothing = () => {};
  const tree = H.createTree(plan);
  const value = {
    tree, log: [], fullLog: [], inputs: plan, allInputs: plan, archived: [], sched: null, free: null, solving: false, refining: false, solveError: null,
    storage: "ok", damaged: [], current: () => null, canUndo: false, canRedo: false,
    update: nothing, act: nothing, record: nothing, replacePlan: nothing, resolve: nothing, applyIncoming: nothing, undo: nothing, redo: nothing,
  };
  return {
    ...(await original<object>()),
    usePlanner: () => {
      renders.planner++; // called once each time the planner renders
      return value;
    },
  };
});

let Planner: () => React.ReactNode;
beforeAll(async () => void ({ Planner } = await import("./planner")), 60_000); // (here, as `plan` has to exist for the mock)
beforeEach(() => {
  vi.stubGlobal("indexedDB", { open: () => ({}) }); // jsdom has none: sync asks it for its state, and gets no answer
  localStorage.setItem("shed.tutorialPrompt", "dismissed");
  selectTask(null);
});
afterEach(cleanup);

it("the next row in Tasks marks it without rendering the planner again", async () => {
  await act(async () => void render(<Planner />));
  const row = (name: string) => screen.getAllByText(name).map((el) => el.closest<HTMLElement>("[data-work-name]")).find(Boolean)!;
  await act(async () => row("Read").focus());
  const before = renders.planner;
  for (const [from, to] of [["Read", "Write"], ["Write", "Sum up"], ["Sum up", "Send"]]) {
    await act(async () => void fireEvent.keyDown(row(from), { key: "ArrowDown" }));
    expect(document.activeElement).toBe(row(to));
    expect(row(to).closest("[data-selected]")).not.toBeNull();
    expect(row(from).closest("[data-selected]")).toBeNull();
  }
  expect(selectedTask()).toBe("t3");
  expect(renders.planner).toBe(before);
});
