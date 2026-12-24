import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import { MENU_EVENT } from "@/lib/desktop-events";
import { pomodoroRun, resetPomodoroForTest } from "@/logic/pomodoro";
import { COMMANDS, runCommand, runCommandOn, takeCommandTarget } from "@/logic/commands";
import { runPomodoro } from "@/logic/pomodoro-commands";
import { setPomodoroNotify } from "@/lib/pomodoro";
import { PomodoroNotifier, PomodoroView } from "./pomodoro-view";

const D = "2027-01-11";
const plan = emptyPlan(D);
plan.work = [
  { id: "a", name: "Essay", color: "#ffffff", demand: { kind: "fixed", hours: 3 } },
  { id: "b", name: "Reading", color: "#ffffff", demand: { kind: "fixed", hours: 1 } },
];
const buckets = plan.work.map((w) => ({ id: w.id, name: w.name, label: w.name, color: w.color, mode: "fixed", demand: (w.demand as { hours: number }).hours }));
const sched = { stats: {}, buckets, days: [{ date: D, sessions: [{ bucketIndex: 0, start: 10, duration: 0.75 }, { bucketIndex: 1, start: 14, duration: 1 }] }] } as unknown as Schedule;

let log: LogEntry[] = [];
let resolved = 0;
const said: string[] = [];
/** The view with its commands carried out as the planner does. */
function App({ gone = false }: { gone?: boolean }) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  useEffect(() => {
    log = entries;
    const inputs = gone ? { ...plan, work: plan.work.slice(1) } : plan;
    const on = (e: Event) =>
      runPomodoro((e as CustomEvent<string>).detail, { inputs, sched, log: entries, record: (x) => setEntries((l) => [...l, ...x]), update: () => {}, resolve: () => void resolved++, name: (id) => plan.work.find((w) => w.id === id)!.name, target: takeCommandTarget(), show: () => {}, notify: setPomodoroNotify, editLength: () => {}, say: (t) => void said.push(t) });
    window.addEventListener(MENU_EVENT, on);
    return () => window.removeEventListener(MENU_EVENT, on);
  });
  const shown = gone ? { ...plan, work: plan.work.slice(1) } : plan;
  return (
    <>
      <PomodoroView inputs={shown} sched={gone ? ({ ...sched, buckets: [{ ...buckets[0], id: "x" }, buckets[1]] } as unknown as Schedule) : sched} log={entries} onOpenTask={() => {}} />
      <PomodoroNotifier />
      <button onClick={() => setEntries([{ id: "z", at: Date.now(), kind: "checkin", workId: "a", date: D, hours: 0.75, block: "10:00", outcome: "done" }])}>tick elsewhere</button>
      <button onClick={() => setEntries([])}>undo</button>
    </>
  );
}
/** Time gone by all at once, as with a slowed tab: nothing counted the seconds. */
const pass = (minutes: number) =>
  act(async () => {
    vi.setSystemTime(Date.now() + minutes * 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
  });
/** Seconds one by one, with the timers. */
const tick = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1000)));
const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const command = (id: string) => act(async () => runCommand(id));
const timer = () => screen.getByRole("timer").getAttribute("aria-label");

