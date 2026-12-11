import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { PlanInput, Work } from "@/core/schema";
import { orderTree } from "@/core/work";
import { focusSelected, selectedTasks, selectTask } from "./selection";
import { WorkPanel } from "./work-panel";

const t = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: parent ? 1 : 0 }, ...(parent && { parent }) });
// Thesis > [Read, Write], Admin > [Taxes]
const start = (): PlanInput => ({ ...emptyPlan(todayISO()), work: [t("Thesis"), t("Read", "Thesis"), t("Write", "Thesis"), t("Admin"), t("Taxes", "Admin")] });

// Projects' outline over a plan held in state, selecting as the planner does; counts the plan's versions (one per Undo)
const api: { plan: PlanInput | null; versions: number } = { plan: null, versions: 0 };
function Harness() {
  const [plan, setPlan] = useState(start);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => void (api.plan = plan), [plan]);
  return (
    <WorkPanel
      inputs={plan}
      results={undefined}
      update={(fn) => {
        api.versions++;
        setPlan((p) => {
          const d = structuredClone(p);
          return fn(d) ?? d;
        });
      }}
      selectedId={sel}
      onSelect={(id, keep) => {
        if (keep) focusSelected(id);
        else selectTask(id);
        setSel(id);
      }}
    />
  );
}
const order = () => orderTree(api.plan!.work).map((x) => `${x.parent ?? "-"}/${x.id}`);
const nameOf = (id: string) => document.querySelector<HTMLInputElement>(`input[data-work-name="${id}"]`)!;
const rowOf = (id: string) => nameOf(id).closest<HTMLElement>(".group")!;

describe("Projects' outline: moving across projects and several tasks", () => {
  it("Alt+Down on a project's last task moves it into the next project, first, and the row says so", () => {
    selectTask(null);
    render(<Harness />);
    act(() => void nameOf("Write").focus());
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "ArrowDown", altKey: true }));
    expect(order()).toEqual(["-/Thesis", "Thesis/Read", "-/Admin", "Admin/Write", "Admin/Taxes"]);
    expect(rowOf("Write").textContent).toContain("→ Admin");
    // Alt+Up takes it back, last in Thesis
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "ArrowUp", altKey: true }));
    expect(order()).toEqual(["-/Thesis", "Thesis/Read", "Thesis/Write", "-/Admin", "Admin/Taxes"]);
  });

  it("Alt+Shift+Down selects the next row too; Alt+Down moves both, in order, as one version", () => {
    selectTask(null);
    render(<Harness />);
    act(() => void nameOf("Read").focus());
    // plain Shift+Down in a name box selects its text, not more tasks (the user's choice)
    act(() => void fireEvent.keyDown(nameOf("Read"), { key: "ArrowDown", shiftKey: true }));
    expect(selectedTasks().length).toBeLessThanOrEqual(1);
    expect(document.activeElement).toBe(nameOf("Read"));
    act(() => void fireEvent.keyDown(nameOf("Read"), { key: "ArrowDown", shiftKey: true, altKey: true }));
    expect(selectedTasks()).toEqual(["Read", "Write"]);
    // the cursor went to Write, and the set stayed
    expect(document.activeElement).toBe(nameOf("Write"));
    expect(rowOf("Read").className).toContain("bg-muted/60");
    expect(rowOf("Write").className).toContain("bg-muted/60");
    expect(rowOf("Taxes").className).not.toContain("bg-muted/60");
    const before = api.versions;
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "ArrowDown", altKey: true }));
    expect(api.versions - before).toBe(1);
    expect(order()).toEqual(["-/Thesis", "-/Admin", "Admin/Read", "Admin/Write", "Admin/Taxes"]);
    // Alt+Shift+Up shrinks it back to one
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "ArrowUp", shiftKey: true, altKey: true }));
    expect(selectedTasks()).toEqual(["Read"]);
  });

  it("Shift+click a range and Ctrl+click one more; a plain click leaves one", () => {
    selectTask(null);
    render(<Harness />);
    act(() => void fireEvent.click(rowOf("Read")));
    act(() => void fireEvent.mouseDown(rowOf("Admin"), { shiftKey: true }));
    expect(selectedTasks()).toEqual(["Read", "Write", "Admin"]);
    act(() => void fireEvent.mouseDown(rowOf("Write"), { ctrlKey: true }));
    expect(selectedTasks()).toEqual(["Read", "Admin"]);
    act(() => void fireEvent.mouseDown(rowOf("Taxes"), { ctrlKey: true }));
    expect(selectedTasks()).toEqual(["Read", "Admin", "Taxes"]);
    expect(screen.getAllByLabelText("Name").filter((el) => el.closest("[data-selected]"))).toHaveLength(3);
    act(() => void fireEvent.click(rowOf("Thesis")));
    expect(selectedTasks()).toEqual(["Thesis"]);
  });
});
