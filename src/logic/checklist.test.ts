import { expect, it } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { dayChecklist, toggleNudge, toggleReminder } from "./checklist";
import { renameReminder, setReminderDays, setReminderMinutes } from "./reminder-edits";

/** what was ticked is of the day the entry was written, so the day here is the real one */
const now = new Date();
const TODAY = now.toLocaleDateString("sv");
const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, 12).toLocaleDateString("sv");
const plan = (): PlanInput => ({
  ...emptyPlan(TODAY),
  work: [{ id: "floss", name: "Floss", color: "#888", demand: { kind: "fixed", hours: 0 }, reminder: {}, start: TODAY, repeat: { every: 1 } }],
  markers: [{ id: "m", title: "Essay", date: day(3), kind: "deadline" }, { id: "far", title: "Trip", date: day(4), kind: "deadline" }] as PlanInput["markers"],
  reminders: [{ id: "r", on: "m", offsets: [3] }],
});

it("markers of the next three days, nudges and reminders; ticked ones stay, as ticked", () => {
  const p = plan();
  let log: LogEntry[] = [];
  const list = () => dayChecklist(p, log, TODAY);
  expect(list().markers.map((m) => m.id)).toEqual(["m"]);
  expect([list().nudges.map((n) => n.on), list().reminders.map((r) => r.ticked), list().done]).toEqual([[false], [false], 0]);
  log = [...log, ...toggleNudge(log, list().nudges[0]), ...toggleReminder(log, p.work[0], TODAY)];
  expect([list().nudges.map((n) => n.on), list().reminders.map((r) => r.ticked), list().done]).toEqual([[true], [true], 2]);
  log = [...log, ...toggleNudge(log, list().nudges[0])];
  expect([list().nudges.map((n) => n.on), list().done]).toEqual([[false], 1]);
});

it("a reminder edited in its row", () => {
  const p = plan();
  renameReminder(p, "floss", "Floss well");
  setReminderMinutes(p, "floss", 4.6);
  setReminderDays(p, "floss", [0, 2]);
  expect(p.work[0]).toMatchObject({ name: "Floss well", reminder: { minutes: 5 }, repeat: { every: 7, weekdays: [0, 2] } });
  setReminderMinutes(p, "floss", 0);
  expect(p.work[0].reminder).toEqual({});
  expect(() => renameReminder(p, "gone", "x")).not.toThrow();
});
