import { CAR_AWAY } from "@/logic/car-steps";
import { RAD, add, clamp, ease, len, lerp, mix, sub, unit } from "./maths";
import type { P } from "./maths";
import { N } from "./mesh";
import { WALL, roadZ } from "./room";
import type { Show } from "./show";
import { START, keys } from "./story";
import type { Lens } from "./studio";
import { REST_SHOT, SHOTS } from "./world";
import type { World } from "./world";

/** Whose camera it is: the story's own, one that goes round what you look at, or somebody walking. */
export type CameraMode = "story" | "orbit" | "walk";
/** round: degrees round the car; up: degrees above it; far: how far away; to: what it looks at */
type Orbit = { round: number; up: number; far: number; to: P };
/** somebody's eyes: where, turned which way (degrees), and how fast they go */
type Eyes = { at: P; yaw: number; pitch: number; going: P };
/** What the keys (or the round pad) ask for, each from -1 to 1. */
export type Steer = { ahead: number; aside: number; up: number; fast: boolean };

const STANDING: Steer = { ahead: 0, aside: 0, up: 0, fast: false };
const FOV = 25;
/** The shots are made for this shape; a narrower picture steps back. */
const SHAPE = 1.75;
const stepBack = (aspect: number) => (aspect < SHAPE ? SHAPE / aspect : 1);

/** A camera round a point; with a time, it drifts a little by itself. */
function round([az, el, d, ...to]: number[], aspect: number, t = 0): Lens {
  const far = d * stepBack(aspect),
    a = (az + (t ? Math.sin(t * 0.16) * 5 : 0)) * RAD,
    b = (el + (t ? Math.sin(t * 0.11 + 1) * 1.2 : 0)) * RAD;
  return {
    eye: [to[0] + Math.sin(a) * Math.cos(b) * far, Math.max(7, to[1] + Math.sin(b) * far), to[2] + Math.cos(a) * Math.cos(b) * far],
    to,
    fov: FOV,
  };
}

/** Where the story cuts to another camera during the drive away, in seconds from its start: outside the door, then along the coast. */
const CUTS = [6.35, 9.9];
/** How dark the picture is around a cut, 0 to 1. */
export const cutAt = (T: number) => clamp(Math.max(...CUTS.map((c, i) => 1 - Math.abs(T - START[CAR_AWAY] - c) / (i ? 0.25 : 0.22))));

const CAR_BOX = [-52, 704, -178, 178];
/** Out of a box on the floor, by the nearest side. */
function pushOut(p: P, [x0, x1, z0, z1]: number[]) {
  if (p[0] <= x0 || p[0] >= x1 || p[2] <= z0 || p[2] >= z1) return;
  const d = [p[0] - x0, x1 - p[0], p[2] - z0, z1 - p[2]],
    side = d.indexOf(Math.min(...d));
  if (side < 2) p[0] = side ? x1 : x0;
  else p[2] = side > 2 ? z1 : z0;
}

/** A step for whoever walks: the car, the bench, the chest and the walls are in the way; an open door isn't. */
function walkOn(eyes: Eyes, dt: number, S: World, { ahead, aside, up, fast }: Steer) {
  const speed = (235 * (fast ? 2 : 1)) / Math.max(1, Math.hypot(ahead, aside)),
    a = eyes.yaw * RAD,
    p = eyes.at,
    wish = [(Math.sin(a) * ahead + Math.cos(a) * aside) * speed, 0, (-Math.cos(a) * ahead + Math.sin(a) * aside) * speed];
  eyes.going = lerp(eyes.going, wish, 1 - Math.exp(-dt * 10));
  p[0] += eyes.going[0] * dt;
  p[2] += eyes.going[2] * dt;
  p[1] = clamp(p[1] + up * 170 * dt, 26, 400);
  if (S.gone < 50) pushOut(p, S.raise > 120 ? [270, 382, -56, 56] : CAR_BOX);
  pushOut(p, [388, 732, -400, -156]); // the bench
  const chest = S.B[N.chest];
  pushOut(p, [722 + chest[12], 868 + chest[12], -88 + chest[14], 44 + chest[14]]);
  const them = S.p.body,
    d = [p[0] - them.x, 0, p[2] - them.z],
    q = len(d);
  if (q < 58 && q > 0.01) {
    p[0] = them.x + (d[0] / q) * 58;
    p[2] = them.z + (d[2] / q) * 58;
  }
  const open = S.show.open > 200,
    doorway = open && Math.abs(p[2]) < 180;
  if (p[0] > 985 || (doorway && p[0] > WALL.right - 34)) {
    p[0] = clamp(p[0], doorway ? 0 : 1010, 5200);
    if (p[0] < 1000) p[2] = clamp(p[2], -150, 150);
    else p[2] = clamp(p[2], roadZ(p[0]) - 330, roadZ(p[0]) + 460);
  } else {
    p[0] = clamp(p[0], WALL.left + 34, WALL.right - 34);
    p[2] = clamp(p[2], WALL.back + 34, WALL.near - 34);
  }
}