const sent: string[] = [];
let access: NotificationPermission = "granted";
const ask = vi.fn(async () => (access = "granted"));
beforeEach(() => {
  resetPomodoroForTest();
  log = [];
  resolved = 0;
  said.length = 0;
  sent.length = 0;
  access = "granted";
  ask.mockClear();
  class FakeNotification {
    static get permission() {
      return access;
    }
    static requestPermission = ask;
    constructor(title: string) {
      sent.push(title);
    }
    close() {}
  }
  vi.stubGlobal("Notification", FakeNotification);
  vi.useFakeTimers({ now: new Date(`${D}T10:00:00`) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Pomodoro view", () => {
  it("offers the block on now with its time left, and runs focus, rest and focus by the clock", async () => {
    render(<App />);
    await pass(0);
    expect(screen.getByRole("textbox", { name: /How long/ })).toHaveProperty("value", "45m");
    expect(document.body.textContent).toContain("the time left in its block, until 10:45");
    await press("Start");
    expect(timer()).toBe("Focus for Essay: 20:00 left");
    expect(document.body.textContent).toContain("Then a rest of 5m, at 10:20");
    await tick(3);
    expect(timer()).toBe("Focus for Essay: 19:57 left");
    await tick(57);
    await pass(20);
    expect(timer()).toBe("Rest for Essay: 4:00 left");
    expect(within(screen.getByRole("list", { name: "The cycle" })).getAllByRole("listitem").map((l) => l.querySelector(".sr-only")!.textContent)).toEqual(["Focus, 20m, done", "Rest, 5m, now", "Focus, 20m, to come"]);
    expect(log).toEqual([]);
  });

  it("a reload finds it where the clock says; pause, skip and stop work as buttons", async () => {
    const { unmount } = render(<App />);
    await press("Start");
    await pass(5);
    unmount();
    resetPomodoroForTest();
    await pass(5);
    render(<App />);
    expect(timer()).toBe("Focus for Essay: 10:00 left");
    await press("Pause");
    await pass(30);
    expect(timer()).toBe("Focus for Essay, paused: 10:00 left");
    await press("Resume");
    await press("Skip to rest");
    expect(timer()).toBe("Rest for Essay: 5:00 left");
    await press("Stop");
    expect(document.body.textContent).toContain("10m focused.");
  });

  it("over, it logs nothing by itself: Done logs the focused time on the block, and Undo brings the offer back", async () => {
    render(<App />);
    await press("Start");
    await pass(60);
    expect(document.body.textContent).toContain("40m focused.");
    expect(document.body.textContent).toContain("Counts as 45m");
    expect(log).toEqual([]);
    await press("Done");
    expect(log).toMatchObject([{ kind: "checkin", workId: "a", date: D, block: "10:00", hours: 0.75, outcome: "done" }]);
    expect(resolved).toBe(0);
    expect(document.body.textContent).toContain("Logged 45m on “Essay”");
    // the next block is offered, and the same time isn't
    expect(screen.queryByRole("group", { name: "Log the focused time" })).toBeNull();
    expect(screen.getByRole("region", { name: "Start a pomodoro" }).textContent).toContain("Reading");
    await press("undo");
    expect(screen.getByRole("group", { name: "Log the focused time" })).toBeTruthy();
  });

  it("stopped before the block is over: partly, the rest of the block free, today planned again", async () => {
    render(<App />);
    await press("Start");
    await pass(16);
    await press("Stop");
    await press("½ Partly");
    expect(log).toMatchObject([{ hours: 0.25, outcome: "partial", free: true }]);
    expect(resolved).toBe(1);
  });

  it("a block checked in some other way meanwhile isn't logged twice; a task gone can't be", async () => {
    const { unmount } = render(<App />);
    await press("Start");
    await pass(30);
    await press("tick elsewhere");
    expect(document.body.textContent).toContain("won't be logged again");
    await pass(30);
    expect(screen.queryByRole("group", { name: "Log the focused time" })).toBeNull();
    await command("pomodoro-done");
    expect(log).toHaveLength(1);
    expect(said.at(-1)).toMatch(/checked in already/);
    unmount();
    render(<App gone />);
    expect(document.body.textContent).toContain("“Essay” isn't in the plan any more, so its 40m can't be logged");
  });

  it("another one asked for while time isn't settled waits, and starts once it is", async () => {
    render(<App />);
    await press("Start");
    await pass(12);
    await act(async () => runCommandOn("pomodoro-start", "b"));
    expect(pomodoroRun()?.workId).toBe("a");
    expect(document.body.textContent).toContain("Start “Reading” instead? This one has 12m focused");
    await press("Keep this one");
    expect(document.body.textContent).not.toContain("instead?");
    await act(async () => runCommandOn("pomodoro-start", "b"));
    await press("Stop this one");
    expect(pomodoroRun()?.workId).toBe("a");
    await press("Done");
    expect(log).toMatchObject([{ workId: "a", hours: 0.25 }]);
    expect(pomodoroRun()).toMatchObject({ workId: "b", block: { start: 840, end: 900 } });
    // with no focus to lose, it's simply replaced
    await act(async () => runCommandOn("pomodoro-start", "a"));
    expect(pomodoroRun()?.workId).toBe("a");
  });

  it("the length and the rests change before and after starting", async () => {
    render(<App />);
    const field = () => screen.getByRole("textbox", { name: /How long/ });
    const type = async (v: string) => {
      await act(async () => {
        fireEvent.focus(field());
        fireEvent.change(field(), { target: { value: v } });
        fireEvent.keyDown(field(), { key: "Enter" });
        fireEvent.blur(field());
      });
    };
    await type("60m");
    expect(document.body.textContent).toContain("Changed from 45m");
    await press("Start");
    expect(pomodoroRun()!.periods.map((p) => p.minutes)).toEqual([30, 5, 25]);
    await pass(10);
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "All in one go" })));
    expect(timer()).toBe("Focus for Essay: 50:00 left");
    await type("30m");
    expect(timer()).toBe("Focus for Essay: 20:00 left");
  });

  it("says a short one has no rest, but not while one is on", async () => {
    vi.setSystemTime(new Date(`${D}T10:01:00`));
    render(<App />);
    expect(document.body.textContent).toContain("Under 45m there's no rest");
    await press("Start");
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "With rests" })));
    expect(document.body.textContent).toContain("Under 45m there's no rest");
    await pass(44);
    await press("Don't log it");
    expect(pomodoroRun()).toBeNull();
    vi.setSystemTime(new Date(`${D}T10:00:00`));
    await act(async () => runCommandOn("pomodoro-start", "a"));
    await pass(8);
    await press("Skip to rest");
    expect(document.body.textContent).not.toContain("Under 45m");
  });
});

describe("the notification when a period ends", () => {
  it("comes once per switch, whichever tab asks, and none in a burst after a sleep", async () => {
    render(<App />);
    await press("Start");
    const second = render(<PomodoroNotifier />);
    await pass(19.5);
    expect(sent).toEqual([]);
    await tick(31);
    expect(sent).toEqual(["Rest for 5m"]);
    await tick(5);
    expect(sent).toHaveLength(1);
    await pass(5);
    expect(sent).toEqual(["Rest for 5m", "Back to “Essay”"]);
    second.unmount();
    // asleep: the clock jumps past the end with no timer run
    vi.setSystemTime(new Date(`${D}T13:00:00`));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await pass(1);
    expect(sent).toHaveLength(2);
    expect(document.body.textContent).toContain("40m focused.");
  });

  it("is off with the switch, and the browser is asked only from a press", async () => {
    access = "default";
    render(<App />);
    await press("Start");
    await pass(1);
    expect(ask).not.toHaveBeenCalled();
    const sw = screen.getByRole("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await act(async () => void fireEvent.click(sw));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await command("pomodoro-notify-off");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await pass(30);
    expect(sent).toEqual([]);
  });
});

it("every button of the view has a command", () => {
  for (const id of ["open-pomodoro", ...["start", "now", "pause", "skip", "stop", "length", "split", "whole", "done", "partly", "discard", "keep", "notify-on", "notify-off"].map((x) => `pomodoro-${x}`)]) expect(COMMANDS.some((c) => c.id === id)).toBe(true);
});
