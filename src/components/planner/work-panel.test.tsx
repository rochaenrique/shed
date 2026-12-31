import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { todayISO } from "@/core/dates";
import { emptyPlan } from "@/core/examples";
import type { ScheduleBucket } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { orderTree } from "@/core/work";
import { availableCommands } from "@/logic/commands";
import { resetKeys, setTextPreset } from "@/logic/keymap";
import { focusSelected, selectedTasks, selectTask } from "@/logic/selection";
import { reloadTreeState, resetTreeState, setShowDone } from "@/logic/tree";
import { findInView } from "./view-find";
import { RENAME_EVENT, WorkPanel } from "./work-panel";

const t = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: parent ? 1 : 0 }, ...(parent && { parent }) });
// Thesis > [Read, Write], Admin > [Taxes]
const start = (): PlanInput => ({ ...emptyPlan(todayISO()), work: [t("Thesis"), t("Read", "Thesis"), t("Write", "Thesis"), t("Admin"), t("Taxes", "Admin")] });

// Projects' outline over a plan held in state, selecting as the planner does; counts the plan's versions (one per Undo)
const api: { plan: PlanInput | null; versions: number } = { plan: null, versions: 0 };
function Harness({ onEdit }: { onEdit?: (id: string) => void } = {}) {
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
      onEdit={onEdit}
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
const nameOf = (id: string) => document.querySelector<HTMLElement>(`[data-work-name="${id}"]`)!;
const rowOf = (id: string) => nameOf(id).closest<HTMLElement>(".group")!;
// the Rename command reaches the row as an event on its title
const rename = (id: string) => act(() => void nameOf(id).dispatchEvent(new CustomEvent(RENAME_EVENT, { bubbles: true })));

describe("Projects' outline: Enter opens, Shift+Enter adds below", () => {
  const names = () => orderTree(api.plan!.work).map((x) => x.name);
  const focused = () => document.activeElement as HTMLElement;
  const key = (k: string, mods = {}) => act(() => void fireEvent.keyDown(focused(), { key: k, ...mods }));
  const type = (v: string) => act(() => void fireEvent.change(focused(), { target: { value: v } }));

  it("Enter opens the task and adds nothing", () => {
    const onEdit = vi.fn();
    render(<Harness onEdit={onEdit} />);
    act(() => void nameOf("Read").focus());
    key("Enter");
    expect(onEdit).toHaveBeenCalledWith("Read");
    expect(api.plan!.work).toHaveLength(5);
  });

  it("Shift+Enter adds one below, ready to name; Enter keeps the name, Shift+Enter keeps it and adds the next", async () => {
    const onEdit = vi.fn();
    render(<Harness onEdit={onEdit} />);
    act(() => void nameOf("Read").focus());
    key("Enter", { shiftKey: true });
    expect(focused().tagName).toBe("INPUT");
    type("Notes");
    key("Enter", { shiftKey: true });
    type("Quiz");
    key("Enter");
    expect(names()).toEqual(["Thesis", "Read", "Notes", "Quiz", "Write", "Admin", "Taxes"]);
    expect(onEdit).not.toHaveBeenCalled();
    await waitFor(() => expect(focused().textContent).toBe("Quiz"));
  });

  it.each([["Escape", {}], ["Enter", {}], ["Enter", { shiftKey: true }]])("%s with no name typed takes the new one back, and the keys go to the row above", async (k, mods) => {
    render(<Harness />);
    act(() => void nameOf("Read").focus());
    key("Enter", { shiftKey: true });
    expect(names()).toContain("");
    key(k as string, mods);
    expect(names()).toEqual(["Thesis", "Read", "Write", "Admin", "Taxes"]);
    await waitFor(() => expect(focused()).toBe(nameOf("Read")));
  });

  it("a task that had a name is never taken back", () => {
    render(<Harness />);
    rename("Read");
    type("");
    key("Escape");
    expect(api.plan!.work).toHaveLength(5);
  });
});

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
    // a row's title is no text box: plain Shift+Down selects the next task too, like every list
    act(() => void fireEvent.keyDown(nameOf("Read"), { key: "ArrowDown", shiftKey: true }));
    expect(selectedTasks()).toEqual(["Read", "Write"]);
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "ArrowUp", shiftKey: true }));
    expect(selectedTasks()).toEqual(["Read"]);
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
    expect(document.querySelectorAll("[data-selected] [data-work-name]")).toHaveLength(3);
    act(() => void fireEvent.click(rowOf("Thesis")));
    expect(selectedTasks()).toEqual(["Thesis"]);
  });
});

