import { M4, RAD, add, clamp, ease, len, lerp, mix, step, sub } from "./maths";
import type { P } from "./maths";
import { curve } from "./mesh";
import { HUB } from "./car";
import { roadZ } from "./room";

// ---- the story. Two clocks: T, where the story is (each step has its own stretch of it), and life, which only keeps things breathing.
/** seconds of each step */
export const LONG = [7, 9.4, 11, 22.6, 11, 13, 13.6, 22];
export const START = LONG.map((_, i) => LONG.slice(0, i).reduce((a, b) => a + b, 0));
export const stop = (i: number) => START[i] + LONG[i];
export const lay = (...steps: [step: number, ...moments: number[][]][]): Keys =>
  steps.flatMap(([i, ...list]) => list.map(([u, ...v]) => [START[i] + u, ...v]));
/** what a list of moments says at time t */
export function keys(list: Keys, t: number, how = ease): number[] {
  if (t <= list[0][0]) return list[0].slice(1);
  for (let i = 1; i < list.length; i++)
    if (t < list[i][0]) {
      const a = list[i - 1],
        b = list[i],
        q = how((t - a[0]) / (b[0] - a[0]));
      return a.slice(1).map((v, j) => mix(v, b[j + 1], q));
    }
  return list[list.length - 1].slice(1);
}
export const spring = (since: number, size: number, stiff = 13, damp = 4.2) => (since < 0 ? 0 : size * Math.exp(-damp * since) * Math.sin(stiff * since));

/** seconds into the story, and the values at that moment */
export type Keys = number[][];

