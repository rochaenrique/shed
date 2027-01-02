import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlannedBlock } from "@/core/task-rows";
import { nextBlockLabel, shortBlockLabel } from "@/logic/labels";
import { WhereItEndedUp } from "./task-editor";

const TODAY = "2026-12-11";
const at = (date: string, rough?: boolean): PlannedBlock => ({ workId: "w", date, start: 600, end: 690, pinned: false, outside: false, ...(rough && { rough }) });

describe("where a far task ended up", () => {
  it("says the month's hours, and still goes to its first day", () => {
    const show = vi.fn();
    render(<WhereItEndedUp blocks={[at("2026-12-14"), at("2027-03-02", true), at("2027-03-09", true), at("2027-04-06", true)]} today={TODAY} onShowDay={show} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Mon 10:00 · 1h30", "~3h in Mar 2027", "~1h30 in Apr 2027"]);
    // the whole of it is what a screen reader says
    expect(screen.getAllByRole("button")[0].getAttribute("aria-label")).toBe("Mon Dec 14 10:00–11:30");
    fireEvent.click(screen.getByRole("button", { name: "~3h in Mar 2027" }));
    expect(show).toHaveBeenCalledWith("2027-03-02");
  });

  it("the next block's label has no day or time that far out", () => {
    expect(nextBlockLabel([at("2027-03-02", true)], TODAY)).toBe("in Mar 2027");
    expect(shortBlockLabel(at("2027-03-02", true), TODAY)).toBe("~Mar 2027");
    expect(shortBlockLabel(at("2027-03-02"), TODAY)).toBe("Mar 2");
  });
});
