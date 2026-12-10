import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Work } from "@/core/schema";
import { placeFor, WorkTree, type WorkTreeHandle } from "./work-tree";

const w = (id: string, parent?: string): Work => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 1 }, ...(parent && { parent }) });
// Thesis > [Read, Write > [Draft]], Admin > [Taxes]
const work: Work[] = [w("Thesis"), w("Read", "Thesis"), w("Write", "Thesis"), w("Draft", "Write"), w("Admin"), w("Taxes", "Admin")];

/** Feeds a key to the tree as its search box would. */
function press(ref: React.RefObject<WorkTreeHandle | null>, key: string, mods: Partial<KeyboardEvent> = {}) {
  const nativeEvent = new KeyboardEvent("keydown", { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...mods });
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

  it("moves the pointed task with the move keys", () => {
    const ref = createRef<WorkTreeHandle>();
    const onMove = vi.fn();
    render(<WorkTree ref={ref} work={work} query="write" onMove={onMove} />);
    expect(activeName()).toBe("Write");
    expect(press(ref, "ArrowUp", { altKey: true })).toBe(true);
    expect(onMove).toHaveBeenLastCalledWith("Write", "Thesis", "Read");
    // nest under the one above (Read), out to the top level after Thesis
    press(ref, "ArrowRight", { altKey: true, shiftKey: true });
    expect(onMove).toHaveBeenLastCalledWith("Write", "Read", undefined);
    press(ref, "ArrowLeft", { altKey: true, shiftKey: true });
    expect(onMove).toHaveBeenLastCalledWith("Write", undefined, "Admin");
  });

  it("drops above, inside or below a row", () => {
    expect(placeFor(work, "Write", "before")).toEqual({ parent: "Thesis", before: "Write" });
    expect(placeFor(work, "Write", "inside")).toEqual({ parent: "Write", before: undefined });
    expect(placeFor(work, "Read", "after")).toEqual({ parent: "Thesis", before: "Write" });
    expect(placeFor(work, "Admin", "after")).toEqual({ parent: undefined, before: undefined });
  });

  it("when placing a task, offers Above / Inside / Below, never under itself", () => {
    const onPlace = vi.fn();
    render(<WorkTree work={work} placing={{ id: "Write", onPlace }} />);
    // Draft is Write's own part: no buttons there
    const draft = document.querySelector('[data-tree-id="Draft"]')!;
    expect(draft.querySelector("button[class*='border']")).toBeNull();
    const admin = document.querySelector('[data-tree-id="Admin"]')!;
    fireEvent.click([...admin.querySelectorAll("button")].find((b) => b.textContent === "Inside")!);
    expect(onPlace).toHaveBeenCalledWith("Admin", undefined);
  });
});