// ---- walking: footprints first, then the body goes over them, so that no foot ever slides
const headOf = ([x, z]: P) => Math.atan2(z, -x) / RAD;
const near180 = (a: number) => ((((a + 540) % 360) + 360) % 360) - 180;
const STEP = 78;
export const PACE = 168;
/** a foot: where it stands, which way it points, and how it is lifted */
type Foot = { x: number; z: number; yaw: number; pitch: number; lift: number };
/** somebody on their feet: where, facing where, and how far into a stride */
export type Body = { x: number; z: number; head: number; go: number; bob: number; sway: number; swing: number; feet: Foot[] };
/** a place on the floor, and the way they face there */
export type Spot = [at: P, facing: P];
export type Plan = { L: number; end: Spot; at: (u: number) => Body };
/** a walk along points on the floor, from facing one way to another; hold: they look this way all along */
export function plan(pts: P[], f0: P, f1: P, { hold = null }: { hold?: P | null } = {}): Plan {
  const l =
      pts.length > 2
        ? curve(
            pts.map(([x, z]) => [x, 0, z]),
            10,
          )
        : [0, 1].map((k) => [pts[k][0], 0, pts[k][1]]),
    at = [0];
  for (let i = 1; i < l.length; i++) at.push(at[i - 1] + len(sub(l[i], l[i - 1])));
  const L = at[at.length - 1],
    n = Math.max(2, Math.round(L / STEP));
  const seg = (s: number) => {
      let i = 1;
      while (i < l.length - 1 && at[i] < s) i++;
      return i;
    },
    pos = (s: number) => {
      const i = seg(s);
      return lerp(l[i - 1], l[i], clamp((s - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    },
    along = (s: number) => {
      const i = seg(s),
        d = sub(l[i], l[i - 1]);
      return headOf([d[0], d[2]]);
    };
  const a0 = headOf(f0),
    a1 = headOf(f1),
    turnTo = (a: number, b: number, k: number) => a + near180(b - a) * k,
    facing = (s: number) => {
      if (hold) return turnTo(turnTo(a0, headOf(hold), step(0, 60, s)), a1, step(L - 60, L, s));
      if (L < 150) return turnTo(a0, a1, step(0, 1, s / L));
      const w = Math.min(110, L * 0.35);
      return s < L / 2 ? turnTo(a0, along(s + 10), step(0, w, s + 14)) : turnTo(along(s), a1, step(L - w, L, s + 6));
    };
  const sm = (x: number, r: number) => (x < -r ? 0 : x < r ? (x + r) ** 2 / (4 * r) : x),
    soft = (x: number, r: number) => 1 - sm(1 - sm(x, r), r),
    print = (s: number, j: number): Foot => {
      const p = pos(s),
        h = facing(s),
        d = M4.dir(M4.turn([0, 1, 0], h), [0, 0, j ? -11 : 11]);
      return { x: p[0] + d[0], z: p[2] + d[2], yaw: h + (j ? 6 : -6), pitch: 0, lift: 0 };
    };
  const goal = (i: number) => (i >= n ? L : (L * (i + 1)) / n);
  return {
    L,
    end: [pts[pts.length - 1], f1],
    at(u) {
      const q = clamp(u, 0, 0.99999) * (n + 1),
        i = Math.floor(q),
        w = q - i,
        s = L * soft((q - 0.5) / n, 0.5 / n),
        p = pos(s),
        feet = [0, 1].map((j) => {
          const last = (i - 1) % 2 === j ? i - 1 : i - 2,
            was = last < 0 ? 0 : goal(last);
          if (i % 2 !== j) {
            const o = print(was, j);
            if (i < n && last < i - 2 + 1 && i + 1 <= n && was < s) o.pitch = 34 * step(0.5, 1, w);
            if (last === i - 1 && last >= 0) o.pitch = -14 * (1 - step(0, 0.2, w));
            return o;
          }
          const a = print(was, j),
            b = print(goal(i), j),
            k = ease(w),
            c = Math.min(1, (goal(i) - was) / 90);
          return {
            x: mix(a.x, b.x, k),
            z: mix(a.z, b.z, k),
            yaw: a.yaw + near180(b.yaw - a.yaw) * k,
            pitch: c * (34 * (i > 0 ? 1 - step(0, 0.45, w) : step(0, 0.15, w) * (1 - step(0.15, 0.5, w))) - 14 * step(0.6, 1, w)),
            lift: Math.sin(w * Math.PI) * mix(3, 9, c),
          };
        });
      const go = Math.min(1, L / 200) * step(0, 1, q) * (1 - step(n, n + 1, q));
      return {
        x: p[0],
        z: p[2],
        head: facing(s),
        feet,
        go,
        bob: -4.5 * go * Math.abs(Math.cos(w * Math.PI)),
        sway: Math.sin((i % 2 ? 1 : -1) * w * Math.PI) * go,
        swing: (i % 2 ? 1 : -1) * Math.cos(w * Math.PI) * go,
      };
    },
  };
}
export const standing = ([[x, z], f]: Spot): Body => {
  const h = headOf(f),
    T = M4.turn([0, 1, 0], h);
  return {
    x,
    z,
    head: h,
    go: 0,
    bob: 0,
    sway: 0,
    swing: 0,
    feet: [0, 1].map((j) => {
      const d = M4.dir(T, [0, 0, j ? -11 : 11]);
      return { x: x + d[0], z: z + d[2], yaw: h + (j ? 6 : -6), pitch: 0, lift: 0 };
    }),
  };
};
// where they go, and when: [step, second, seconds or 0 for a walking pace, the way, facing at the end, more]
export const TO_CAR = [0, -1];
export const WAIT0 = [-60, 170];
type Leg = [step: number, second: number, seconds: number, way: P[], facing: P, more?: { hold: P }];
const LEGS: Leg[] = [
  [1, 0.2, 0, [[735, 60], [880, 66], [1180, 40], [1290, 0]], [-1, 0]], [1, 4, 4.4, [[1290, 0], [800, 0]], [-1, 0]],
  [2, 4.4, 1, [[800, 0], [786, 112]], [-1, -0.3]], [2, 8.4, 1, [[786, 112], [740, 60], [706, 15]], [-1, 0]],
  [3, 0.1, 0, [[706, 15], [748, 104], [778, 196]], [-1, -0.7]],
  [3, 3.9, 0, [[778, 196], [640, 236], [400, 238], [0, 236], [-122, 176]], [1, 0]], [3, 9.2, 2, [[-122, 176], [88, 176]], [1, 0]],
  [3, 11.3, 0.9, [[88, 176], [104, 218], [150, 224]], TO_CAR], [3, 15.4, 0, [[150, 224], [340, 236], [530, 224]], TO_CAR],
  [3, 19.9, 0, [[530, 224], [690, 186], [716, 62]], [-1, -0.1]], [4, 0.2, 0, [[716, 62], [700, 180], [612, 214]], [-0.8, -1]],
  [4, 6.2, 0.7, [[612, 214], [592, 200]], TO_CAR], [4, 9, 0, [[592, 200], [690, 176], [712, 60]], [-1, -0.1]],
  [5, 3.3, 0, [[712, 60], [520, 100], [340, 104], [235, 80]], TO_CAR],
  [6, 0.8, 0, [[235, 80], [330, 130], [500, 205], [690, 232]], [-1, -0.8]],
  [6, 5.8, 5.2, [[690, 232], [340, 222], [-24, 226]], [-1, -0.8], { hold: [-0.8, -1] }], [6, 11.3, 0.9, [[-24, 226], [62, 214]], TO_CAR],
  [7, 0.2, 0.9, [[62, 214], [120, 262]], [0.9, -0.6]], [7, 4.2, 0, [[120, 262], [420, 250], [800, 130], [890, 70]], [1, 0]],
];
const FIRST: Spot = [[735, 60], [-1, -0.12]];
/** every walk of the story: when, how long, and the walk itself */
export const WAY = LEGS.map(([i, u, d, pts, face, o], n) => {
  const p = plan(pts, n ? LEGS[n - 1][4] : FIRST[1], face, o);
  return { t: START[i] + u, d: d || p.L / PACE + 0.35, plan: p };
});
export const spotAt = (T: number) => {
  let s = FIRST;
  for (const w of WAY) if (w.t + w.d <= T + 1e-6) s = w.plan.end;
  return s;
};
export function bodyAt(T: number) {
  let s = FIRST;
  for (const w of WAY) {
    if (T < w.t) break;
    if (T < w.t + w.d) return w.plan.at((T - w.t) / w.d);
    s = w.plan.end;
  }
  return standing(s);
}
/** what they are in the middle of with both hands, or on their way: the story isn't left there, but at its end */
const HELD: [step: number, from: number, to: number][] = [[3, 8.6, 13.4], [4, 7.3, 8.9], [5, 5.1, 9.3]];
const BUSY = [...WAY.map((w) => [w.t, w.t + w.d]), ...HELD.map(([i, a, b]) => [START[i] + a, START[i] + b])];
/** the share of the hours (in percent) that each step is over at, when the story goes on with every log; the paint takes the last of them */
const OVER_AT = [0, 15, 30, 45, 60, 75, 100];
/** where the story is with so much of the hours done: a step is played bit by bit until the hours of its name are there */
export function storyAt(percent: number): number {
  const p = clamp(percent, 0, 100);
  let i = 1;
  while (i < OVER_AT.length - 1 && p > OVER_AT[i]) i++;
  let T = p <= 0 ? stop(0) : START[i] + (LONG[i] * (p - OVER_AT[i - 1])) / (OVER_AT[i] - OVER_AT[i - 1]);
  for (let on = true; on; ) {
    const b = BUSY.find(([from, to]) => T > from + 1e-6 && T < to - 1e-6);
    if ((on = !!b)) T = b![1];
  }
  return Math.min(T, stop(i)) - 0.001;
}
/** the step a moment of the story is in */
export const stepOf = (T: number) => Math.max(0, START.findLastIndex((s) => s <= T));

/** a way round the car, when it is in the way */
export function route(a: P, b: P, T: number): P[] {
  const up = keys(RAISE, T)[0] > 100,
    R = up ? [290, 362, -36, 36] : [-46, 700, -172, 172],
    hit = (p: P, q: P) => {
      for (let i = 1; i < 40; i++) {
        const x = mix(p[0], q[0], i / 40),
          z = mix(p[1], q[1], i / 40);
        if (x > R[0] + 1 && x < R[1] - 1 && z > R[2] + 1 && z < R[3] - 1) return true;
      }
      return false;
    };
  if (!hit(a, b)) return [a, b];
  const C = [[R[0], R[2]], [R[1], R[2]], [R[1], R[3]], [R[0], R[3]]];
  let best: [number, P[]] | null = null;
  for (const c of C)
    for (const d of C) {
      const p = c === d ? [a, c, b] : [a, c, d, b];
      if (p.some((v, i) => i && hit(p[i - 1], v))) continue;
      const l = p.reduce((s, v, i) => (i ? s + Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) : 0), 0);
      if (!best || l < best[0]) best = [l, p];
    }
  return best ? best[1] : [a, b];
}

// ---- the machines, each a list of moments
export const RAISE = lay([0, [0, 7]], [3, [20.8, 7], [21.2, 14], [21.5, 14], [22.1, 0]], [5, [0.6, 0], [3.7, 245]], [6, [2.4, 245], [5, 0]]);
export const PISTON = lay(
  [0, [0, -16]],
  [3, [20.2, -16], [20.8, 7], [21.2, 14], [21.5, 14], [22.1, 0], [22.4, -16]],
  [5, [0.1, -16], [0.6, 0], [3.7, 245]],
  [6, [2.4, 245], [5, 0], [5.5, -16]],
);
export const CRANE = lay([1, [4, 490], [8.4, 0]], [2, [5.4, 0], [8.4, 900]]);
export const BOOM = lay([1, [0, 18.5]], [2, [0.4, 18.5], [3.8, -8.8], [4.6, -8.8], [5.4, 14]]);
export const DOOR_UP = lay([0, [0, 0]], [1, [0.1, 0], [1.9, 332]], [2, [8, 332], [9.8, 0]], [7, [0.5, 0], [2.7, 332]]);
export const HOOD = lay([0, [0, 56]], [1, [3.4, 56], [5.2, 84]], [2, [5.6, 84], [7.2, 56]]);
export const LAMP_X = lay(
  [0, [0, 520, 0], [5, 590, 0]],
  [3, [3, 590, 0], [5, 400, 0], [9, 260, 0], [14.6, 230, 0], [17, 520, 0], [22, 560, 0]],
  [4, [1, 440, 0], [5, 330, 0], [8, 590, 0]],
  [5, [0.2, 590, 0], [1.7, 800, -52]],
  [6, [4.4, 800, -52], [6, 640, 0], [10.6, 90, 0], [13.2, 300, 0]],
  [7, [3, 420, 0], [6, 700, 0]],
);
export const CHEST = lay([0, [0, 98, -198]], [2, [7.8, 98, -198], [8.8, 60, -90], [9.8, 0, 0]], [3, [0, 0, 0], [1, 70, -110], [1.8, 98, -198]]);
export const COAT = lay([6, [5.8, 720], [11, -40]]);
/** a part's place on the car */
const PLACE: Record<string, P> = { clip: [560, 70, 0], screen: [366, 158, 0], rear: [178, 160, 0], wheel1: HUB[1], wheel2: HUB[2], wheel3: HUB[3], wheel0: HUB[0] };
/** something the arm brings: what (o), from where it waits (and how it is turned) to its place (c), between the seconds a and b; by: how it comes in at the end; grip: where the claw holds it */
export type Brought = { o: string; from: number[]; by: P; grip: P; hold: string; a: number; b: number; c: P };
export const BRING = [
  { o: "clip", i: 3, t: [1, 4.3], from: [-185, 74, 306, 90, 0], by: [105, 26, 0], grip: [604, 128, 0], hold: "pads" },
  { o: "wheel3", i: 3, t: [5, 7.6], from: [332, 45, -174, 194, 12], by: [0, 0, -62], grip: [530, 102, -114], hold: "grab" },
  { o: "wheel1", i: 3, t: [8.3, 10.9], from: [240, 45, -178, 172, 12], by: [0, 0, -62], grip: [150, 102, -114], hold: "grab" },
  { o: "wheel2", i: 3, t: [13, 17.4], from: [-262, 47, 96, 24, 0], by: [0, 0, 58], grip: [530, 102, 114], hold: "grab" },
  { o: "screen", i: 4, t: [0.7, 3.5], from: [60, 60, 398, 90, -58], by: [0, 60, 0], grip: [362, 176, 0], hold: "pads" },
  { o: "rear", i: 4, t: [4.2, 6.6], from: [236, 56, 398, 90, 66], by: [0, 60, 0], grip: [180, 176, 0], hold: "pads" },
].map((b): Brought => ({ ...b, a: START[b.i] + b.t[0], b: START[b.i] + b.t[1], c: PLACE[b.o] }));
const wheelHow = (b: Brought) => b.o.startsWith("wheel");
export const placed = (b: Brought, p: P, yaw: number, lean: number) =>
  M4.mul(
    M4.move(...p),
    M4.mul(M4.turn([0, 1, 0], yaw), M4.mul(M4.turn(wheelHow(b) ? [1, 0, 0] : [0, 0, 1], lean), M4.move(-b.c[0], -b.c[1], -b.c[2]))),
  );
export function brought(b: Brought, T: number, raise: number) {
  const c = add(b.c, [0, raise, 0]),
    k = clamp((T - b.a) / (b.b - b.a)),
    fly = ease(clamp(k / 0.76)),
    home = ease(clamp((k - 0.76) / 0.24)),
    f = b.from,
    via = add(c, b.by),
    p = lerp(lerp([f[0], f[1], f[2]], via, fly), c, home);
  p[1] += Math.sin(Math.PI * fly) * 150;
  let yaw = f[3];
  if (yaw > 180) yaw -= 360;
  return placed(b, p, yaw * (1 - ease(clamp(k / 0.7))), f[4] * (1 - ease(clamp(k / 0.5))));
}
const gripOf = (b: Brought, T: number, raise: number) => M4.at(brought(b, T, raise), b.grip);
const PARK = [-190, 400, -90];
export function clawAt(T: number, raise: number): { p: P; hold: string; b?: Brought } {
  let was: Brought | null = null,
    next: Brought | null = null;
  for (const b of BRING) {
    if (T >= b.a && T <= b.b) return { p: gripOf(b, T, raise), hold: b.hold, b };
    if (b.b < T) was = b;
    else if (!next) next = b;
  }
  const A = was ? gripOf(was, was.b, raise) : PARK,
    B = next ? gripOf(next, next.a, raise) : PARK,
    t0 = was ? was.b : 0,
    t1 = next ? next.a : t0 + 3,
    off = was ? step(t0, t0 + 0.9, T) : 1,
    on = next ? step(t1 - 1.4, t1, T) : 0,
    mid = PARK;
  const hold = next && T > t1 - 1.6 ? next.hold : was ? was.hold : "pads";
  if (next && was && t1 - t0 < 3.2) {
    const k = ease(clamp((T - t0) / (t1 - t0))),
      p = lerp(A, B, k);
    p[1] += Math.sin(k * Math.PI) * 90;
    return { p, hold };
  }
  const p = on > 0 ? lerp(mid, B, on) : lerp(A, mid, off);
  p[1] += Math.sin(Math.PI * (on > 0 ? on : off)) * 40;
  return { p, hold };
}
/** the drive away: how far along x the car is, and how fast */
export const away = (T: number) => {
  const q = Math.max(0, T - START[7] - 3.5);
  return q < 3 ? [70 * q * q, 140 * q] : q < 8 ? [630 + 420 * (q - 3) + 14 * (q - 3) ** 2, 420 + 28 * (q - 3)] : [3080 + 560 * (q - 8), 560];
};
const laneZ = (x: number) => 150 * step(1250, 2250, x) + roadZ(x);
export function carAt(T: number, raise: number) {
  const [s] = away(T),
    x = 326 + s,
    h = Math.atan2(laneZ(x + 40) - laneZ(x - 40), 80) / RAD;
  return M4.mul(M4.move(x, raise, laneZ(x)), M4.mul(M4.turn([0, 1, 0], -h), M4.move(-326, 0, 0)));
}
