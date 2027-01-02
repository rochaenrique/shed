import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it } from "vitest";
import { closeApp, disk, loadApp, openApp, pass, run } from "@/test/app";
import { dayFile } from "@/test/day-plan";

beforeAll(loadApp, 30_000);
afterEach(closeApp);

const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:a", "SUMMARY:Call", "DTSTART:20261211T150000", "DTEND:20261211T153000", "END:VEVENT", "BEGIN:VEVENT", "UID:b", "SUMMARY:Lost", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
const plan = () => disk.file!.tree.nodes[disk.file!.tree.head].inputs;
const drop = async (name: string, text: string) => {
  const e = new Event("drop", { bubbles: true, cancelable: true });
  Object.assign(e, { dataTransfer: { types: ["Files"], files: [{ name, type: "", text: async () => text }] } });
  act(() => void window.dispatchEvent(e));
  await pass(300);
  return e;
};

it("a dropped calendar is shown first, with what wasn't read, and added as one step", async () => {
  await openApp(dayFile());
  const before = plan();
  await drop("term.ics", ics);
  const dialog = within(screen.getByRole("dialog", { name: "Import a calendar" }));
  const row = dialog.getByRole("checkbox", { name: /^Call, Fri Dec 11 15:00/ });
  expect(dialog.getByText("Lost").parentElement!.textContent).toMatch(/^Lost: /);
  expect(plan()).toEqual(before);
  fireEvent.click(row);
  expect(dialog.getByRole("button", { name: "Nothing picked" })).toHaveProperty("disabled", true);
  fireEvent.click(row);
  fireEvent.click(dialog.getByRole("button", { name: "Add 1 event" }));
  await pass(1500);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(plan().events.at(-1)).toMatchObject({ title: "Call", date: "2026-12-11" });
  await run("undo-plan");
  expect(plan().events).toEqual(before.events);
}, 15_000);

it("another file dropped leaves the app where it is, and a broken one says so", async () => {
  await openApp(dayFile());
  expect((await drop("photo.png", "")).defaultPrevented).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  await drop("term.ics", "nothing of a calendar");
  expect(screen.getByRole("alert").textContent).toMatch(/^term\.ics: /);
}, 15_000);
