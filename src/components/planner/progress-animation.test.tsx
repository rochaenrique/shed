import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPlan } from "@/core/examples";
import { entry, type LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { MENU_EVENT } from "@/lib/desktop-events";
import type { Garage, GarageState, Hand } from "@/lib/garage/messages";
import type { PlaceEvents } from "@/lib/garage/client";
import { CAR_AWAY } from "@/logic/car-steps";
import { carLook } from "@/logic/car-look";
import { closeGarageView, garageView } from "@/logic/garage-view";
import { stepSeen } from "@/logic/progress-animation";
import { carryOut, type Running } from "@/logic/run-command";
import { GarageLarge } from "./garage-large";
import { FocusStage, hasAnimationPart, ProgressHere, ProjectAnimation } from "./progress-animation";

/** The drawing is a worker, which jsdom hasn't: what it is told, and what it says back. */
type Fake = { place: string; on: PlaceEvents; told: Garage[]; hands: Hand[]; open: boolean };
const garages: Fake[] = [];
let able = true;
vi.mock("@/lib/garage/client", () => ({
  canDraw: () => able,
  openGarage: (_: HTMLCanvasElement, place: string, on: PlaceEvents) => {
    const g: Fake = { place, on, told: [], hands: [], open: true };
    garages.push(g);
    return { tell: (x: Garage) => void g.told.push(x), size() {}, see() {}, hand: (h: Hand) => void g.hands.push(h), close: () => void (g.open = false) };
  },
}));
const on = (place: string) => garages.filter((g) => g.open && g.place === place).at(-1);

const D = "2027-01-11";
const plan = (): PlanInput => ({
  ...emptyPlan(D),
  work: [
    { id: "thesis", name: "Thesis", color: "#ffffff", animation: "car", demand: { kind: "fixed", hours: 0 } },
    { id: "write", parent: "thesis", name: "Write", color: "#ffffff", demand: { kind: "fixed", hours: 10 } },
    { id: "trip", name: "Trip", color: "#ffffff", demand: { kind: "fixed", hours: 0 } },
    { id: "pack", parent: "trip", name: "Pack", color: "#ffffff", demand: { kind: "fixed", hours: 2 } },
  ],
});
const did = (hours: number) => entry({ kind: "checkin", workId: "write", date: D, hours, block: "day", outcome: "done" });

let log: LogEntry[] = [];
let setLog: (l: LogEntry[]) => void;
let inputs: PlanInput;
let change: (m: (d: PlanInput) => void) => void;
/** Pomodoro's place, a project's panel and the large view, with the commands carried out as the planner does. */
function App({ panel }: { panel?: string }) {
  const [p, setP] = useState(plan);
  const [entries, set] = useState<LogEntry[]>(log);
  useEffect(() => {
    const update = (m: (d: PlanInput) => void) =>
      setP((was) => {
        const next = structuredClone(was);
        m(next);
        return next;
      });
    [setLog, log, inputs, change] = [set, entries, p, update];
    const h = (e: Event) => carryOut((e as CustomEvent<string>).detail, { inputs: p, sched: null, log: entries, record: (x: LogEntry[]) => set((l) => [...l, ...x]), update, editing: null, blockTime: {}, screen: {} } as unknown as Running);
    window.addEventListener(MENU_EVENT, h);
    return () => window.removeEventListener(MENU_EVENT, h);
  }, [entries, p]);
  const w = p.work.find((x) => x.id === panel);
  return (
    <>
      <ProgressHere place="pomodoro" inputs={p} sched={null} log={entries} onOpen={() => {}} />
      {w && hasAnimationPart(p, w, false) && <ProjectAnimation w={w} inputs={p} log={entries} set={(fn) => setP((was) => ({ ...was, work: was.work.map((x) => (x.id === w.id ? (fn((x = { ...x })), x) : x)) }))} />}
      <GarageLarge inputs={p} sched={null} log={entries} />
    </>
  );
}
const here = () => screen.getByRole("region", { name: "Progress animation" });
const button = (name: string | RegExp, el: HTMLElement = document.body) => within(el).getByRole("button", { name });
const say = (g: Fake, s: Partial<GarageState>) => act(async () => g.on.state({ project: "thesis", step: 0, moving: false, resting: true, camera: "story", replaying: false, ...s }));

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.setPointerCapture = () => {};
  able = true;
  garages.length = 0;
  log = [did(4.5)];
});
afterEach(() => {
  act(closeGarageView);
  vi.unstubAllGlobals();
});

