import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { ColorRulesPanel } from "./color-rules-panel";

function Harness() {
  const [p, setP] = useState<PlanInput>(() => ({ ...emptyPlan("2027-01-11"), colorRules: ["exam", "class", "lab"].map((match) => ({ id: match, by: "kind", match, color: "#ff0000" })) }));
  return (
    <ColorRulesPanel
      inputs={p}
      update={(fn) => {
        const d = structuredClone(p);
        setP(fn(d) ?? d);
      }}
    />
  );
}
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

it("deleting a colour rule leaves the keys on the next one, then the one before, then Add a rule", async () => {
  render(<Harness />);
  const press = async (label: string) => {
    act(() => void fireEvent.click(screen.getByLabelText(label)));
    await frame();
    return document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim();
  };
  expect(await press("Delete the rule for class")).toBe("Delete the rule for lab");
  expect(await press("Delete the rule for lab")).toBe("Delete the rule for exam");
  expect(await press("Delete the rule for exam")).toBe("Add a rule");
});
