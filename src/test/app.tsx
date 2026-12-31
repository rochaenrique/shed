import { act, cleanup, render } from "@testing-library/react";
import { vi } from "vitest";
import type { LogEntry } from "@/core/log";
import type { PlanFile } from "@/core/plan-file";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";

/**
 * The whole app for tests, as it runs in the browser except for three things: plans are kept in memory, the engine
 * plans at once without the solver, and the clock and chance are fixed. docs/app-layer-plan.md, step 0.
 *
 * `vi.doMock` works on what is imported after it: import nothing of the planner at the top of a test that uses this.
 */
export const NOW = "2026-12-09T10:05:00";

/** What the app did that isn't in the plan or on the device: a file asked for, one handed over, the clipboard, a page opened. */
export const outsideCalls: string[] = [];
/** The storage: `file` is the plan as last saved, `change` is another program writing it. */
export const disk = { file: null as PlanFile | null, saves: 0, change: (() => {}) as (f: PlanFile) => void };

const planner = () => import("@/components/planner/planner");
let app: { Planner: Awaited<ReturnType<typeof planner>>["Planner"]; reset: () => void; send: (id: string) => void; pick: (workId: string, b?: { date: string; start: number; end: number }) => void; state: () => Record<string, unknown> };

export async function loadApp() {
  // the same moment on every computer: some ids and times are kept as milliseconds
  process.env.TZ = "UTC";
  vi.doMock("@/lib/plan-store", async (original) => ({
    ...(await original<object>()),
    getPlanStore: async () => ({
      kind: "browser",
      load: async () => disk.file,
      save: async (f: PlanFile) => ((disk.file = f), disk.saves++, null),
      watch: async (_: string, on: (f: PlanFile) => void) => ((disk.change = on), () => {}),
    }),
  }));
  const { scheduleStaged } = await import("@/core/schedule");
  const never = () => new Promise<never>(() => {});
  vi.doMock("@/lib/engine-client", async (original) => ({
    ...(await original<object>()),
    createEngine: () => ({
      cached: () => undefined,
      run: async (r: { inputs: PlanInput; log: LogEntry[]; now?: never; coarse?: never }): Promise<Schedule> => (await scheduleStaged(r.inputs, never as never, r.log, { now: r.now, coarse: r.coarse })).first,
      dispose() {},
      takeProf: () => ({}),
    }),
  }));
  vi.doMock("@/lib/free-client", () => ({ createFreeChecker: () => ({ run: async () => null, dispose() {} }) }));
  vi.doMock("@/lib/graph-layout", async (original) => ({ ...(await original<object>()), layoutGraph: never }));
  const [{ Planner }, layouts, slot, pomodoro, selection, marks, commands, dock, owner, garage, split] = await Promise.all([
    planner(),
    import("@/logic/layouts"),
    import("@/components/planner/selection-slot"),
    import("@/logic/pomodoro"),
    import("@/logic/selection"),
    import("@/logic/marks"),
    import("@/logic/commands"),
    import("@/logic/dock"),
    import("@/logic/selection-owner"),
    import("@/logic/garage-view"),
    import("@/logic/steps-split"),
  ]);
  app = {
    Planner,
    send: commands.runCommand,
    pick: (workId, b) => (selection.selectTask(workId), b && marks.noteBlock({ workId, ...b }, true)),
    reset: () => {
      layouts.resetLayoutsForTest();
      slot.resetSelectionSlot();
      pomodoro.resetPomodoroForTest();
      selection.selectTask(null);
      selection.pickRow("");
      marks.setMarks(null);
      marks.leaveBlock("");
      garage.closeGarageView();
      split.splitDialog.open(null);
      split.timesOpen.set(false);
      commands.takeCommandTarget();
    },
    state: () => ({
      selection: { tasks: selection.selectedTasks(), row: selection.pickedRow(), marks: marks.markTarget(), block: marks.pickedBlock(), panel: owner.selectionOwner(), range: owner.selectionOwner("range") },
      // (not its number, which counts from the first test)
      garage: garage.garageView() ? { project: garage.garageView()!.project, asked: garage.garageView()!.asked?.what ?? null } : undefined,
      layout: { now: layouts.currentLayoutId(), all: layouts.layoutList().map((l) => `${l.id} “${l.name}”`), root: dock.panels(layouts.currentLayout().root).map((p) => `${p.id === dock.focused(layouts.currentLayout()).id ? "*" : ""}${p.tabs.map((v) => (v === p.active ? `[${v}]` : v)).join(" ")}`) },
    }),
  };
}

/** A repeatable Math.random (ids are made with it). */
function chance(seed = 1) {
  let s = seed;
  return () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
}

/** Lets `ms` pass, a piece at a time, with everything it causes drawn. */
export async function pass(ms: number, piece = 100) {
  for (let left = ms; left > 0; left -= piece) await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(piece, left))));
}

