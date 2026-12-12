import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { emptyGrid } from "@/core/week-grid";
import { WeekGridDialog } from "./week-grid-dialog";

describe("the typical week's calendar by keys (the grid keys)", () => {
  it("one Tab stop: arrows move, Shift+arrows stretch, Space paints with the brush", () => {
    const onApply = vi.fn();
    render(<WeekGridDialog open onOpenChange={() => {}} initial={emptyGrid()} onApply={onApply} />);
    const grid = screen.getByRole("grid", { name: "Typical week calendar" });
    const key = (k: string, shiftKey = false) => act(() => void fireEvent.keyDown(grid, { key: k, code: k, shiftKey }));
    act(() => grid.focus());
    // from Mon 09:00: Tue, then two more half hours and Wednesday too
    key("ArrowRight");
    key("ArrowDown", true);
    key("ArrowDown", true);
    key("ArrowRight", true);
    key(" ");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Apply" })));
    const g = onApply.mock.calls[0][0] as string[];
    const on = (d: number) => [...g[d]].flatMap((c, i) => (c === "1" ? [i] : []));
    expect([on(0), on(1), on(2), on(3)]).toEqual([[], [18, 19, 20], [18, 19, 20], []]);
  });
});
