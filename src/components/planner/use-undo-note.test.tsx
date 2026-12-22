import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { useUndoNote } from "./use-undo-note";

describe("the note with an Undo", () => {
  it("stays for the change it is about and goes with the next one, so its Undo never takes back something else", () => {
    const [a, b, c] = [1, 2, 3].map(() => emptyPlan("2026-12-07"));
    const { result, rerender } = renderHook(({ p }) => useUndoNote(p), { initialProps: { p: a } });
    act(() => result.current[1]("Deleted Lunch"));
    expect(result.current[0]).toBe("Deleted Lunch");
    rerender({ p: b });
    expect(result.current[0]).toBe("Deleted Lunch");
    rerender({ p: b });
    expect(result.current[0]).toBe("Deleted Lunch");
    rerender({ p: c });
    expect(result.current[0]).toBeNull();
    act(() => result.current[1]("Deleted Lab"));
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
  });
});
