import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimSelection, onClaimSelection, releaseSelection, selectionOwner } from "@/logic/selection-owner";
import { InSelection, resetSelectionSlot, SelectionTarget } from "./selection-slot";

describe("the Selection view's slot", () => {
  beforeEach(() => resetSelectionSlot());

  it("without a Selection view, a view's details stay in the view", () => {
    render(
      <div data-testid="view">
        <InSelection owner="dates">
          <p>day details</p>
        </InSelection>
      </div>,
    );
    expect(screen.getByTestId("view").textContent).toBe("day details");
  });

  it("with one, the details go there while their view owns it, and nowhere otherwise", () => {
    const show = vi.fn();
    onClaimSelection(show);
    render(
      <>
        <div data-testid="view">
          <InSelection owner="dates">
            <p>day details</p>
          </InSelection>
        </div>
        <div data-testid="selection">
          <SelectionTarget />
        </div>
      </>,
    );
    // nobody owns it yet: shown nowhere
    expect(screen.queryByText("day details")).toBeNull();
    act(() => claimSelection("dates"));
    expect(show).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("selection").textContent).toBe("day details");
    expect(screen.getByTestId("view").textContent).toBe("");
    // a task opened elsewhere takes it
    act(() => claimSelection("task"));
    expect(screen.queryByText("day details")).toBeNull();
    // releasing only clears its own
    act(() => releaseSelection("dates"));
    expect(selectionOwner()).toBe("task");
    act(() => releaseSelection("task"));
    expect(selectionOwner()).toBeNull();
  });
});
