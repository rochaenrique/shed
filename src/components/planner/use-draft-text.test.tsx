import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDraftText } from "./use-draft-text";

// A field over a "plan" value, as the outline's names are: commits go to `saved`
function Field({ initial = "Essay", onCommit }: { initial?: string; onCommit: (v: string) => void }) {
  const [plan, setPlan] = useState(initial);
  const name = useDraftText(plan, (v) => {
    if (!v.trim()) return false; // an empty name is never saved
    onCommit(v);
    setPlan(v);
  });
  return (
    <>
      <input aria-label="Name" value={name.value} onChange={name.onChange} onBlur={name.onBlur} />
      <button onClick={() => setPlan("From outside")}>outside</button>
    </>
  );
}

describe("useDraftText: typed text reaches the plan after a pause", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows each keystroke at once and commits once, after the pause", () => {
    const commit = vi.fn();
    render(<Field onCommit={commit} />);
    const input = screen.getByLabelText<HTMLInputElement>("Name");
    fireEvent.change(input, { target: { value: "Essay 2" } });
    fireEvent.change(input, { target: { value: "Essay 22" } });
    expect(input.value).toBe("Essay 22");
    expect(commit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(300));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith("Essay 22");
  });

  it("commits on blur and when the field goes away", () => {
    const commit = vi.fn();
    const { unmount } = render(<Field onCommit={commit} />);
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "A" } });
    fireEvent.blur(input);
    expect(commit).toHaveBeenLastCalledWith("A");
    fireEvent.change(input, { target: { value: "AB" } });
    unmount();
    expect(commit).toHaveBeenLastCalledWith("AB");
  });

  it("never saves an empty name, and keeps showing what was typed", () => {
    const commit = vi.fn();
    render(<Field onCommit={commit} />);
    const input = screen.getByLabelText<HTMLInputElement>("Name");
    fireEvent.change(input, { target: { value: "" } });
    act(() => void vi.advanceTimersByTime(300));
    expect(commit).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("shows outside changes (undo) at once when nothing is pending", () => {
    render(<Field onCommit={() => {}} />);
    fireEvent.click(screen.getByText("outside"));
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("From outside");
  });
});
