import { M4, TAU, add, clamp, ease, lerp, mix, rnd, seed, step, unit } from "./maths";
import type { P } from "./maths";
import { N, bag, other, pen } from "./mesh";
import type { Pen } from "./mesh";
import { U, surface } from "./car";
import { CAR_STEPS } from "@/logic/car-steps";
import { START, stop } from "./story";
import type { World } from "./world";

// ---- lines that live for one picture only: sparks, mist, smoke, the ring that fills with the hours
const RINGS = Array.from({ length: 181 }, (_, i) => {
  const a = (i / 180) * TAU,
    c = Math.cos(a),
    s = Math.sin(a),
    r = (Math.abs(c) ** 3.4 + Math.abs(s) ** 3.4) ** (-1 / 3.4);
  return [326 + c * r * 424, 0.8, s * r * 204];
});
/** hoops round the car, each with its x */
const HOOPS = Array.from({ length: 40 }, (_, i): [number, P[]] => {
  const u = mix(1.2, U - 1.2, i / 39),
    l: P[] = [];
  for (let v = 0; v <= 20; v++) l.push(surface(u, v / 2));
  return [
    l[10][0],
    [
      ...l, ...other(l.slice(0, -1).reverse()),
    ],
  ];
});
/** hours: how full the ring on the floor is, in percent */
export function effects(T: number, life: number, S: World, hours: number) {
  const D = bag(),
    o: Pen = { to: D, part: "fx", bone: 0, twice: false, over: 0 },
    L = (i: number) => T - START[i],
    line = (pts: P[], q: Pen) => pen(pts, { ...o, ...q }),
    any = () => rnd() * 2 - 1;
  seed(Math.floor(life * 12) + 7);
  // the ring on the floor
  const a = (T < START[7] ? step(0.4, 2.2, L(0)) : 1 - step(0.2, 1.2, L(7))) * (S.power * 0.6 + 0.4);
  if (a > 0.01) {
    const n = Math.round(clamp(hours / 100) * 180);
    line(RINGS, { c: "cyan", w: 0.6, a: 0.28 * a, gap: 16 });
    if (n > 0) line(RINGS.slice(0, n + 1), { c: "cyan", w: 1.9, a: 0.95 * a, gap: 16, twice: true, wob: 0.7 });
    for (const { at } of CAR_STEPS.slice(1)) {
      const p = RINGS[Math.round(at * 1.8)],
        q = add(p, [(p[0] - 326) * 0.035, 0, p[2] * 0.06]);
      line([p, q], { c: "cyan", w: 1.1, a: (hours >= at ? 1 : 0.5) * a });
    }
  }
  // the first look: a hoop of light goes along the car and leaves the missing parts behind it
  if (T < stop(0)) {
    const x = mix(-30, 700, ease(clamp((L(0) - 0.9) / 4))),
      f = step(0.7, 1.1, L(0)) * (1 - step(4.6, 5, L(0)));
    if (f > 0)
      for (const [d, w] of [[0, 1.8], [-16, 0.8], [-34, 0.5]]) {
        const h = HOOPS.reduce((b, q) => (Math.abs(q[0] - x - d) < Math.abs(b[0] - x - d) ? q : b));
        line(
          h[1].map((p) => add(add(p, [0, S.raise, 0]), unit([0, p[1] - 90, p[2]]), 5)),
          { c: "cyan", w, a: f, gap: 12 },
        );
      }
  }
  const sparks = (p: P, n: number, far: number, c: Pen["c"], up = 0.3) => {
    for (let i = 0; i < n; i++) {
      const d = unit([any(), any() + up, any() + 0.3]),
        r = far * (0.2 + rnd() * 0.8),
        q = add(p, d, r * 0.35),
        z = add(add(q, d, r * 0.5), [0, -r * r * 0.0016, 0]);
      line([q, lerp(q, z, 0.5), z], { c, w: 0.5 + rnd() * 0.8, a: 0.6 + rnd() * 0.4, gap: 4, wob: 0.3 });
    }
  };
  if (S.arc) {
    sparks(S.arc, 15, 70, "warm", -0.5);
    for (let i = 0; i < 9; i++) {
      const a = rnd() * TAU,
        r = 7 + rnd() * 17;
      line([S.arc, add(S.arc, [Math.cos(a) * r, Math.sin(a) * r, any() * r])], { c: "blue", w: 1.7, a: 0.95 });
    }
    line([add(S.arc, [-2.4, 0, 0]), add(S.arc, [2.4, 0, 0])], { c: "white", w: 7 });
  }
  if (S.p.spin && Math.sin(life * 9) > -0.2) sparks(S.p.spin, 6, 30, "warm", 0.6);
  if (S.p.mist) {
    const m = S.B[N.hA],
      tip = M4.at(m, [12, 0, -18]),
      f = M4.dir(m, [0, 0, -1]),
      l = Math.max(12, tip[2] - 128);
    for (let i = 0; i < 16; i++) {
      const s = [any() * 0.42, any() * 0.42, 0],
        q = add(add(tip, f, 5 + rnd() * 6), s, 6),
        z = add(add(tip, f, l * (0.6 + rnd() * 0.42)), s, l * 0.9);
      line([q, z], { c: "cream", w: 0.8 + rnd() * 1.6, a: 0.1 + rnd() * 0.16, gap: 6 });
    }
    for (let i = 0; i < 5; i++) {
      const c = add(add(tip, f, l * (0.7 + rnd() * 0.3)), [any() * 34, any() * 30, 4]),
        r = 5 + rnd() * 10;
      line(
        Array.from({ length: 9 }, (_, k) => add(c, [Math.cos(k * 0.75) * r, Math.sin(k * 0.75) * r, 0])),
        { c: "cream", w: 0.8, a: 0.22, gap: 5 },
      );
    }
  }
  // the lamps, when they look at you
  if (S.head > 0.5 && S.beam > 0.5)
    for (const s of [-1, 1]) {
      const c = M4.at(S.car, [612, 88, s * 90]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2,
          r = 9 + rnd() * (i % 2 ? 12 : 30);
        line([add(c, [6, Math.sin(a) * 5, Math.cos(a) * 5]), add(c, [6, Math.sin(a) * r, Math.cos(a) * r])], { c: "warm", w: 1.1, a: 0.7 });
      }
    }
  // breath of the engine
  if (L(7) > 1.9 && L(7) < 16)
    for (const z of [-62, 62])
      for (let i = 0; i < 4; i++) {
        const q = (life * 1.3 + i / 4 + (z > 0 ? 0.1 : 0)) % 1,
          c = add(M4.at(S.car, [6, 33, z]), [-20 * q * (1 + S.speed * 0.004) - 6, 16 * q, any() * 3]),
          r = 3 + q * 13;
        line(
          Array.from({ length: 8 }, (_, k) => add(c, [Math.cos(k * 0.8 + i) * r, Math.sin(k * 0.8 + i) * r * 0.8, Math.sin(k) * 2])),
          { c: "cream", w: 1, a: 0.5 * (1 - q), gap: 4 },
        );
      }
  if (S.show.mug)
    for (let i = 0; i < 2; i++) {
      const c = M4.at(S.B[N.hA], [6, 1.4, -8]);
      line(
        Array.from({ length: 9 }, (_, k) => add(c, [Math.sin(k * 0.9 + life * 2.4 + i * 2) * (1 + k * 0.35) + i * 3 - 1.5, 13 + k * 2.6, 0])),
        { c: "cream", w: 0.8, a: 0.42, gap: 2.5 },
      );
    }
  return D;
}