describe("Projects' outline: titles, renamed only when asked", () => {
  it("has no name box until Rename; Esc goes back to the title", async () => {
    selectTask(null);
    render(<Harness />);
    expect(screen.queryByLabelText("Name")).toBeNull();
    rename("Read");
    const box = screen.getByLabelText<HTMLInputElement>("Name");
    expect(document.activeElement).toBe(box);
    // in the box, plain Shift+Down selects its text, not more tasks (the user's choice)
    act(() => void fireEvent.keyDown(box, { key: "ArrowDown", shiftKey: true }));
    expect(selectedTasks().length).toBeLessThanOrEqual(1);
    fireEvent.change(box, { target: { value: "Read papers" } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Escape" });
      await new Promise((r) => requestAnimationFrame(r));
    });
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(document.activeElement).toBe(nameOf("Read"));
    expect(api.plan!.work.find((w) => w.id === "Read")!.name).toBe("Read papers");
    rename("Write");
    expect(screen.getByLabelText("Name")).toBe(nameOf("Write"));
  });

  it("a click or a double click on a task opens it, and renames nothing; its other controls don't open it", () => {
    selectTask(null);
    resetTreeState();
    const onEdit = vi.fn();
    render(<Harness onEdit={onEdit} />);
    fireEvent.click(nameOf("Read"));
    expect(onEdit).toHaveBeenLastCalledWith("Read");
    // the open one, clicked again
    fireEvent.click(nameOf("Read"));
    fireEvent.doubleClick(nameOf("Read"));
    expect(onEdit).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText("Name")).toBeNull();
    fireEvent.click(rowOf("Write"));
    expect(onEdit).toHaveBeenLastCalledWith("Write");
    onEdit.mockClear();
    fireEvent.click(within(rowOf("Thesis")).getByLabelText("Collapse"));
    fireEvent.click(nameOf("Admin"), { ctrlKey: true });
    expect(onEdit).not.toHaveBeenCalled();
    resetTreeState();
  });

  it("folds and unfolds a group with Left and Right on its title", () => {
    resetTreeState();
    render(<Harness />);
    act(() => void fireEvent.keyDown(nameOf("Thesis"), { key: "ArrowLeft" }));
    expect(document.querySelector('[data-work-name="Read"]')).toBeNull();
    act(() => void fireEvent.keyDown(nameOf("Thesis"), { key: "ArrowRight" }));
    expect(nameOf("Read")).toBeTruthy();
  });

  it("with several selected, Left and Right fold and unfold all their groups, and the keys stay on a row in sight", () => {
    resetTreeState();
    render(<Harness />);
    act(() => nameOf("Thesis").focus());
    for (let i = 0; i < 4; i++) act(() => void fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", altKey: true, shiftKey: true }));
    expect(selectedTasks()).toEqual(["Thesis", "Read", "Write", "Admin", "Taxes"]);
    // the keys are on Taxes, which goes out of sight
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" }));
    expect([...document.querySelectorAll<HTMLElement>("[data-work-name]")].map((e) => e.dataset.workName)).toEqual(["Thesis", "Admin"]);
    expect(selectedTasks()).toEqual(["Thesis", "Admin"]);
    expect(document.activeElement).toBe(nameOf("Admin"));
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" }));
    expect(nameOf("Read")).toBeTruthy();
    expect(nameOf("Taxes")).toBeTruthy();
  });
});

