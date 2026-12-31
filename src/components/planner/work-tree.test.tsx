import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Work } from "@/core/schema";
import { orderTree, placeWorkSet } from "@/core/work";
import { resetKeys, setTextPreset } from "@/logic/keymap";
import { selectedTask, selectedTasks, selectTask } from "@/logic/selection";
import { placeFor } from "@/logic/task-tree";
import { WorkTree, type WorkTreeHandle } from "./work-tree";

const w = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// Thesis > [Read, Write > [Draft]], Admin > [Taxes]
const work: Work[] = [w("Thesis"), w("Read", "Thesis"), w("Write", "Thesis"), w("Draft", "Write"), w("Admin"), w("Taxes", "Admin")];

/** Feeds a key to the tree as its search box would. */
function press(ref: React.RefObject<WorkTreeHandle | null>, key: string, mods: Partial<KeyboardEvent> = {}, from?: HTMLElement) {
  const nativeEvent = new KeyboardEvent("keydown", { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...mods });
  // as from the search box (a text box) when `from` is given
  if (from) Object.defineProperty(nativeEvent, "target", { value: from });
  let used = false;
  const e = { nativeEvent, preventDefault: () => (used = true), key } as unknown as React.KeyboardEvent;
  act(() => void ref.current!.key(e));
  return used;
}
const activeName = () => document.querySelector('[role="treeitem"][aria-selected="true"]')?.getAttribute("data-tree-id");

