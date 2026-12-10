import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkDuring, type WorkAmount } from "./work-during";

describe("Work during it", () => {
  beforeEach(() => localStorage.clear());

  it("picks a share from the popover, then offers it as one press next time (not as the default)", async () => {
    const picked: WorkAmount[] = [];
    const { unmount } = render(<WorkDuring eventId="lunch" title="Lunch" freed={false} onPick={(a) => picked.push(a)} />);
    expect(screen.queryByText(/during Lunch$/)).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Work during it" })));
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "50%" })));
    expect(picked).toEqual([{ share: 0.5 }]);
    unmount();
    // the next day: the popover still starts empty, and "50% during Lunch" is one press
    const again = vi.fn();
    render(<WorkDuring eventId="lunch" title="Lunch" freed={false} onPick={again} />);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "50% during Lunch" })));
    expect(again).toHaveBeenCalledWith({ share: 0.5 });
  });

  it("takes a length instead", async () => {
    const onPick = vi.fn();
    render(<WorkDuring eventId="so" title="SO" freed={false} onPick={onPick} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Work during it" })));
    const field = await screen.findByLabelText("Minutes of work during SO");
    act(() => {
      fireEvent.change(field, { target: { value: "45m" } });
      fireEvent.blur(field);
    });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Set" })));
    expect(onPick).toHaveBeenCalledWith({ minutes: 45 });
  });
});
