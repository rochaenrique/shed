import { createCamera, cutAt } from "./camera";
import type { Camera } from "./camera";
import { effects } from "./effects";
import { dress, keyOf } from "./looks";
import type { FromGarage, Garage, GarageState, Hand, ToGarage } from "./messages";
import type { Bag } from "./mesh";
import { buildScene } from "./scene";
import { createShow } from "./show";
import type { Show } from "./show";
import { studio } from "./studio";
import type { World } from "./world";

/**
 * Draws the garage, away from the page's own thread, so that a re-plan never makes it stutter and it never slows down typing.
 *
 * There is one drawing board (`board`) however many places show a garage: one of them plays, places with the same project get the same
 * picture, and the others keep the last one they had. It draws no more often than something in the picture changes.
 */
type Place = { id: number; ctx: OffscreenCanvasRenderingContext2D; garage: Garage | null; stale: boolean };
type Playing = { show: Show; camera: Camera; S: World | null; fx: Bag | null; tick: number; moments: number };
/** Somewhere there is something to draw on, and something to draw. A place in a hidden tab has no size. */
const ready = (p: Place | undefined): p is Place & { garage: Garage } => !!p?.garage && p.ctx.canvas.width > 1;

const scope = self as unknown as { postMessage(m: FromGarage): void; onmessage: ((e: MessageEvent<ToGarage>) => void) | null };
const tell = (m: FromGarage) => scope.postMessage(m);

const places = new Map<number, Place>();
/** by project; kept while the worker lives, so that a step goes on where it was when the garage moves to another tab */
const shows = new Map<string, Playing>();
let playing: number | null = null,
  large = false,
  still = false,
  seen = true,
  active = true;

const BOARD = "#14191e";
/** More than this many pixels a picture only costs, on a big screen; with fewer the pencil lines turn into steps, so a small place is drawn larger and shrunk. */
const MOST = 2_200_000,
  LEAST = 420_000;
let board: OffscreenCanvas | null = null,
  draw: ReturnType<typeof studio> = null,
  /** how fine the drawing is, 1 or less: as fine as the machine keeps up with */
  fine = 1,
  failures = 0;

function setUp() {
  board = new OffscreenCanvas(640, 360);
  board.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    draw = null;
    if (++failures > 3) return tell({ type: "failed", why: "The graphics card stopped drawing the garage." });
    // a new board; the scene itself is still here
    setTimeout(() => {
      if (setUp()) ask();
    }, 1000);
  });
  try {
    buildScene();
    draw = studio(board);
  } catch (e) {
    tell({ type: "failed", why: e instanceof Error ? e.message : String(e) });
    return false;
  }
  if (!draw) tell({ type: "failed", why: "This window can't draw in 3D (no WebGL 2)." });
  return !!draw;
}

function showOf(g: Garage): Playing {
  let p = shows.get(g.project);
  if (!p) {
    p = {
      show: createShow(g, g.seen, { still, onSeen: (step) => tell({ type: "seen", project: g.project, step }), onPlayed: () => tell({ type: "played", project: g.project }) }),
      camera: createCamera(),
      S: null,
      fx: null,
      tick: NaN,
      moments: 0,
    };
    shows.set(g.project, p);
  }
  return p;
}

let said = "";
function say(project: string, { show, camera }: Playing) {
  const state: GarageState = { project, step: show.step, moving: show.moving, resting: show.resting, camera: camera.mode, replaying: show.replaying };
  const now = JSON.stringify(state);
  if (now !== said) tell({ type: "state", state });
  said = now;
}

