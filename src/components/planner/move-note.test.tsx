import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput, Work } from "@/core/schema";
import { MoveNote, useEdits } from "./move-note";
import { selectTask } from "@/logic/selection";
import { TaskBrowser } from "./task-browser";
import type { Mutator, Update } from "@/logic/session";
import { WorkPanel } from "./work-panel";

const w = (id: string, extra: Partial<Work> = {}): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...extra });
const g = (id: string) => w(id, { demand: { kind: "fixed", hours: 0 } });
const start = (): PlanInput => ({
  ...emptyPlan("2026-12-21"),
  places: [{ name: "Home", home: true }, { name: "Library" }],
  series: [{ id: "s", project: "Chores", place: "Home", rules: [] }],
  work: [g("Errands"), w("read", { parent: "Errands", places: ["Library"] }), w("call", { parent: "Errands" }), g("Chores"), w("sweep", { parent: "Chores" })],
});

const api: { edit: (fn: Mutator) => void; sync: (fn: Mutator) => void; plan: PlanInput } = { edit: () => {}, sync: () => {}, plan: start() };

/** The plan as the planner holds it: edits counted, Undo apart from them. */
function Harness({ palette = false }: { palette?: boolean }) {
  const [plans, setPlans] = useState<PlanInput[]>(() => [start()]);
  const plan = plans[plans.length - 1];
  const change = useCallback<Update>((fn) => setPlans((ps) => { const d = structuredClone(ps[ps.length - 1]); fn(d); return JSON.stringify(d) === JSON.stringify(ps[ps.length - 1]) ? ps : [...ps, d]; }), []);
  const [update, edits] = useEdits(change);
  const undo = () => setPlans((ps) => ps.slice(0, -1));
  Object.assign(api, { edit: update, sync: change, plan });
  const note = (inline: boolean) => <MoveNote inline={inline} inputs={plan} edits={edits} onUndo={undo} />;
  if (palette) return <TaskBrowser open onOpenChange={() => {}} inputs={plan} sched={null} log={[]} update={update} record={() => {}} onFind={() => {}} moveNote={note(true)} />;
  return (
    <>
      <WorkPanel inputs={plan} update={update} results={undefined} />
      {note(false)}
    </>
  );
}
const SAYS = "Moved to Chores. It keeps its own place, Library; Chores is at Home.";
const note = () => screen.queryByTestId("move-note");
const row = (id: string) => document.querySelector<HTMLElement>(`[data-work-name="${id}"]`)!;
const parentOf = (id: string) => api.plan.work.find((x) => x.id === id)!.parent;

afterEach(() => {
  selectTask(null);
  localStorage.clear();
});

describe("the note on a move that leaves something at odds", () => {
  it("a key in Tasks moves it with no question, and Undo beside the note takes it back", () => {
    render(<Harness />);
    fireEvent.keyDown(row("read"), { key: "ArrowDown", code: "ArrowDown", altKey: true });
    expect(note()).toBeNull(); // past its sibling, in its project
    fireEvent.keyDown(row("read"), { key: "ArrowDown", code: "ArrowDown", altKey: true });
    expect(parentOf("read")).toBe("Chores");
    expect(note()!.textContent).toContain(SAYS);
    fireEvent.click(within(note()!).getByText("Undo"));
    expect(parentOf("read")).toBe("Errands");
    expect(note()).toBeNull();
  });

  it("nothing for a move with nothing at odds, nor for a change that isn't an edit here", () => {
    render(<Harness />);
    const into = (id: string): Mutator => (d) => void (d.work.find((x) => x.id === id)!.parent = "Chores");
    act(() => api.edit(into("call")));
    expect(parentOf("call")).toBe("Chores");
    expect(note()).toBeNull();
    // an edit that changed nothing, then the plan changed by a sync
    act(() => api.edit(() => {}));
    act(() => api.sync(into("read")));
    expect(parentOf("read")).toBe("Chores");
    expect(note()).toBeNull();
  });

  it("goes with the next change, so its Undo never takes back something else", () => {
    render(<Harness />);
    act(() => api.edit((d) => void (d.work.find((x) => x.id === "read")!.parent = "Chores")));
    expect(note()!.textContent).toContain(SAYS);
    act(() => api.edit((d) => void (d.work[0].name = "Outside")));
    expect(note()).toBeNull();
  });

  it("the palette's tree says it in the palette", () => {
    localStorage.setItem("shed.palette.tree", "1");
    render(<Harness palette />);
    const box = screen.getByLabelText("Find in the tree");
    fireEvent.change(box, { target: { value: "read" } });
    fireEvent.keyDown(box, { key: "ArrowDown", code: "ArrowDown", altKey: true });
    fireEvent.keyDown(box, { key: "ArrowDown", code: "ArrowDown", altKey: true });
    expect(parentOf("read")).toBe("Chores");
    expect(within(screen.getByRole("dialog")).getByTestId("move-note").textContent).toContain(SAYS);
  });
});
