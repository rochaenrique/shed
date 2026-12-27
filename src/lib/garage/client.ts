import { AWAY_AT } from "@/logic/car-steps";
import type { FromGarage, Garage, GarageState, Hand, ToGarage } from "./messages";

/**
 * The page's side of the garage: gives the worker (garage.worker.ts) a canvas for every place in the app that shows one, and decides which
 * place plays. The worker is made when the first place opens and ended a while after the last one closes, so an app without a garage pays nothing.
 */

/** Who goes first when several places can be seen. */
export const RANK = { corner: 0, pomodoro: 1, focus: 2, project: 3, large: 4 } as const;
export type GaragePlace = keyof typeof RANK;

export type PlaceEvents = {
  /** what is going on in this place's garage */
  state(s: GarageState): void;
  /** the first picture is there */
  drawn(): void;
  /** a step has played to its end */
  seen(project: string, step: number): void;
  /** what was logged has played to its end */
  played(project: string): void;
  failed(why: string): void;
};
type Open = { place: GaragePlace; seen: boolean; project: string | null; /** what was logged hasn't played yet */ waits: boolean; on: PlaceEvents };

const LINGER = 60_000;
const open = new Map<number, Open>();
let worker: Worker | null = null,
  ending: ReturnType<typeof setTimeout> | null = null,
  failed: string | null = null,
  playing: number | null = null,
  numbers = 0,
  state: GarageState | null = null;

/** Whether a window like this one can show the garage at all (an old web view can't draw outside its page). */
export const canDraw = () =>
  typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && typeof HTMLCanvasElement !== "undefined" && "transferControlToOffscreen" in HTMLCanvasElement.prototype;

const post = (m: ToGarage, transfer: Transferable[] = []) => worker?.postMessage(m, transfer);
const lookAtWindow = () => post({ type: "window", seen: document.visibilityState !== "hidden", active: document.hasFocus() });

function fail(why: string) {
  failed = why;
  for (const o of open.values()) o.on.failed(why);
  end();
}

function begin() {
  if (ending) clearTimeout(ending);
  ending = null;
  if (worker) return;
  worker = new Worker(new URL("./garage.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data: m }: MessageEvent<FromGarage>) => {
    if (m.type === "failed") return fail(m.why);
    if (m.type === "drawn") return open.get(m.place)?.on.drawn();
    if (m.type === "seen") {
      // one place writes it down, whichever it is
      const o = [...open.values()].find((x) => x.project === m.project);
      return o?.on.seen(m.project, m.step);
    }
    if (m.type === "played") {
      for (const o of [...open.values()]) if (o.project === m.project) o.on.played(m.project);
      return;
    }
    state = m.state;
    for (const o of open.values()) if (o.project === m.state.project) o.on.state(m.state);
  };
  worker.onerror = (e) => fail(e.message || "The garage stopped.");
  post({ type: "start", still: matchMedia("(prefers-reduced-motion: reduce)").matches });
  for (const e of ["focus", "blur"]) window.addEventListener(e, lookAtWindow);
  document.addEventListener("visibilitychange", lookAtWindow);
  lookAtWindow();
}

function end() {
  worker?.terminate();
  worker = null;
  playing = null;
  state = null;
  for (const e of ["focus", "blur"]) window.removeEventListener(e, lookAtWindow);
  document.removeEventListener("visibilitychange", lookAtWindow);
}

/** Which one plays: the large view, which covers the others; then one with something logged to play; then by rank, and of two alike the last. */
export function firstOf(places: Iterable<[number, Pick<Open, "place" | "seen" | "project" | "waits">]>): number | null {
  let best: number | null = null,
    most = -1;
  for (const [n, o] of places) {
    const rank = RANK[o.place] + (o.place === "large" ? 100 : o.waits ? 10 : 0);
    if (!o.seen || !o.project || rank < most) continue;
    best = n;
    most = rank;
  }
  return best;
}
function choose() {
  const best = firstOf(open);
  if (best === playing) return;
  playing = best;
  post({ type: "play", place: best, large: best !== null && open.get(best)!.place === "large" });
}

/** Whether a picture of this project (or day) is in sight somewhere, the one in the corner aside. */
export const inSight = (project: string) => failed === null && [...open.values()].some((o) => o.place !== "corner" && o.seen && o.project === project);

export type GarageHandle = {
  tell(g: Garage): void;
  /** in the screen's own pixels; nothing at all while it is in a hidden tab */
  size(width: number, height: number): void;
  /** whether it is in sight */
  see(seen: boolean): void;
  hand(h: Hand): void;
  close(): void;
};

/** Shows a garage on this canvas, which can only be given away once: a place that opens again needs a new one. */
export function openGarage(canvas: HTMLCanvasElement, place: GaragePlace, on: PlaceEvents): GarageHandle {
  const n = ++numbers;
  if (failed !== null) {
    const why = failed;
    queueMicrotask(() => on.failed(why));
    return { tell() {}, size() {}, see() {}, hand() {}, close() {} };
  }
  begin();
  const o: Open = { place, seen: false, project: null, waits: false, on };
  open.set(n, o);
  const paper = canvas.transferControlToOffscreen();
  post({ type: "place", place: n, canvas: paper }, [paper]);
  return {
    tell(g) {
      o.project = g.project;
      o.waits = g.from !== undefined && g.from < (g.done ? AWAY_AT : g.percent);
      post({ type: "tell", place: n, garage: g });
      if (state?.project === g.project) on.state(state);
      choose();
    },
    size: (width, height) => post({ type: "size", place: n, width: Math.round(width), height: Math.round(height) }),
    see(seen) {
      o.seen = seen;
      choose();
    },
    hand(h) {
      if (playing === n) post({ type: "hand", hand: h });
    },
    close() {
      open.delete(n);
      post({ type: "close", place: n });
      if (playing === n) playing = null;
      choose();
      if (!open.size && worker) ending = setTimeout(end, LINGER);
    },
  };
}