describe("the task tree (palette's tree mode, Move to…)", () => {
  it("shows every task; a search points at matches without hiding the rest", () => {
    const ref = createRef<WorkTreeHandle>();
    const onMatches = vi.fn();
    const { rerender } = render(<WorkTree ref={ref} work={work} onMatches={onMatches} />);
    expect(screen.getAllByRole("treeitem")).toHaveLength(6);
    rerender(<WorkTree ref={ref} work={work} query="a" onMatches={onMatches} />);
    // "a": Read, Draft, Admin, Taxes; nothing hidden
    expect(screen.getAllByRole("treeitem")).toHaveLength(6);
    expect(activeName()).toBe("Read");
    expect(onMatches).toHaveBeenLastCalledWith(0, 4);
    press(ref, "g", { ctrlKey: true });
    expect(activeName()).toBe("Draft");
    press(ref, "g", { ctrlKey: true, shiftKey: true });
    expect(activeName()).toBe("Read");
  });

  it("Left and Right with several selected fold and unfold all their groups", () => {
    const ref = createRef<WorkTreeHandle>();
    render(<WorkTree ref={ref} work={work} onMove={vi.fn()} />);
    act(() => selectTask(null));
    for (let i = 0; i < 5; i++) press(ref, "ArrowDown", { altKey: true, shiftKey: true });
    press(ref, "ArrowLeft");
    expect(screen.getAllByRole("treeitem").map((e) => e.getAttribute("data-tree-id"))).toEqual(["Thesis", "Admin"]);
    expect(selectedTasks()).toEqual(["Thesis", "Admin"]);
    expect(selectedTask()).toBe("Admin");
    press(ref, "ArrowRight");
    expect(screen.getAllByRole("treeitem")).toHaveLength(6);
    act(() => selectTask(null));
  });

  it("moves the pointed task with the move keys", () => {
    const ref = createRef<WorkTreeHandle>();
    const onMove = vi.fn();
    render(<WorkTree ref={ref} work={work} query="write" onMove={onMove} />);
    expect(activeName()).toBe("Write");
    expect(press(ref, "ArrowUp", { altKey: true })).toBe(true);
    expect(onMove).toHaveBeenLastCalledWith(["Write"], "Thesis", "Read");
    // nest under the one above (Read), out to the top level after Thesis
    press(ref, "ArrowRight", { altKey: true, shiftKey: true });
    expect(onMove).toHaveBeenLastCalledWith(["Write"], "Read", undefined);
    press(ref, "ArrowLeft", { altKey: true, shiftKey: true });
    expect(onMove).toHaveBeenLastCalledWith(["Write"], undefined, "Admin");
  });

  it("drops above, inside or below a row", () => {
    expect(placeFor(work, "Write", "before")).toEqual({ parent: "Thesis", before: "Write" });
    expect(placeFor(work, "Write", "inside")).toEqual({ parent: "Write", before: undefined });
    expect(placeFor(work, "Read", "after")).toEqual({ parent: "Thesis", before: "Write" });
    expect(placeFor(work, "Admin", "after")).toEqual({ parent: undefined, before: undefined });
  });

  it("when placing a task, offers Above / Inside / Below, never under itself", () => {
    const onPlace = vi.fn();
    render(<WorkTree work={work} placing={{ ids: ["Write"], onPlace }} />);
    // Draft is Write's own part: no buttons there
    const draft = document.querySelector('[data-tree-id="Draft"]')!;
    expect(draft.querySelector("button[class*='border']")).toBeNull();
    const admin = document.querySelector('[data-tree-id="Admin"]')!;
    fireEvent.click([...admin.querySelectorAll("button")].find((b) => b.textContent === "Inside")!);
    expect(onPlace).toHaveBeenCalledWith("Admin", undefined);
  });

  describe("across projects, and several at once (a tree over a plan in state)", () => {
    const api: { work: Work[] } = { work: [] };
    function Harness({ treeRef }: { treeRef: React.RefObject<WorkTreeHandle | null> }) {
      const [list, setList] = useState(work);
      useEffect(() => void (api.work = list), [list]);
      return <WorkTree ref={treeRef} work={list} query="" onMove={(ids, parent, before) => setList((l) => placeWorkSet(l, ids, parent, before))} />;
    }
    const order = () => orderTree(api.work).map((x) => `${x.parent ?? "-"}/${x.id}`);
    const rowOf = (id: string) => document.querySelector(`[data-tree-id="${id}"]`)!;

    it("Alt+Down past a project's last task goes into the next project, first, and says so", () => {
      selectTask(null);
      const ref = createRef<WorkTreeHandle>();
      render(<Harness treeRef={ref} />);
      // Thesis, Read, Write, Draft, Admin, Taxes: to Write
      press(ref, "ArrowDown");
      press(ref, "ArrowDown");
      expect(activeName()).toBe("Write");
      press(ref, "ArrowDown", { altKey: true });
      expect(order()).toEqual(["-/Thesis", "Thesis/Read", "-/Admin", "Admin/Write", "Write/Draft", "Admin/Taxes"]);
      expect(rowOf("Write").textContent).toContain("→ Admin");
      // and back up: past Admin's first, into Thesis, last
      press(ref, "ArrowUp", { altKey: true });
      expect(order()).toEqual(["-/Thesis", "Thesis/Read", "Thesis/Write", "Write/Draft", "-/Admin", "Admin/Taxes"]);
      // the end of the list: nothing happens
      press(ref, "ArrowUp", { altKey: true });
      press(ref, "ArrowUp", { altKey: true });
      expect(order()[1]).toBe("Thesis/Write");
    });

    it("Shift+Down selects the row below too, and the move keys take the whole set, in order", () => {
      selectTask(null);
      const ref = createRef<WorkTreeHandle>();
      render(<Harness treeRef={ref} />);
      press(ref, "ArrowDown");
      expect(press(ref, "ArrowDown", { shiftKey: true })).toBe(true);
      expect(selectedTasks()).toEqual(["Read", "Write"]);
      expect(rowOf("Read").className).toContain("bg-muted/60");
      expect(rowOf("Write").className).toContain("bg-muted/60");
      expect(rowOf("Thesis").className).not.toContain("bg-muted/60");
      press(ref, "ArrowDown", { altKey: true });
      expect(order()).toEqual(["-/Thesis", "-/Admin", "Admin/Read", "Admin/Write", "Write/Draft", "Admin/Taxes"]);
      // Shift+Up shrinks it again; a plain arrow leaves one row
      press(ref, "ArrowUp", { shiftKey: true });
      expect(selectedTasks()).toEqual(["Read"]);
      press(ref, "ArrowDown", { shiftKey: true });
      press(ref, "ArrowDown");
      expect(selectedTasks()).toHaveLength(1);
      // from the search box plain Shift+Down selects its text; Alt+Shift+Down selects more tasks
      const search = document.createElement("input");
      expect(press(ref, "ArrowDown", { shiftKey: true }, search)).toBe(false);
      expect(selectedTasks()).toHaveLength(1);
      expect(press(ref, "ArrowDown", { shiftKey: true, altKey: true }, search)).toBe(true);
      expect(selectedTasks()).toHaveLength(2);
    });

    it("Shift+click a range, Ctrl+click one more or one less", () => {
      selectTask(null);
      const ref = createRef<WorkTreeHandle>();
      render(<Harness treeRef={ref} />);
      fireEvent.click(rowOf("Read"));
      fireEvent.click(rowOf("Admin"), { shiftKey: true });
      expect(selectedTasks()).toEqual(["Read", "Write", "Draft", "Admin"]);
      fireEvent.click(rowOf("Draft"), { ctrlKey: true });
      expect(selectedTasks()).toEqual(["Read", "Write", "Admin"]);
      fireEvent.click(rowOf("Taxes"), { ctrlKey: true });
      expect(selectedTasks()).toEqual(["Read", "Write", "Admin", "Taxes"]);
      // a plain click: that one alone
      fireEvent.click(rowOf("Thesis"));
      expect(selectedTasks()).toEqual(["Thesis"]);
    });

    it("Ctrl+Down moves without selecting, Ctrl+Shift+Space adds the row: two apart", () => {
      selectTask(null);
      const ref = createRef<WorkTreeHandle>();
      render(<Harness treeRef={ref} />);
      press(ref, "ArrowDown");
      expect(activeName()).toBe("Read");
      press(ref, "ArrowDown", { ctrlKey: true });
      press(ref, "ArrowDown", { ctrlKey: true });
      expect(activeName()).toBe("Draft");
      expect(selectedTasks()).toEqual(["Read"]);
      expect(press(ref, " ", { ctrlKey: true, shiftKey: true })).toBe(true);
      expect(selectedTasks()).toEqual(["Read", "Draft"]);
      // and out again
      press(ref, " ", { ctrlKey: true, shiftKey: true });
      expect(selectedTasks()).toEqual(["Read"]);
    });

    it("nest and un-nest take the selected siblings together", () => {
      selectTask(null);
      const ref = createRef<WorkTreeHandle>();
      render(<Harness treeRef={ref} />);
      press(ref, "ArrowDown");
      press(ref, "ArrowDown", { shiftKey: true });
      expect(selectedTasks()).toEqual(["Read", "Write"]);
      press(ref, "ArrowLeft", { altKey: true, shiftKey: true });
      expect(order()).toEqual(["-/Thesis", "-/Read", "-/Write", "Write/Draft", "-/Admin", "Admin/Taxes"]);
      press(ref, "ArrowRight", { altKey: true, shiftKey: true });
      expect(order()).toEqual(["-/Thesis", "Thesis/Read", "Thesis/Write", "Write/Draft", "-/Admin", "Admin/Taxes"]);
    });
  });
});

describe("the tree's next and previous match with the Emacs keys", () => {
  it("Ctrl+S and Ctrl+R, F3 still too; used up even with no match, so the page never reloads", () => {
    setTextPreset("emacs");
    const ref = createRef<WorkTreeHandle>();
    const { rerender } = render(<WorkTree ref={ref} work={work} query="a" />);
    expect(press(ref, "s", { ctrlKey: true })).toBe(true);
    expect(activeName()).toBe("Draft");
    press(ref, "F3");
    expect(activeName()).toBe("Admin");
    press(ref, "r", { ctrlKey: true });
    press(ref, "r", { ctrlKey: true });
    expect(activeName()).toBe("Read");
    press(ref, "r", { ctrlKey: true });
    expect(activeName()).toBe("Taxes");
    rerender(<WorkTree ref={ref} work={work} query="nothing" />);
    expect(press(ref, "r", { ctrlKey: true })).toBe(true);
    resetKeys();
  });
});
