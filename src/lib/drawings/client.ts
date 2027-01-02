import { AWAY_AT } from "@/logic/car-steps";
import { enrol, type PicturePlace } from "../pictures";
import type { FromDrawing, ToDrawing } from "./messages";
import type { Touch } from "./scene";

/**
 * The page's side of a drawing (the man, the moon, a tree…): a worker for the place that shows it, told how far it is, and how often to draw. It costs
 * nothing when nobody looks: it moves while the timer runs on it, while something logged plays, and for a while after a pointer was on it, and
 * otherwise it stands still, as it does in a window behind others.
 */

/** Pictures a second: while something plays or a pointer is on it, and while it only lives on by itself. */
const PLAYS = 40;
const LIVES = 20;
/** It lives on this long after it came in sight or was touched, ms. */
const LIVELY = 15_000;
/** What was logged plays this long, ms: a whole project longer than an hour of one. */
const overFor = (part: number) => 2500 + 9500 * Math.sqrt(Math.min(1, Math.max(0, part)));

export type DrawingTold = {
  project: string;
  scene: string;
  colour: string;
  seed: number;
  percent: number;
  done: boolean;
  working: boolean;
  /** what was logged starts to play here, in percent */
  from?: number;
};
export type DrawingEvents = { drawn(): void; /** what was logged has played to its end */ played(project: string): void; cursor(cursor: string): void; replaying(on: boolean): void; failed(why: string): void };
export interface DrawingHandle {
  tell(d: DrawingTold): void;
  size(px: number): void;
  see(seen: boolean): void;
  touch(t: Touch): void;
  /** from the start up to where it is, or stop that */
  replay(on: boolean): void;
  close(): void;
}

/** All the hours done but not marked done stands just before the ending, which waits for the mark (as the car's driving away does). */
export const partOf = (percent: number, done: boolean) => (done || percent >= AWAY_AT ? 1 : (Math.min(100, Math.max(0, percent)) / 100) * 0.985);

export function openDrawing(canvas: HTMLCanvasElement, place: PicturePlace, on: DrawingEvents): DrawingHandle {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let worker: Worker | null = null;
  let broken = false;
  let closed = false;
  let told: DrawingTold | null = null;
  let px = 0;
  let seen = false;
  let pace = -1;
  let moving: "plays" | "replays" | null = null;
  let livelyTill = 0;
  let asleep: ReturnType<typeof setTimeout> | undefined;
  const post = (m: ToDrawing, transfer: Transferable[] = []) => worker?.postMessage(m, transfer);

  const fail = (why: string) => {
    // (one that is ended while it still loads says so once it is gone)
    if (closed) return;
    broken = true;
    worker?.terminate();
    worker = null;
    on.failed(why);
  };
  /** How often it draws now. */
  const beat = () => {
    clearTimeout(asleep);
    const now = Date.now();
    const shows = here.playing() && document.visibilityState !== "hidden";
    const lively = now < livelyTill;
    const active = document.hasFocus();
    const fps = !shows || calm ? 0 : moving ? PLAYS : !active ? 0 : lively || place === "large" ? (now < livelyTill - LIVELY + 3000 ? PLAYS : LIVES) : told?.working ? LIVES : 0;
    if (lively && shows) asleep = setTimeout(beat, Math.max(50, (fps === PLAYS ? livelyTill - LIVELY + 3000 : livelyTill) - now + 20));
    if (fps !== pace) post({ type: "pace", fps: (pace = fps) });
  };
  const wake = () => {
    livelyTill = Date.now() + LIVELY;
    beat();
  };
  const here = enrol(place, (plays) => (plays ? (wake(), go()) : beat()), () => broken);
  /** Takes it where it should be: what was logged plays only where it is seen, and everything else is there at once. */
  const go = () => {
    if (!worker || !told || moving === "replays") return;
    const to = partOf(told.percent, told.done);
    const from = told.from === undefined ? to : partOf(told.from, false);
    if (from < to && !calm) {
      if (!here.playing()) return post({ type: "to", progress: from, over: 0 });
      moving = "plays";
      beat();
      return post({ type: "to", from, progress: to, over: overFor(to - from) });
    }
    moving = null;
    post({ type: "to", progress: to, over: 0 });
    beat();
    if (told.from !== undefined && told.from < (told.done ? AWAY_AT : told.percent) && here.playing()) on.played(told.project);
  };
  const begin = () => {
    if (worker || broken || !told || !px) return;
    worker = new Worker(new URL("./drawing.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: m }: MessageEvent<FromDrawing>) => {
      if (m.type === "drawn") on.drawn();
      else if (m.type === "cursor") on.cursor(m.cursor);
      else if (m.type === "failed") fail(m.why);
      else if (moving) {
        const was = moving;
        // (a way that was left for another ends too)
        if (!told || Math.abs(m.progress - partOf(told.percent, told.done)) > 1e-6) return;
        moving = null;
        beat();
        if (was === "replays") on.replaying(false);
        else on.played(told.project);
      }
    };
    worker.onerror = (e) => fail(e.message || "the drawing stopped");
    const paper = canvas.transferControlToOffscreen();
    const { scene, colour, seed, percent, done, from } = told;
    post({ type: "open", scene, canvas: paper, options: { colour, style: null, seed, calm, size: px }, progress: partOf(from ?? percent, from === undefined && done) }, [paper]);
    pace = -1;
    beat();
    go();
  };
  for (const e of ["focus", "blur"]) window.addEventListener(e, beat);
  document.addEventListener("visibilitychange", beat);

  return {
    tell(d) {
      const was = told;
      told = d;
      here.set({ project: d.project, waits: d.from !== undefined && d.from < (d.done ? AWAY_AT : d.percent) });
      if (!worker) return begin();
      if (was?.percent !== d.percent || was.done !== d.done || was.from !== d.from) go();
      else beat();
    },
    size(n) {
      const to = Math.round(n);
      // nothing at all while it is in a hidden tab
      if (!to || to === px) return;
      px = to;
      if (worker) post({ type: "size", px });
      else begin();
    },
    see(now) {
      seen = now;
      here.set({ seen });
    },
    touch(t) {
      if (!here.playing() || moving === "replays") return;
      post({ type: "touch", touch: t });
      if (t.do !== "leave") wake();
    },
    replay(on_) {
      if (!told || !worker) return;
      moving = null;
      if (!on_) go();
      else {
        const to = partOf(told.percent, told.done);
        moving = "replays";
        beat();
        post({ type: "to", from: 0, progress: to, over: 4000 + 26_000 * to });
      }
      on.replaying(on_);
    },
    close() {
      closed = true;
      clearTimeout(asleep);
      for (const e of ["focus", "blur"]) window.removeEventListener(e, beat);
      document.removeEventListener("visibilitychange", beat);
      here.leave();
      worker?.terminate();
      worker = null;
    },
  };
}
