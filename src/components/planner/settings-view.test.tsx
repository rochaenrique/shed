import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import type { PlanInput } from "@/core/schema";
import { MENU_EVENT } from "@/lib/desktop-events";
import { COMMANDS } from "@/logic/commands";
import { askSetting, findSettings, SETTINGS, settingsIn } from "@/logic/settings";
import { DesktopBridge } from "./desktop-bridge";
import { SettingsView } from "./settings-view";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => (cmd === "solver_info" ? { available: false } : cmd === "set_hotkeys" ? [] : null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emitTo: async () => {} }));
vi.mock("@tauri-apps/plugin-autostart", () => ({ isEnabled: async () => false }));

const tauri = window as { __TAURI_INTERNALS__?: unknown };
const inDesktop = () => void (tauri.__TAURI_INTERNALS__ = {});
beforeEach(() => void (Element.prototype.scrollIntoView = () => {}));
afterEach(() => {
  cleanup();
  delete tauri.__TAURI_INTERNALS__;
});

let plan: PlanInput;
const show = () => {
  plan = emptyPlan("2026-12-21");
  return render(<SettingsView inputs={plan} update={(m) => m(plan)} planId="p" onAskedRolling={() => {}} />);
};
async function openDialog() {
  inDesktop();
  render(<DesktopBridge inputs={emptyPlan("2026-12-21")} sched={null} log={[]} update={() => {}} record={() => {}} resolve={() => {}} onReveal={() => {}} />);
  await act(async () => void window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: "settings" })));
  await screen.findByRole("dialog", { name: "Desktop settings" });
  // start at login and what assistants may do are read first
  await waitFor(() => expect(document.querySelectorAll("[data-disabled]")).toHaveLength(0));
}
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-setting]")];
const shownIds = () => [...new Set(rows().map((r) => r.dataset.setting!))];
const box = (): HTMLElement => screen.getByLabelText("Find a setting");
const search = (v: string) => fireEvent.change(box(), { target: { value: v } });
const goTo = (where: "settings" | "desktop", id: string) => act(async () => (askSetting(where, id), await new Promise((r) => setTimeout(r, 0))));
/** controls that aren't in any setting of the list */
const strays = (known: Set<string>) =>
  [...document.querySelectorAll('input:not([aria-hidden="true"]), select, textarea, [role="switch"], [role="slider"]')]
    .filter((x) => x !== box() && !known.has(x.closest<HTMLElement>("[data-setting]")?.dataset.setting ?? ""))
    .map((x) => x.getAttribute("aria-label") ?? x.outerHTML.slice(0, 120));

describe.each(["settings", "desktop"] as const)("%s: every setting, and only those of the list", (where) => {
  const open = async () => {
    if (where === "desktop") return openDialog();
    inDesktop();
    show();
  };
  const listed = settingsIn(where).map((s) => s.id);

  it("shows each one in the list, and every control is in one", async () => {
    await open();
    expect(shownIds().sort()).toEqual([...listed].sort());
    expect(strays(new Set(listed))).toEqual([]);
  });

  it("goes to each with the keys on it, also with something else searched", async () => {
    await open();
    search("zzz");
    expect(rows()).toHaveLength(0);
    for (const id of listed) {
      await goTo(where, id);
      const at = document.activeElement?.closest<HTMLElement>("[data-setting]");
      expect([at?.dataset.setting, at?.className.includes("ring-2")]).toEqual([id, true]);
    }
  }, 20_000);

  it("is found by its own name", async () => {
    await open();
    for (const s of settingsIn(where)) {
      search(s.name);
      expect(shownIds(), s.name).toContain(s.id);
    }
  });
});

describe("the search of Settings", () => {
  it("narrows as you type, also by other words; Down goes to the first, Esc empties it", () => {
    show();
    search("garage");
    expect(shownIds()).toEqual(["animation-focus", "animation-pomodoro", "animation-moves", "animation-corner"]);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(document.activeElement?.closest<HTMLElement>("[data-setting]")?.dataset.setting).toBe("animation-focus");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect((box() as HTMLInputElement).value).toBe("");
    search("qqqq");
    screen.getByText("No setting matches.");
  });

  it("in the desktop app, offers its settings that match; in a browser there are none", () => {
    show();
    search("assistants");
    expect(screen.queryByRole("group", { name: "In Desktop settings" })).toBeNull();
    expect(findSettings("start at login")).toEqual([]);
    cleanup();
    inDesktop();
    show();
    search("assistants");
    const sent: string[] = [];
    const on = (e: Event) => sent.push((e as CustomEvent<string>).detail);
    window.addEventListener(MENU_EVENT, on);
    fireEvent.click(screen.getByRole("button", { name: "Assistants can only read" }));
    window.removeEventListener(MENU_EVENT, on);
    expect(sent).toEqual(["setting-assistants-read-only"]);
  });

  it("changes the plan's own", () => {
    show();
    fireEvent.change(screen.getByRole("combobox", { name: "Usual kind of day" }), { target: { value: "list" } });
    fireEvent.click(screen.getByRole("switch", { name: "Keep me to my hours" }));
    expect([plan.dayKind, plan.keepHours]).toEqual(["list", true]);
  });
});

it("has one of each id, and those with a place of their own name a command", () => {
  expect(new Set(SETTINGS.map((s) => s.id)).size).toBe(SETTINGS.length);
  const ids = new Set(COMMANDS.map((c) => c.id));
  expect(SETTINGS.filter((s) => s.go && !ids.has(s.go)).map((s) => s.go)).toEqual([]);
});
