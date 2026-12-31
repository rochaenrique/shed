import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { MENU_EVENT } from "@/lib/desktop-events";
import { availableCommands } from "@/logic/commands";
import { DesktopBridge } from "./desktop-bridge";

// the shell: the files beside the plans, and what it tells the page
const files = new Map<string, string>();
const listeners = new Map<string, Set<(e: { payload: unknown }) => void>>();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a?: { name: string; text: string }) => {
    if (cmd === "store_read") return files.get(a!.name) ?? null;
    if (cmd === "store_write") return void files.set(a!.name, a!.text);
    return cmd === "solver_info" ? { available: false } : cmd === "set_hotkeys" ? [] : null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, fn: (e: { payload: unknown }) => void) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)!.add(fn);
    return () => void listeners.get(name)!.delete(fn);
  },
  emitTo: async () => {},
}));
vi.mock("@tauri-apps/plugin-autostart", () => ({ isEnabled: async () => false }));

const tauri = window as { __TAURI_INTERNALS__?: unknown };
beforeEach(() => void (tauri.__TAURI_INTERNALS__ = {}));
afterEach(() => {
  delete tauri.__TAURI_INTERNALS__;
  files.clear();
});
const saved = () => JSON.parse(files.get("assistants.json") ?? "null");
const bridge = () => render(<DesktopBridge inputs={emptyPlan("2026-12-21")} sched={null} log={[]} update={() => {}} record={() => {}} resolve={() => {}} onReveal={() => {}} />);
const run = (id: string) => act(async () => void window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: id })));
const sw = (name: string) => screen.findByRole("switch", { name });
const on = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";

describe("Desktop settings: Assistants", () => {
  it("asks first until allowed, and read only keeps what was allowed for later", async () => {
    bridge();
    await run("settings");
    const free = await sw("Assistants change the plan without asking");
    const readOnly = await sw("Assistants can only read");
    await waitFor(() => expect(readOnly.hasAttribute("disabled") || readOnly.hasAttribute("data-disabled")).toBe(false));
    expect([on(free), on(readOnly)]).toEqual([false, false]);
    screen.getByText(/The first change asks you/);
    await act(async () => void fireEvent.click(free));
    await waitFor(() => expect(saved()).toEqual({ allowed: true, readOnly: false }));
    await act(async () => void fireEvent.click(readOnly));
    await waitFor(() => expect(saved()).toEqual({ allowed: true, readOnly: true }));
    screen.getByText(/change nothing/);
  });

  it("follows a yes given to an assistant while it's open", async () => {
    bridge();
    await run("settings");
    const free = await sw("Assistants change the plan without asking");
    await screen.findByText(/The first change asks you/);
    files.set("assistants.json", JSON.stringify({ allowed: true, readOnly: false }));
    await act(async () => listeners.get("store-changed")?.forEach((f) => f({ payload: "assistants.json" })));
    await waitFor(() => expect(on(free)).toBe(true));
  });

  it("each switch has a command, in the desktop app only", async () => {
    bridge();
    await run("assistants-read-only");
    await waitFor(() => expect(saved()).toEqual({ allowed: false, readOnly: true }));
    expect(on(await sw("Assistants can only read"))).toBe(true);
    await run("assistants-read-only");
    await run("assistants-allow");
    await waitFor(() => expect(saved()).toEqual({ allowed: true, readOnly: false }));
    await waitFor(async () => expect(on(await sw("Assistants change the plan without asking"))).toBe(true));
    const ids = () => availableCommands().map((c) => c.id).filter((x) => x.startsWith("assistants-"));
    expect(ids()).toEqual(["assistants-allow", "assistants-read-only"]);
    delete tauri.__TAURI_INTERNALS__;
    expect(ids()).toEqual([]);
  });
});
