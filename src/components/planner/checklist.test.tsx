// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { addDays, todayISO } from "@/core/dates";
import type { LogEntry } from "@/core/log";
import { PlanInputSchema } from "@/core/schema";
import { setCompletedReminders } from "@/lib/completed-reminders";
import { Checklist } from "./checklist";

const TODAY = todayISO();
const reminder = (id: string) => ({ id, name: id, color: "#888", demand: { kind: "fixed", hours: 0 }, reminder: {}, start: TODAY, repeat: { every: 1 } });
const inputs = PlanInputSchema.parse({
  horizon: { start: TODAY, end: addDays(TODAY, 20) },
  capacity: { weekday: [8, 8, 8, 8, 8, 8, 8], overrides: {} },
  schemaVersion: 3,
  name: "Test",
  modifiers: {},
  work: [reminder("Floss"), reminder("Mail"), reminder("Water")],
  markers: [{ id: "m", title: "Essay", date: addDays(TODAY, 5), kind: "deadline" }],
  reminders: [{ id: "r", on: "m", offsets: [5] }],
});

function Harness() {
  const [log, setLog] = useState<LogEntry[]>([]);
  return <Checklist date={TODAY} inputs={inputs} log={log} record={(es) => setLog((l) => [...l, ...es])} />;
}
const names = () => screen.queryAllByRole("checkbox").map((b) => b.getAttribute("aria-label")!.replace(/ in 5 days.*/, ""));

beforeEach(() => setCompletedReminders(false));
afterEach(cleanup);

it("a ticked reminder leaves the list; Show completed puts it at the end, where it can be unticked", async () => {
  render(<Harness />);
  expect(names()).toEqual(["Tick: Essay", "Tick: Floss", "Tick: Mail", "Tick: Water"]);
  const toggle = screen.getByRole("switch", { name: "Show completed reminders" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");

  screen.getByRole("checkbox", { name: "Tick: Floss" }).focus();
  fireEvent.click(screen.getByRole("checkbox", { name: "Tick: Floss" }));
  expect(names()).toEqual(["Tick: Essay", "Tick: Mail", "Tick: Water"]);
  // the keyboard goes on with the row now in its place
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Tick: Mail"));
  // a deadline's nudge goes by the same rule
  fireEvent.click(screen.getByRole("checkbox", { name: /Tick: Essay/ }));
  expect(names()).toEqual(["Tick: Mail", "Tick: Water"]);

  fireEvent.click(toggle);
  expect(names()).toEqual(["Tick: Mail", "Tick: Water", "Untick: Essay", "Untick: Floss"]);
  fireEvent.click(screen.getByRole("checkbox", { name: "Untick: Floss" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Untick: Essay/ }));
  expect(names()).toEqual(["Tick: Essay", "Tick: Floss", "Tick: Mail", "Tick: Water"]);
});

it("with everything ticked, the toggle stays to bring them back", () => {
  render(<Harness />);
  while (screen.queryAllByRole("checkbox").length) fireEvent.click(screen.getAllByRole("checkbox")[0]);
  fireEvent.click(screen.getByRole("switch", { name: "Show completed reminders" }));
  expect(names()).toHaveLength(4);
});
