import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import { QuickCapture } from "./quick-capture";

const show = (text: string) => render(<QuickCapture inputs={emptyPlan("2026-12-21")} sched={null} log={[]} update={() => {}} today="2026-12-21" nowMinute={600} text={text} onText={() => {}} initialExtra={{ hours: 16 }} bare />);

describe("add a task, pre-filled from a similar one", () => {
  it("takes what the line says over the pre-filled length", () => {
    show("Flashcards 2h");
    expect(screen.getByLabelText("Understood").textContent).toContain("takes 2h");
  });
  it("fills the length the line leaves out", () => {
    show("Flashcards");
    expect(screen.getByLabelText("Understood").textContent).toContain("takes 16h");
  });
});