// Projects' outline: the tree as left, done items, no row buttons
describe("Projects' outline: kept open or closed, done hidden, no row buttons", () => {
  // Thesis > [Read (done), Write], Admin > [Taxes (done)]: Admin is done as a whole
  const doneOn = (id: string) => ({ id, name: id, mode: "fixed", demand: 1, allocated: 1, shortfall: 0, startDay: 0, doneDay: 0, waitedOn: null, doneOn: "2026-12-07", color: "#888", availability: [] });
  const results = [doneOn("Read"), doneOn("Taxes")] as unknown as ScheduleBucket[];
  const Panel = ({ planId = "plan-a", onEdit }: { planId?: string; onEdit?: (id: string) => void }) => (
    <WorkPanel inputs={start()} results={results} update={() => {}} planId={planId} onEdit={onEdit} />
  );
  const names = () => [...document.querySelectorAll<HTMLElement>("[data-work-name]")].map((e) => e.dataset.workName);

  beforeEach(() => resetTreeState());

  it("a folded group stays folded when the view is left and come back to, and after a restart", () => {
    const { unmount } = render(<Panel />);
    fireEvent.click(within(rowOf("Thesis")).getByLabelText("Collapse"));
    expect(names()).not.toContain("Write");
    unmount();
    // back to the view
    const again = render(<Panel />);
    expect(names()).not.toContain("Write");
    expect(names()).toContain("Thesis");
    again.unmount();
    // a restart: the store reads what was saved
    reloadTreeState();
    render(<Panel />);
    expect(names()).not.toContain("Write");
    // unfolding sticks too
    fireEvent.click(within(rowOf("Thesis")).getByLabelText("Expand"));
    cleanup();
    reloadTreeState();
    render(<Panel />);
    expect(names()).toContain("Write");
  });

  it("is kept per plan: another plan's tree is as it was left there", () => {
    const { rerender } = render(<Panel planId="plan-a" />);
    fireEvent.click(within(rowOf("Thesis")).getByLabelText("Collapse"));
    rerender(<Panel planId="plan-b" />);
    expect(names()).toContain("Write");
    rerender(<Panel planId="plan-a" />);
    expect(names()).not.toContain("Write");
  });

  it("hides what is done until Done is on: a group only when all its parts are done", () => {
    render(<Panel />);
    // Read is done (Write isn't, so Thesis stays); Admin is done as a whole, with Taxes
    expect(names()).toEqual(["Thesis", "Write"]);
    const toggle = screen.getByRole("button", { name: /^Done/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe("Done (3)");
    fireEvent.click(toggle);
    expect(names()).toEqual(["Thesis", "Read", "Write", "Admin", "Taxes"]);
    expect(screen.getByRole("button", { name: /^Done/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("a row that goes while it has the keys gives them to the one that takes its place; focus elsewhere is left alone", () => {
    render(<Panel />);
    act(() => setShowDone("plan-a", true));
    act(() => void nameOf("Read").focus());
    act(() => setShowDone("plan-a", false));
    expect(document.activeElement).toBe(nameOf("Write"));
    // the last row: the one before it
    act(() => setShowDone("plan-a", true));
    act(() => void nameOf("Taxes").focus());
    act(() => setShowDone("plan-a", false));
    expect(document.activeElement).toBe(nameOf("Write"));
    act(() => setShowDone("plan-a", true));
    act(() => void nameOf("Taxes").focus());
    const toggle = screen.getByRole("button", { name: /^Done/ });
    act(() => void toggle.focus());
    act(() => setShowDone("plan-a", false));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Done/ }));
  });

  it("a done project, shown, still folds, and the fold sticks", () => {
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: /^Done/ }));
    fireEvent.click(within(rowOf("Admin")).getByLabelText("Collapse"));
    expect(names()).toEqual(["Thesis", "Read", "Write", "Admin"]);
    cleanup();
    reloadTreeState();
    render(<Panel />);
    expect(names()).toEqual(["Thesis", "Read", "Write", "Admin"]);
  });

  it("the Show done commands' setting is the same one the button shows", () => {
    render(<Panel />);
    act(() => setShowDone("plan-a", true));
    expect(names()).toContain("Taxes");
    act(() => setShowDone("plan-a", false));
    expect(names()).not.toContain("Taxes");
  });

  it("a task's row has no action buttons: opening is a click, adding a part and deleting are in the panel, the palette and the Task menu", () => {
    render(<Panel onEdit={() => {}} />);
    expect(within(rowOf("Write")).queryByLabelText("Edit task")).toBeNull();
    expect(within(rowOf("Write")).queryByLabelText("Details")).toBeNull();
    expect(within(rowOf("Write")).queryByLabelText("Add part")).toBeNull();
    expect(within(rowOf("Write")).queryByLabelText("Remove")).toBeNull();
    const ids = availableCommands().map((c) => c.id);
    for (const id of ["task-add-part", "task-delete", "task-open", "project-new", "tasks-text", "show-done-on", "task-group"]) expect(ids).toContain(id);
  });

  it("Home and End go to the first and last row, as in every list; while a name is typed they stay in it", () => {
    render(<Panel />);
    act(() => nameOf("Write").focus());
    act(() => void fireEvent.keyDown(nameOf("Write"), { key: "End" }));
    expect(document.activeElement).toBe(nameOf(names().at(-1)!));
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Home" }));
    expect(document.activeElement).toBe(nameOf("Thesis"));
    rename("Thesis");
    expect(fireEvent.keyDown(nameOf("Thesis"), { key: "End" })).toBe(true);
    expect(document.activeElement).toBe(nameOf("Thesis"));
  });
});

describe("Find in Tasks", () => {
  const press = (key: string, mods = {}) => act(() => void fireEvent.keyDown(document.activeElement!, { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...mods }));
  const search = (text: string) => {
    act(() => findInView("tasks"));
    fireEvent.change(screen.getByLabelText("Find in this view"), { target: { value: text } });
  };
  const count = () => screen.getByTestId("find-count").textContent;
  const at = () => document.querySelector<HTMLElement>("[data-find-current]")?.dataset.workName;
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-work-name]")].map((el) => el.dataset.workName);
  const fold = (id: string) => act(() => void fireEvent.click(rowOf(id).querySelector('[aria-label="Collapse"]')!));

  it("Ctrl+S (Emacs keys) opens it and goes on, Ctrl+R back; the list stays whole and a folded group opens for its match", () => {
    setTextPreset("emacs");
    const seen = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<Harness />);
    fold("Admin");
    expect(rows()).toEqual(["Thesis", "Read", "Write", "Admin"]);
    // "e": Thesis, Read, Write; "a": Read, Admin, Taxes
    search("a");
    expect(count()).toBe("1 of 3");
    expect(at()).toBe("Read");
    expect(rows()).toEqual(["Thesis", "Read", "Write", "Admin"]);
    press("s", { ctrlKey: true });
    expect(at()).toBe("Admin");
    seen.mockClear();
    press("s", { ctrlKey: true });
    expect(count()).toBe("3 of 3");
    expect(at()).toBe("Taxes");
    expect(rows()).toEqual(["Thesis", "Read", "Write", "Admin", "Taxes"]);
    expect(seen.mock.contexts).toContain(nameOf("Taxes"));
    // off it again, the group is folded as it was
    press("s", { ctrlKey: true });
    expect(at()).toBe("Read");
    expect(rows()).not.toContain("Taxes");
    press("r", { ctrlKey: true });
    expect(at()).toBe("Taxes");
    expect(document.activeElement).toBe(screen.getByLabelText("Find in this view"));
    // left there, it stays open, with the keys on the match and the task selected
    press("Escape");
    expect(rows()).toContain("Taxes");
    expect(document.activeElement).toBe(nameOf("Taxes"));
    expect(selectedTasks()).toEqual(["Taxes"]);
    seen.mockRestore();
    resetKeys();
  });

  it("a project's name finds the project, not everything in it; with a task's word, the task", () => {
    render(<Harness />);
    search("thesis");
    expect(count()).toBe("1 of 1");
    search("write thesis");
    expect(at()).toBe("Write");
    search("nothing like it");
    expect(count()).toBe("no match");
    expect(rows()).toHaveLength(5);
  });
});