describe("a progress animation in a view", () => {
  it("paints the car again when the project gets another colour", () => {
    render(<App />);
    act(() => change((d) => void (d.work.find((w) => w.id === "thesis")!.color = "#34d399")));
    expect(on("pomodoro")!.told.at(-1)!.look).toEqual(carLook("thesis", "#34d399"));
  });
  it("tells the drawing how far the project is, and says it in words", async () => {
    render(<App />);
    expect(here().textContent).toContain("Thesis· 45% · Panels and wheelsNext at 60%: glass");
    expect(on("pomodoro")!.told.at(-1)).toEqual({ project: "thesis", look: carLook("thesis", "#ffffff"), percent: 45, done: false, working: false, seen: -1 });
    screen.getByRole("img", { name: /Garage of Thesis. 45% · Panels and wheels/ });
    // what has played is kept, and lowered when hours are taken off
    act(() => on("pomodoro")!.on.seen("thesis", 3));
    expect(stepSeen("thesis")).toBe(3);
    act(() => setLog([did(1)]));
    expect(on("pomodoro")!.told.at(-1)).toMatchObject({ percent: 10 });
    expect(stepSeen("thesis")).toBe(0);
  });
  it("is folded to its line and back, and nothing is drawn meanwhile", async () => {
    render(<App />);
    fireEvent.click(button("Fold the picture"));
    expect(on("pomodoro")).toBeUndefined();
    expect(here().textContent).toContain("45% · Panels and wheels");
    fireEvent.click(button("Show the picture"));
    expect(on("pomodoro")!.told).toHaveLength(1);
  });
  it("offers to mark the project done once everything in it is", async () => {
    render(<App />);
    expect(within(here()).queryByRole("button", { name: "Mark it done" })).toBeNull();
    act(() => setLog([entry({ kind: "done", workId: "write", date: D })]));
    fireEvent.click(button("Mark it done"));
    expect(on("pomodoro")!.told.at(-1)).toMatchObject({ done: true, percent: 100 });
    expect(log.some((e) => e.kind === "done" && e.workId === "thesis")).toBe(true);
    // it drove away: with no other project it stays for the day
    act(() => on("pomodoro")!.on.seen("thesis", CAR_AWAY));
    expect(here().textContent).toContain("Done");
  });
  it("is words alone where nothing can be drawn", async () => {
    able = false;
    render(<App />);
    expect(here().textContent).toContain("The picture can't be drawn here.");
    expect(here().textContent).toContain("45% · Panels and wheels");
  });
  it("says why when the drawing gives up", async () => {
    render(<App />);
    act(() => on("pomodoro")!.on.failed("no WebGL 2"));
    expect(here().textContent).toContain("The picture can't be drawn here: no WebGL 2");
  });
  it("turns by dragging, opens large when pressed, and the story's camera comes back by itself", async () => {
    vi.useFakeTimers();
    render(<App />);
    const img = screen.getByRole("img");
    fireEvent.pointerDown(img, { pointerId: 1, clientX: 100, clientY: 50 });
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 140, clientY: 50 });
    fireEvent.pointerUp(img, { pointerId: 1, clientX: 140, clientY: 50 });
    expect(on("pomodoro")!.hands).toEqual([{ do: "turn", dx: 40, dy: 0 }]);
    expect(garageView()).toBeNull();
    act(() => void vi.advanceTimersByTime(21_000));
    expect(on("pomodoro")!.hands.at(-1)).toEqual({ do: "camera", to: "story" });
    vi.useRealTimers();
    fireEvent.pointerDown(img, { pointerId: 2, clientX: 100, clientY: 50 });
    fireEvent.pointerUp(img, { pointerId: 2, clientX: 101, clientY: 50 });
    expect(garageView()).toMatchObject({ project: "thesis" });
  });
});

describe("behind Focus", () => {
  const Focus = () => (
    <FocusStage inputs={plan()} sched={null} log={log} title={<h2>Focus</h2>} onOpen={() => {}}>
      <button>Done</button>
    </FocusStage>
  );
  const used = () => !!document.querySelector("[data-used]");
  it("dims while Focus is used, and comes back at rest or once it is left", () => {
    vi.useFakeTimers();
    render(<Focus />);
    expect(on("focus")!.told.at(-1)).toMatchObject({ project: "thesis", percent: 45 });
    expect(used()).toBe(false);
    fireEvent.pointerMove(button("Done"));
    expect(used()).toBe(true);
    act(() => void vi.advanceTimersByTime(3000));
    fireEvent.keyDown(button("Done"), { key: "ArrowDown" });
    act(() => void vi.advanceTimersByTime(3000));
    expect(used()).toBe(true);
    act(() => void vi.advanceTimersByTime(1100));
    expect(used()).toBe(false);
    // its own line, and the picture itself, aren't in its way
    fireEvent.pointerMove(button("Open it large"));
    fireEvent.pointerMove(screen.getByRole("img"));
    expect(used()).toBe(false);
    vi.useRealTimers();
  });
  it("is Focus as it was with the switch off", () => {
    const off = (e: Event) => carryOut((e as CustomEvent<string>).detail, { inputs: plan(), sched: null, log } as unknown as Running);
    window.addEventListener(MENU_EVENT, off);
    render(<Focus />);
    fireEvent.click(button("Picture behind Focus"));
    expect(on("focus")).toBeUndefined();
    expect(screen.queryByRole("region", { name: "Progress animation" })).toBeNull();
    button("Done");
    fireEvent.click(button("Picture behind Focus"));
    expect(on("focus")!.told).toHaveLength(1);
    window.removeEventListener(MENU_EVENT, off);
  });
});