/** One picture of a place's garage, for every place that shows the same one. */
function paint(place: Place, dt: number, sharp: number) {
  if (!ready(place) || !draw || !board) return;
  const { canvas } = place.ctx,
    p = showOf(place.garage),
    { show, camera } = p;
  const same = [...places.values()].filter((o): o is Place & { garage: Garage } => o !== place && ready(o) && o.garage.project === place.garage.project && !large);
  // large enough for every place that gets it
  const need = Math.max(1, ...same.map((o) => Math.max(o.ctx.canvas.width / canvas.width, o.ctx.canvas.height / canvas.height)));
  const area = canvas.width * canvas.height;
  const k = sharp * Math.min(Math.max(need, Math.sqrt(LEAST / area)), Math.sqrt(MOST / area));
  const width = Math.max(2, Math.round(canvas.width * k)),
    height = Math.max(2, Math.round(canvas.height * k));
  if (board.width !== width || board.height !== height) {
    board.width = width;
    board.height = height;
  }
  if (dt) show.advance(dt);
  const tick = Math.floor(show.life * show.rate) + show.rate * 1e6;
  if (!p.S || tick !== p.tick || still) {
    p.tick = tick;
    p.moments++;
    p.S = show.moment();
    p.fx = effects(show.T, show.life, p.S, show.ring);
  }
  const lens = camera.advance(dt, show, p.S, width / height, still || !dt);
  draw(lens, p.S, dress(place.garage.look), { time: show.life, beat: Math.floor(show.life * 6) % 4, stamp: `${place.garage.project} ${p.moments}`, dyn: p.fx });
  const dark = Math.max(show.dip, camera.mode === "story" && !still && !show.over ? cutAt(show.T) : 0);
  for (const other of [place, ...same]) {
    const { ctx } = other,
      { width: w, height: h } = ctx.canvas,
      fit = Math.max(w / width, h / height);
    ctx.drawImage(board, (w - width * fit) / 2, (h - height * fit) / 2, width * fit, height * fit);
    if (dark > 0.004) {
      ctx.globalAlpha = Math.min(1, dark);
      ctx.fillStyle = BOARD;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    if (other.stale) tell({ type: "drawn", place: other.id });
    other.stale = false;
  }
}

/** How many pictures a second the place that plays needs right now; 0: none. */
function wanted(place: Place | undefined): number {
  if (!ready(place) || !seen) return 0;
  const { show, camera } = showOf(place.garage);
  if (camera.busy) return 60;
  if (show.over) return 0;
  if (show.moving || large || show.dip > 0) return 60;
  // on a break only the camera drifts, slowly
  if (active) return show.seated ? 12 : 24;
  // the window is behind others: on a break they sit still, at work it is drawn half as often
  return show.seated ? 0 : 12;
}

let timer: ReturnType<typeof setTimeout> | null = null,
  frame = 0,
  last = 0,
  slow = 0,
  counted = 0,
  easy = 0,
  raised = 0;
/** The next picture: at once when something changed, else when the place that plays needs one. */
function ask(soon = true) {
  if (frame || !draw || !seen) return;
  const place = playing === null ? undefined : places.get(playing);
  const stale = [...places.values()].some((p) => p.stale && ready(p));
  const rate = wanted(place);
  if (timer) clearTimeout(timer);
  timer = null;
  const next = () => {
    timer = null;
    frame = requestAnimationFrame(onFrame);
  };
  if (stale || (soon && ready(place)) || rate >= 60) next();
  else if (rate) timer = setTimeout(next, 1000 / rate - 6);
}

function onFrame(ms: number) {
  frame = 0;
  const place = playing === null ? undefined : places.get(playing);
  const rate = wanted(place);
  const passed = last ? (ms - last) / 1000 : 0;
  // few pictures a second leave the time to draw each one well
  const sharp = rate >= 60 ? fine : 1;
  last = rate ? ms : 0;
  if (ready(place)) {
    paint(place, rate ? Math.min(rate >= 60 ? 0.06 : 0.12, Math.max(0.001, passed)) : 0, sharp);
    say(place.garage.project, showOf(place.garage));
  }
  for (const p of places.values()) if (p.stale) paint(p, 0, sharp);
  // the drawing is as fine as the machine keeps up with
  if (rate >= 60 && passed > 0 && passed < 0.2) {
    slow += passed;
    if (++counted === 40) {
      const each = slow / 40;
      if (each > 0.024 && fine > 0.5) fine = Math.max(0.5, fine * 0.84);
      // it was busy with something else: finer again after some seconds, but not for ever up and down
      easy = each < 0.0185 && fine < 1 ? easy + 1 : 0;
      if (easy > 5 && raised < 6) {
        fine = Math.min(1, fine / 0.84);
        easy = 0;
        raised++;
      }
      slow = counted = 0;
    }
  }
  ask(false);
}

function hand(h: Hand) {
  const place = playing === null ? undefined : places.get(playing);
  // (its size may still be on the way)
  if (!place?.garage) return;
  const { show, camera } = showOf(place.garage);
  if (h.do === "turn") camera.turn(h.dx, h.dy);
  else if (h.do === "slide") camera.slide(h.dx, h.dy);
  else if (h.do === "closer") camera.closer(h.by);
  else if (h.do === "steer") camera.steer(h.to);
  else if (h.do === "camera") camera.change(h.to);
  else show.replay(h.on);
}

scope.onmessage = ({ data: m }) => {
  if (m.type === "start") {
    still = m.still;
    setUp();
    return;
  }
  if (m.type === "place") {
    const ctx = m.canvas.getContext("2d", { alpha: false });
    if (ctx) places.set(m.place, { id: m.place, ctx, garage: null, stale: true });
  } else if (m.type === "size") {
    const p = places.get(m.place);
    if (!p || (p.ctx.canvas.width === m.width && p.ctx.canvas.height === m.height)) return;
    p.ctx.canvas.width = m.width;
    p.ctx.canvas.height = m.height;
    p.stale = true;
  } else if (m.type === "tell") {
    const p = places.get(m.place);
    if (!p) return;
    if (p.garage?.project !== m.garage.project || keyOf(p.garage.look) !== keyOf(m.garage.look)) p.stale = true;
    p.garage = m.garage;
    showOf(m.garage).show.tell(m.garage);
  } else if (m.type === "close") {
    places.delete(m.place);
    if (playing === m.place) playing = null;
  } else if (m.type === "play") {
    playing = m.place;
    large = m.large;
    last = 0;
    said = "";
  } else if (m.type === "window") {
    seen = m.seen;
    active = m.active;
    last = 0;
  } else hand(m.hand);
  ask();
};
