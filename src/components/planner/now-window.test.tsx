import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import type { LogEntry } from "@/core/log";
import { schedule } from "@/core/schedule";
import { createNodeSolver } from "@/core/solver-node";
import { newTimer } from "@/core/timer";
import { MENU_EVENT } from "@/lib/desktop-events";
import { pomodoroRun, setPomodoroRun } from "@/logic/pomodoro";
import { numberDay, numberLeft, smallWindow, smallWindowSee, tellWhenOver } from "@/logic/switches";
import { NowOnWatch } from "./now-on-watch";
import { NowWindow } from "./now-window";

// both windows on one page, with the shell between them
const listeners = new Map<string, Set<(e: { payload: unknown }) => void>>();
const calls: { cmd: string; a?: { show?: boolean } }[] = [];
const sent: { title: string; body: string }[] = [];
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string, a?: { show?: boolean }) => void calls.push({ cmd, a }) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, fn: (e: { payload: unknown }) => void) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)!.add(fn);
    return () => void listeners.get(name)!.delete(fn);
  },
  emitTo: async (_: string, name: string, payload: unknown) => void act(() => listeners.get(name)?.forEach((f) => f({ payload }))),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onMoved: async () => () => {}, startDragging: async () => {} }) }));
vi.mock("@tauri-apps/plugin-notification", () => ({ isPermissionGranted: async () => true, sendNotification: (n: { title: string; body: string }) => void sent.push(n) }));

const logged: LogEntry[] = [];
const D = "2026-12-07";
const tauri = window as { __TAURI_INTERNALS__?: unknown };
const menu: string[] = [];
const hear = (e: Event) => void menu.push((e as CustomEvent<string>).detail);
beforeEach(() => {
  // its usual size: another shows other things (small-window.ts)
  Object.assign(window, { innerWidth: 312, innerHeight: 84 });
  tauri.__TAURI_INTERNALS__ = {};
  window.addEventListener(MENU_EVENT, hear);
});
afterEach(() => {
  cleanup();
  setPomodoroRun(null);
  smallWindow.set(true);
  numberLeft.set(true);
  numberDay.set(false);
  tellWhenOver.set(true);
  localStorage.clear();
  window.removeEventListener(MENU_EVENT, hear);
  delete tauri.__TAURI_INTERNALS__;
  for (const l of [calls, sent, menu, logged]) l.length = 0;
  vi.useRealTimers();
});
const shown = () => calls.filter((c) => c.cmd === "show_small_window").at(-1)?.a?.show;

async function both(minutesAgo: number) {
  vi.useFakeTimers({ now: new Date(`${D}T12:00:00`), toFake: ["Date"] });
  const inputs: PlanInput = emptyPlan(D);
  inputs.dayKinds = [{ id: "k", from: D, to: D, kind: "list", hours: 2 }];
  inputs.work = [
    { id: "a", name: "Essay", color: "#ff0000", demand: { kind: "fixed", hours: 1 }, deadline: D },
    { id: "b", name: "Slides", color: "#00ff00", demand: { kind: "fixed", hours: 1 }, deadline: D },
  ];
  const sched = await schedule(structuredClone(inputs), createNodeSolver(), [], { now: { date: D, minute: 600 } });
  setPomodoroRun(newTimer({ id: "r", ids: ["a"], names: { a: "Essay", b: "Slides" }, style: "open", date: D, minute: 660, now: Date.now() - minutesAgo * 60_000 }));
  render(
    <>
      <NowOnWatch inputs={inputs} sched={sched} log={[]} record={(e) => void logged.push(...e)} update={() => {}} resolve={() => {}} onOpen={() => {}} />
      <NowWindow />
    </>,
  );
  await waitFor(() => screen.getByRole("timer"));
}
const press = (name: string) => act(async () => screen.getByRole("button", { name }).click());

it("opens with the timer, shows its time and what's left, and hands its presses to the main window", async () => {
  await both(20);
  expect(shown()).toBe(true);
  expect(screen.getByRole("timer").textContent).toBe("40:00");
  screen.getByText("20m worked · 1h40 left of the day");
  // when it ends, on hover
  expect(screen.getByRole("button", { name: "40:00" }).title).toMatch(/^Ends at 12:40 · Press for/);
  // the number turns into the time worked, and stays so
  await press("40:00");
  expect(screen.getByRole("timer").textContent).toBe("20:00");
  screen.getByText("40m left today · 1h40 left of the day");
  expect(numberLeft.on()).toBe(false);
  await press("Pause");
  await press("Stop");
  expect(menu).toEqual(["pomodoro-pause", "pomodoro-stop"]);
  // Done ticks it, as in Today: its last part, so the task
  await press("Done: Essay");
  expect(logged).toMatchObject([{ kind: "done", workId: "a" }]);
  expect(sent).toEqual([]);
});

it("is as see-through as set, its text never, and nothing in it scrolls", async () => {
  await both(20);
  const card = () => screen.getByRole("main").getAttribute("style");
  expect(card()).toContain("75%");
  act(() => smallWindowSee.set(500));
  expect(card()).toContain("30%");
  const wheel = new WheelEvent("wheel", { deltaX: 5, deltaY: 40, bubbles: true, cancelable: true });
  screen.getByRole("main").dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
});

it("is put away until something else is on, and its switch keeps it closed", async () => {
  await both(20);
  await press("Hide until something else is on");
  await waitFor(() => expect(shown()).toBe(false));
  act(() => setPomodoroRun({ ...pomodoroRun()!, id: "another" }));
  await waitFor(() => expect(shown()).toBe(true));
  act(() => smallWindow.set(false));
  await waitFor(() => expect(shown()).toBe(false));
});

it("a task whose time is used up is told once; switched off, not at all", async () => {
  await both(60);
  await waitFor(() => expect(sent.map((n) => n.title)).toEqual(["Time's up for today: Essay"]));
  act(() => setPomodoroRun({ ...pomodoroRun()! }));
  await act(async () => {});
  expect(sent).toHaveLength(1);
  cleanup();
  sent.length = 0;
  localStorage.clear();
  tellWhenOver.set(false);
  await both(60);
  await act(async () => {});
  expect(sent).toEqual([]);
});

it("its button for a wrong time opens the form in the app", async () => {
  await both(20);
  await press("Set the time right");
  expect(menu).toEqual(["timer-fix"]);
  expect(calls.map((c) => c.cmd)).toContain("show_main");
});