export async function openApp(file: PlanFile, device: Record<string, string> = {}) {
  vi.useFakeTimers({ now: new Date(NOW) });
  const random = chance();
  vi.spyOn(Math, "random").mockImplementation(random);
  let n = 0;
  vi.stubGlobal("crypto", { randomUUID: () => `id-${++n}`, subtle: {}, getRandomValues: <T,>(a: T) => a });
  vi.stubGlobal("indexedDB", { open: () => ({}) });
  Element.prototype.animate ??= (() => ({})) as never;
  // jsdom lays nothing out: every element counts as shown, but what is `hidden`
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  });
  localStorage.clear();
  localStorage.setItem("shed.tutorialPrompt", "dismissed");
  for (const [k, v] of Object.entries(device)) localStorage.setItem(k, v);
  outsideCalls.length = 0;
  const click = HTMLElement.prototype.click;
  vi.spyOn(HTMLElement.prototype, "click").mockImplementation(function (this: HTMLElement) {
    if (this instanceof HTMLInputElement && this.type === "file") outsideCalls.push(`asks for a file (${this.accept})`);
    else if (this instanceof HTMLAnchorElement && this.download) outsideCalls.push(`saves ${this.download}`);
    else click.call(this);
  });
  vi.stubGlobal("open", (url: string) => void outsideCalls.push(`opens ${url}`));
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void outsideCalls.push(`copies ${t.length} characters`) } });
  document.execCommand = (c: string) => (outsideCalls.push(`text ${c}`), true);
  disk.file = file;
  disk.saves = 0;
  app.reset();
  await act(async () => void render(<app.Planner />));
  await pass(700);
}
export function closeApp() {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
/** Picks a task as a click on it does, or on one of its blocks. */
export async function pick(workId: string, b?: { date: string; start: number; end: number }) {
  await act(async () => app.pick(workId, b));
  await pass(100);
}
export async function run(id: string, ms = 1500) {
  await act(async () => app.send(id));
  await pass(ms);
}

const words = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
const named = (el: Element) => `${el.getAttribute("role") ?? el.tagName.toLowerCase()} “${words(el.getAttribute("aria-label") ?? (el.getAttribute("aria-labelledby") ? document.getElementById(el.getAttribute("aria-labelledby")!)?.textContent : null) ?? el.getAttribute("title") ?? el.getAttribute("placeholder") ?? el.textContent)}”`;

/** (Written for the first time by whatever touches a layout: that alone is no change.) */
const KEPT = "app.layout.kept";
/** Everything a command can change, as path → value lines. */
export function snapshot(): Map<string, string> {
  const out = new Map<string, string>();
  const put = (path: string, v: unknown): void => {
    if (v === undefined) return;
    if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && "id" in x)) {
      out.set(`${path} (order)`, v.map((x) => x.id).join(" "));
      for (const x of v) put(`${path}.${x.id}`, x);
    } else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) put(`${path}.${k}`, x);
    else out.set(path, JSON.stringify(v));
  };
  const f = disk.file!;
  put("plan", f.tree.nodes[f.tree.head].inputs);
  put("versions", { branch: f.tree.currentBranch, branches: Object.keys(f.tree.branches), count: Object.keys(f.tree.nodes).length });
  // (when an entry was made depends on the time zone of the machine)
  put("log", f.log.map((e) => ({ ...e, at: undefined })));
  put("app", app.state());
  // (the layouts are above, shorter; the sum is for what else is kept of them)
  if (localStorage.getItem("shed.layouts")) out.set(KEPT, `sum ${sum(localStorage.getItem("shed.layouts")!)}`);
  for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i) !== "shed.layouts") out.set(`device.${localStorage.key(i)}`, localStorage.getItem(localStorage.key(i)!)!);
  put("shows.dialogs", [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter((d) => !d.closest("[hidden]")).map(named));
  put("shows.said", [...document.querySelectorAll('[role="status"], [role="alert"]')].map((e) => words(e.textContent)).filter(Boolean));
  put("shows.focus", document.activeElement === document.body ? "nothing" : named(document.activeElement!));
  put("shows.typing", [...document.querySelectorAll("[data-panel] textarea, input[data-work-name]")].filter((e) => !e.closest("[hidden]")).map(named));
  put("shows.headings", [...document.querySelectorAll("[data-panel] h2, [data-panel] h3")].filter((e) => !e.closest("[hidden]")).map((e) => words(e.textContent)).slice(0, 12));
  put("outside", [...outsideCalls]);
  return out;
}
const sum = (s: string) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 0);
/** What is different, a line each. */
export function changes(a: Map<string, string>, b: Map<string, string>): string[] {
  const out: string[] = [];
  for (const k of [...new Set([...a.keys(), ...b.keys()])]) if (a.get(k) !== b.get(k) && !(k === KEPT && !a.has(k))) out.push(`${k}: ${a.get(k) ?? "–"} → ${b.get(k) ?? "gone"}`);
  // a plan replaced by another: how much, and a sum that is different if any of it is
  const plan = out.filter((l) => l.startsWith("plan."));
  if (plan.length <= 60) return out;
  return [`plan: ${plan.length} lines, sum ${sum(plan.sort().join())}`, ...out.filter((l) => !l.startsWith("plan."))];
}
