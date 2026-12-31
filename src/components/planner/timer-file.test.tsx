import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newTimer } from "@/core/timer";
import { shareTimer } from "@/lib/timer-file";
import { pomodoroRun, setPomodoroRun } from "@/logic/pomodoro";
import { parseTimerFile, RUN_KEY } from "@/logic/timer-file";

// the desktop's shell with one file, which an assistant may write too
let file: string | null = null;
let changed: ((e: { payload: string }) => void) | null = null;
const writes: string[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a: { name: string; text: string }) => {
    if (cmd === "store_read") return file;
    if (cmd === "store_write") writes.push((file = a.text));
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, f: (e: { payload: string }) => void) => ((changed = f), () => void (changed = null)) }));

const tauri = window as { __TAURI_INTERNALS__?: unknown };
const run = (id: string) => newTimer({ id, ids: ["a"], names: { a: "Essay" }, style: "open", date: "2026-12-07", minute: 540, now: 1000 });
const text = (id: string | null) => JSON.stringify(id ? { [RUN_KEY]: JSON.stringify(run(id)) } : {});
const inFile = () => JSON.parse(parseTimerFile(file)![RUN_KEY] ?? "null")?.id ?? null;
let stop = () => {};
beforeEach(() => void (tauri.__TAURI_INTERNALS__ = {}));
afterEach(() => {
  stop();
  setPomodoroRun(null);
  localStorage.clear();
  file = null;
  writes.length = 0;
  delete tauri.__TAURI_INTERNALS__;
});
const settled = () => vi.waitFor(() => expect(changed).not.toBeNull()).then(() => new Promise((r) => setTimeout(r, 20)));

it("what the timer is goes to the file, and what an assistant did there comes back", async () => {
  setPomodoroRun(run("mine"));
  stop = shareTimer();
  await settled();
  expect(inFile()).toBe("mine");
  // stopped by an assistant
  file = text(null);
  changed!({ payload: "timer.json" });
  await vi.waitFor(() => expect(pomodoroRun()).toBeNull());
  // started by one
  const n = writes.length;
  file = text("theirs");
  changed!({ payload: "timer.json" });
  await vi.waitFor(() => expect(pomodoroRun()?.id).toBe("theirs"));
  // (what was read isn't written back)
  expect(writes.slice(n).every((w) => JSON.parse(w)[RUN_KEY] === JSON.parse(file!)[RUN_KEY])).toBe(true);
  setPomodoroRun(null);
  expect(inFile()).toBeNull();
});

it("one started while the app was closed is there when it opens", async () => {
  file = text("closed");
  stop = shareTimer();
  await settled();
  expect(pomodoroRun()?.id).toBe("closed");
});