describe("a project's panel", () => {
  it("gives the project a car, or none", async () => {
    render(<App panel="trip" />);
    expect(on("project")).toBeUndefined();
    fireEvent.click(screen.getByRole("radio", { name: "Car" }));
    expect(inputs.work.find((w) => w.id === "trip")!.animation).toBe("car");
    expect(on("project")!.told.at(-1)).toMatchObject({ project: "trip", percent: 0 });
    fireEvent.click(screen.getByRole("radio", { name: "None" }));
    expect(inputs.work.find((w) => w.id === "trip")).not.toHaveProperty("animation");
    expect(on("project")).toBeUndefined();
  });
  it("has that part for a project only", () => {
    const p = plan();
    const has = (id: string, done = false) => hasAnimationPart(p, p.work.find((w) => w.id === id)!, done);
    expect([has("thesis"), has("write"), has("trip"), has("trip", true), has("thesis", true)]).toEqual([true, false, true, false, true]);
  });
});

describe("the large view", () => {
  const open = async () => {
    render(<App />);
    fireEvent.click(button("Open it large"));
    const g = on("large")!;
    await say(g, {});
    return { g, view: screen.getByRole("dialog", { name: "Garage of Thesis" }) };
  };
  it("walks with W A S D and the arrows, and Esc stops walking before it closes", async () => {
    const { g, view } = await open();
    fireEvent.click(button("Walk around"));
    expect(g.hands.at(-1)).toEqual({ do: "camera", to: "walk" });
    await say(g, { camera: "walk" });
    const steer = () => (g.hands.at(-1) as Extract<Hand, { do: "steer" }>).to;
    fireEvent.keyDown(view, { key: "w", code: "KeyW" });
    fireEvent.keyDown(view, { key: "ArrowRight", code: "ArrowRight" });
    expect(steer()).toEqual({ ahead: 1, aside: 1, up: 0, fast: false });
    fireEvent.keyDown(view, { key: "Shift", code: "ShiftLeft", shiftKey: true });
    expect(steer()).toMatchObject({ ahead: 1, fast: true });
    fireEvent.keyUp(view, { key: "W", code: "KeyW" });
    fireEvent.keyUp(view, { key: "ArrowRight", code: "ArrowRight" });
    expect(steer()).toEqual({ ahead: 0, aside: 0, up: 0, fast: false });
    // a window left with a key held doesn't walk on
    fireEvent.keyDown(view, { key: "w", code: "KeyW" });
    fireEvent.blur(window);
    expect(steer()).toMatchObject({ ahead: 0 });
    fireEvent.keyDown(view, { key: "Escape", code: "Escape" });
    expect(g.hands.at(-1)).toEqual({ do: "camera", to: "story" });
    expect(garageView()).not.toBeNull();
    await say(g, { camera: "story" });
    fireEvent.keyDown(view, { key: "Escape", code: "Escape" });
    expect(garageView()).toBeNull();
    expect(g.open).toBe(false);
  });
  it("keeps its keys to itself", async () => {
    const { view } = await open();
    const past = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
    window.addEventListener("keydown", past);
    fireEvent.keyDown(view, { key: "d", code: "KeyD" });
    fireEvent.keyDown(view, { key: "k", code: "KeyK", ctrlKey: true });
    window.removeEventListener("keydown", past);
    // (used, so the app's own D doesn't tick a task; Ctrl+K still opens the palette)
    expect(past.mock.results.map((r) => r.value)).toEqual([true, false]);
  });
  it("plays it from the start, and stops that", async () => {
    const { g } = await open();
    fireEvent.click(button("Play from the start"));
    expect(g.hands.at(-1)).toEqual({ do: "replay", on: true });
    await say(g, { replaying: true });
    fireEvent.click(button("Stop playing"));
    expect(g.hands.at(-1)).toEqual({ do: "replay", on: false });
  });
  it("walks, or plays, with the command that opened it, once the picture is there", async () => {
    for (const [id, asked] of [["garage-walk", { do: "camera", to: "walk" }], ["garage-replay", { do: "replay", on: true }]] as const) {
      render(<App />);
      act(() => window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: id })));
      await screen.findByTestId("garage-large");
      const g = on("large")!;
      // (the drawing takes no wishes before it says what it shows)
      expect(g.hands).toEqual([]);
      await say(g, {});
      expect(g.hands).toEqual([asked]);
      await say(g, { step: 1 });
      expect(g.hands).toEqual([asked]);
      act(closeGarageView);
      cleanup();
    }
  });
  it("closes when the project loses its animation", async () => {
    await open();
    act(() => window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: "garage-walk" })));
    expect(garageView()).toMatchObject({ project: "thesis", asked: { what: "walk" } });
    // (taken away on another device)
    act(() => change((d) => void delete d.work[0].animation));
    expect(garageView()).toBeNull();
  });
});