export function createCamera() {
  let mode: CameraMode = "story",
    aspect = 16 / 9;
  let orbit: Orbit = { round: 31, up: 12, far: 1160, to: [432, 128, 0] };
  const eyes: Eyes = { at: [0, 0, 0], yaw: 0, pitch: 0, going: [0, 0, 0] };
  let steer = STANDING;
  let lens: Lens = round(keys(SHOTS, 0), aspect);
  /** gliding from one camera to another: from where, and how far along */
  let from: Lens | null = null,
    glide = 1;
  /** how much of the break's own shot there is */
  let onBreak = 0;

  /** The story's own camera. */
  function story(show: Show): Lens {
    const { T, life, step } = show,
      u = T - START[CAR_AWAY];
    if (u > CUTS[0] && u < CUTS[1]) {
      const k = (u - CUTS[0]) / (CUTS[1] - CUTS[0]);
      return { eye: [mix(2380, 2300, k), mix(120, 84, k), mix(-250, -290, k)], to: [mix(1000, 1240, ease(k)), 128, mix(0, 40, k)], fov: 27, out: true };
    }
    if (u >= CUTS[1]) {
      const k = ease(clamp((u - CUTS[1]) / 12)),
        x = mix(2300, 2900, k),
        z = roadZ(x) + mix(330, 210, k);
      return { eye: [x, mix(150, 400, k), z], to: [x + 1000, mix(140, 372, k), z + mix(-120, 60, k)], fov: 34, out: true };
    }
    const shot = keys(SHOTS, T),
      rest = REST_SHOT(step);
    return round(
      shot.map((v, i) => mix(v, rest[i], ease(onBreak))),
      aspect,
      life,
    );
  }
  function walking(): Lens {
    const a = eyes.yaw * RAD,
      b = eyes.pitch * RAD,
      d = [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)];
    return { eye: eyes.at.slice(), to: add(eyes.at, d, 100), fov: aspect > 1.2 ? 52 : 66, near: 14, out: eyes.at[0] > WALL.right + 6 };
  }

  function change(to: CameraMode) {
    if (to === mode) return;
    const wasWalking = mode === "walk";
    from = lens;
    glide = 0;
    mode = to;
    steer = STANDING;
    if (to === "orbit") {
      if (lens.out || wasWalking) orbit = { round: 31, up: 12, far: 1160, to: [432, 128, 0] };
      else {
        const d = sub(lens.eye, lens.to),
          l = len(d);
        orbit = { round: Math.atan2(d[0], d[2]) / RAD, up: Math.asin(clamp(d[1] / l, -1, 1)) / RAD, far: l / stepBack(aspect), to: lens.to.slice() };
        glide = 1; // it starts where the story's camera was
      }
    }
    if (to === "walk") {
      const at = lens.out ? [1500, 205, -120] : [650, 208, 372],
        d = sub(lens.out ? [2600, 170, 100] : [400, 100, 0], at);
      Object.assign(eyes, { at, yaw: Math.atan2(d[0], -d[2]) / RAD, pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) / RAD, going: [0, 0, 0] });
    }
  }

  return {
    change,
    /** Turned by hand, in pixels. */
    turn(dx: number, dy: number) {
      if (mode === "story") change("orbit");
      if (mode === "walk") {
        eyes.yaw -= dx * 0.16;
        eyes.pitch = clamp(eyes.pitch + dy * 0.13, -60, 55);
      } else {
        orbit.round -= dx * 0.24;
        orbit.up = clamp(orbit.up + dy * 0.17, 0.5, 84);
      }
    },
    /** What it looks at moves sideways, in shares of the picture's height. */
    slide(dx: number, dy: number) {
      if (mode === "walk") return;
      if (mode === "story") change("orbit");
      const k = orbit.far * Math.tan((FOV / 2) * RAD) * 2,
        x = dx * k,
        y = dy * k,
        a = orbit.round * RAD,
        b = orbit.up * RAD;
      orbit.to = [
        clamp(orbit.to[0] - Math.cos(a) * x - Math.sin(a) * y * Math.sin(b), -200, 900),
        clamp(orbit.to[1] + y * Math.cos(b), 20, 330),
        clamp(orbit.to[2] + Math.sin(a) * x - Math.cos(a) * y * Math.sin(b), -220, 380),
      ];
    },
    /** Below 1 comes closer. */
    closer(k: number) {
      if (mode === "walk") return;
      if (mode === "story") change("orbit");
      orbit.far = clamp(orbit.far * k, 260, 2600);
    },
    steer(to: Steer) {
      if (mode === "story" && (to.ahead || to.aside || to.up)) change("orbit");
      steer = to;
    },
    get mode() {
      return mode;
    },
    /** It is on its way somewhere, or held by the keys. */
    get busy() {
      return glide < 1 || steer.ahead !== 0 || steer.aside !== 0 || steer.up !== 0 || (mode === "walk" && len(eyes.going) > 1);
    },
    /** `now`: at once, without gliding. */
    advance(dt: number, show: Show, S: World, shape: number, now = false): Lens {
      aspect = shape;
      onBreak = now ? (show.resting ? 1 : 0) : clamp(onBreak + (show.resting ? dt / 3.2 : -dt / 2.4));
      if (mode === "orbit") {
        orbit.round += steer.aside * 60 * dt;
        orbit.up = clamp(orbit.up + steer.ahead * 36 * dt, 0.5, 84);
        if (steer.up) orbit.far = clamp(orbit.far * Math.exp(-steer.up * dt), 260, 2600);
      }
      if (mode === "walk") walkOn(eyes, dt, S, steer);
      const to = mode === "story" ? story(show) : mode === "walk" ? walking() : round([orbit.round, orbit.up, orbit.far, ...orbit.to], aspect);
      glide = now ? 1 : Math.min(1, glide + dt / 1.1);
      // no gliding through a wall: from the coast to the garage it cuts
      if (!from || glide >= 1 || !!from.out !== !!to.out) return (lens = to);
      const k = ease(glide),
        way = (l: Lens) => unit(sub(l.to, l.eye)),
        eye = lerp(from.eye, to.eye, k),
        far = mix(len(sub(from.to, from.eye)), len(sub(to.to, to.eye)), k);
      return (lens = { ...to, eye, to: add(eye, unit(lerp(way(from), way(to), k)), far), fov: mix(from.fov, to.fov, k), near: k > 0.9 ? to.near : 40 });
    },
  };
}
export type Camera = ReturnType<typeof createCamera>;
