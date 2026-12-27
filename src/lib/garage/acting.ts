import { M4, RAD, add, bend, clamp, cross, dot, ease, frame, mix, mul, step, sub, unit } from "./maths";
import type { Matrix, P } from "./maths";
import { N } from "./mesh";
import { normalAt, onBody, onNose, surface } from "./car";
import { PIVOT } from "./engine";
import { STOOL } from "./room";
import { AN, ARM, EL, HJ, KN, LEG, SH, SKULL, WR, WRIST } from "./mechanic";
import { CRANE, HOOD, PACE, RAISE, START, TO_CAR, WAIT0, WAY, bodyAt, keys, plan, route, spotAt, spring, standing, stop } from "./story";
import type { Body, Plan, Spot } from "./story";

// ---- how they hold themselves. Everything is measured from their own feet, facing -x; tool hand: place, where the knuckles point, the back of the hand.
/** how they hold themselves. py px pz: the hips; tilt lean twist side: the back; yaw nod: the head; t. and f.: the tool hand and the free one (place, where the knuckles point, the back of the hand); own: 1 when the pose places the feet itself (fa fo); mask: 0 off, 1 up, 2 down */
export type Pose = {
  py: number;
  px: number;
  pz: number;
  tilt: number;
  lean: number;
  twist: number;
  side: number;
  yaw: number;
  nod: number;
  tp: P;
  tf: P;
  tb: P;
  fp: P;
  ff: P;
  fb: P;
  own: number;
  fa: number[];
  fo: number[];
  mask: number;
};
/** and what goes with it: what they hold, how lit the slate is, where it sparks (welding, a wrench on a bolt), whether paint comes out */
export type Acting = Pose & { tool: string; slate: number; arc: P | null; spin: P | null; mist: number; body: Body };
type Own = { x: number; at: (p: P) => P; dir: (d: P) => P };
/** a break at one moment: gone is how far they are out of what they were at, past(d) the same break d seconds ago */
export type Rest = { body: Body; sit: number; sip: number; gone: number; past: (d: number) => Rest };
export type Break = { go: Plan; back: Plan; dGo: number; dBack: number };

const REST = (): Pose => ({
  py: -1.5,
  px: 0,
  pz: 0,
  tilt: 1,
  lean: 2,
  twist: 0,
  side: 0,
  yaw: 0,
  nod: 4,
  tp: [-5, 95, 28],
  tf: [-0.12, -1, 0.05],
  tb: [0, 0, 1],
  fp: [-5, 95, -28],
  ff: [-0.12, -1, -0.05],
  fb: [0, 0, -1],
  own: 0,
  fa: [0, 0, 11, 0],
  fo: [0, 0, -11, 0],
  mask: 0,
});
const blend = (p: Pose, q: Partial<Pose>, e: number) => {
  if (e <= 0) return;
  const to = p as Record<string, number | number[]>;
  for (const [n, v] of Object.entries(q)) {
    const was = to[n];
    to[n] = Array.isArray(v) ? (was as number[]).map((x, i) => mix(x, v[i], e)) : mix(was as number, v, e);
  }
};
const KNEEL: Partial<Pose> = { py: -55, px: 4, tilt: 8, lean: 16, own: 1, fa: [-31, 0, 13, 0], fo: [55, 0, -11, 62] };
const SIT: Partial<Pose> = { py: -30, px: 38, tilt: -3, lean: 12, nod: 10 };
/** their own numbers for a place in the garage */
const own = (b: Body): Own => {
  const m = M4.rigid(M4.mul(M4.move(b.x, 0, b.z), M4.turn([0, 1, 0], b.head)));
  return { x: b.x, at: (p) => M4.at(m, p), dir: (d) => M4.dir(m, d) };
};
/** a place beside the car for whoever has nothing to do where they are, and how long they take there and back */
const ASIDE: Spot = [[300, 214], TO_CAR];
const WALK = 2.6;
type Act = [seconds: number, what: (p: Acting, u: number, e: number, o: Own) => void, walk?: (T: number, u: number) => Body];
/** what they do while nothing is due: how long, and how they hold themselves u seconds in; e goes from 0 to 1 and back. Some walk somewhere for it. */
export const ACTS: Record<string, Act> = {
  rest: [
    4,
    (p, u, e) => {
      p.yaw += Math.sin(u * 1.2) * 14 * e;
      p.side += Math.sin(u * 0.8) * 1.5;
    },
  ],
  think: [
    6.5,
    (p, u, e) =>
      blend(
        p,
        {
          tp: [-20, 213, 4],
          tf: [0.3, 0.95, -0.25],
          tb: [-1, 0.2, 0.3],
          fp: [-19, 158, 9],
          ff: [0, 0.1, 1],
          fb: [-1, 0, 0],
          yaw: Math.sin(u * 0.8) * 13,
          nod: 7,
          lean: 3,
        },
        e,
      ),
  ],
  slate: [
    8,
    (p, u, e) => {
      const s = Math.max(0, Math.sin(u * 2.4)),
        k = Math.sin(u * 0.9);
      p.slate = e;
      blend(
        p,
        {
          tp: [-40 - s * 5, 170 + k * 8, 9 + k * 7],
          tf: [-0.95, 0.2, -0.2],
          tb: [0.1, 0.8, 0.6],
          fp: [-24, 146, -13],
          ff: [-0.9, 0.1, 0.35],
          fb: [0, -1, 0],
          yaw: k * 5,
          nod: 15,
        },
        e,
      );
    },
  ],
  brow: [
    3.2,
    (p, u, e) =>
      blend(p, { fp: [-13, 239 + Math.sin(u * 5), -3 + Math.sin(u * 5) * 5], ff: [0.2, 0.6, 0.8], fb: [-1, 0.2, 0], nod: -4, lean: -3 }, e),
  ],
  stretch: [
    4.6,
    (p, u, e) =>
      blend(
        p,
        { tp: [4, 262, 17], tf: [0.3, 1, -0.3], tb: [1, 0, 0], fp: [4, 262, -17], ff: [0.3, 1, 0.3], fb: [1, 0, 0], lean: -11, nod: -16, py: 1 },
        e,
      ),
  ],
  wrench: [
    9.2,
    (p, u, e, o) => {
      p.tool = "wrench";
      wrenching(p, pull(u), e, o);
      p.yaw += e * look(u) * 34;
      p.nod -= e * look(u) * 12;
    },
  ],
  weld: [
    6,
    (p, u, e, o) => {
      p.tool = "torch";
      welding(p, u, e, o);
    },
  ],
  polish: [
    6.5,
    (p, u, e, o) => {
      p.tool = "cloth";
      rub(p, u, e, o);
    },
  ],
  buff: [
    12,
    (p, u, _, o) => {
      const e = step(WALK, WALK + 0.6, u) * (1 - step(11.4 - WALK, 12 - WALK, u));
      if (e > 0.2) p.tool = "cloth";
      rub(p, u, e, o);
    },
    (T, u) => {
      const s = spotAt(T);
      return u < WALK ? plan(route(s[0], ASIDE[0], T), s[1], ASIDE[1]).at(u / WALK) : u > 12 - WALK ? plan(route(ASIDE[0], s[0], T), ASIDE[1], s[1]).at((u - 12 + WALK) / WALK) : standing(ASIDE);
    },
  ],
  wheel: [
    9.5,
    (p, u, e, o) => {
      const d = step(1.5, 2.1, u) * (1 - step(7.2, 7.9, u));
      blend(p, KNEEL, d);
      p.tool = d > 0.3 ? "driver" : "";
      bolts(p, u * 0.9, step(2.3, 2.8, u) * (1 - step(6.6, 7.1, u)), o, 530);
      p.nod += d * 12;
    },
    (T, u) => {
      const s = spotAt(T),
        b: Spot = [[512, 226], TO_CAR];
      return u < 1.6
        ? plan(route(s[0], b[0], T), s[1], b[1]).at(u / 1.6)
        : u > 7.9
          ? plan(route(b[0], s[0], T), b[1], s[1]).at((u - 7.9) / 1.6)
          : standing(b);
    },
  ],
};
/** and in which order, at each step of the story */
export const IDLE = [
  ["rest", "think", "slate", "stretch"], ["rest", "slate", "think"], ["wrench", "wrench", "brow", "wrench", "slate"],
  ["rest", "slate", "wheel", "think"], ["polish", "brow", "slate", "polish", "rest"], ["weld", "weld", "brow", "weld", "rest"],
  ["polish", "think", "polish", "slate"], ["rest"],
];
/** The same where a step was left half way: what they hold in the story isn't there to go on with. */
export function idleAt(T: number): string[] {
  const [[x, z]] = spotAt(T);
  const near = keys(RAISE, T)[0] < 20 && Math.hypot(x - ASIDE[0][0], z - ASIDE[0][1]) < 460;
  return near ? ["buff", "slate", "buff", "think", "brow"] : ["slate", "think", "slate", "stretch"];
}
const pull = (t: number) => {
  const k = [[0, -1], [0.95, 1], [1.45, -1], [2.35, 1], [2.85, -1], [3.9, 1], [4.4, 1], [5.6, 0.1], [7.6, 0], [8.4, -1], [9.2, -1]];
  for (let i = 1; i < k.length; i++) if (t < k[i][0]) return mix(k[i - 1][1], k[i][1], ease((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])));
  return -1;
};
const look = (t: number) => step(4.6, 5.5, t) * (1 - step(7.4, 8.2, t));
function wrenching(p: Acting, u: number, e: number, o: Own) {
  const y = 7,
    m = M4.about(PIVOT, [0, 1, 0], -u * 15),
    at = M4.at(m, [PIVOT[0] + 48, 120, PIVOT[2] + 2]);
  at[1] += y;
  blend(
    p,
    {
      px: 7,
      py: -4,
      tilt: 15 + u * 0.7,
      lean: 18,
      twist: -u * 3,
      nod: 12,
      own: 1,
      fa: [24, 0, 13, 0],
      fo: [-21, 0, -15, 0],
      tp: o.at(at),
      tf: o.dir(M4.dir(m, [0, 0, 1])),
      tb: [0, 1, 0],
      fp: o.at([605, 91 + y, -13]),
      ff: [-1, -0.08, 0],
      fb: [0, 1, 0],
    },
    e,
  );
}
const WELD = [198, 249, 41];
function welding(p: Acting, u: number, e: number, o: Own) {
  const w = [WELD[0] + Math.sin(u * 0.9) * 22, WELD[1], WELD[2] + 2],
    f = unit([-0.1, 0.86, -0.5]),
    b = unit([1, 0.1, 0.1]),
    h = unit(cross(f, b)),
    g = sub(sub(w, mul(h, 16.4)), mul(f, 25));
  blend(
    p,
    {
      tp: o.at(g),
      tf: o.dir(f),
      tb: o.dir(b),
      fp: o.at([262, 251, 38]),
      ff: o.dir([0.1, 1, -0.3]),
      fb: o.dir([0, -0.3, 1]),
      nod: -26,
      lean: -7,
      tilt: -2,
      own: 1,
      fa: [-12, 0, 13, 0],
      fo: [14, 0, -13, 0],
    },
    e,
  );
  if (e > 0.85) p.arc = w;
}
function rub(p: Acting, u: number, e: number, o: Own) {
  const a = u * 4.2,
    x = o.x,
    front = x > 660,
    q = front
      ? onNose(56 + Math.cos(a) * 11 + Math.sin(u * 0.7) * 9, 76 + Math.sin(a) * 5)
      : onBody(clamp(x - 6 + Math.cos(a) * 15 - Math.sin(u * 0.7) * 16, 20, 610), 107 + Math.sin(a) * 9),
    s = surface(...q),
    n = normalAt(...q);
  blend(
    p,
    {
      tp: o.at(add(s, n, 8)),
      tf: o.dir(front ? [-0.7, 0.7, 0] : [0.1, 0.8, -0.6]),
      tb: o.dir(n),
      tilt: front ? 17 : 9,
      lean: (front ? 25 : 17) + Math.sin(a) * 1.5,
      nod: 13,
      twist: Math.cos(a) * 2,
      py: -5,
      own: 1,
      fa: [-14, 0, 12, 0],
      fo: [16, 0, -13, 0],
    },
    e,
  );
}
/** kneeling at a wheel, one stud after the other */
function bolts(p: Acting, u: number, e: number, o: Own, x: number) {
  const n = Math.floor(clamp((u / 0.32) % 5, 0, 4.99)),
    a = n * 144 * RAD,
    tip = [x + Math.cos(a) * 7, 47 + Math.sin(a) * 7, 129],
    f = [0, 0, -1],
    h = [0, 1, 0],
    g = sub(sub(tip, mul(h, 14)), mul(f, 28 + Math.sin(u * 40) * 0.4));
  blend(
    p,
    {
      tp: o.at(g),
      tf: o.dir(f),
      tb: o.dir(cross(h, f)),
      fp: o.at([x - 26, 84, 133]),
      ff: o.dir([-0.1, 0.5, -0.9]),
      fb: o.dir([0, 0.8, 0.5]),
      nod: 14,
      lean: 20,
    },
    e,
  );
  if (e > 0.9) p.spin = tip;
}

/** everything about them at one moment, before it is smoothed */
function acting(T: number, life: number, doing: string | null, u: number, rest: Rest | null, off = 0): Acting {
  const L = (i: number) => T - START[i],
    on = (i: number, a: number, b: number, s = 0.4) => step(a, a + s, L(i)) * (1 - step(b - s, b, L(i))),
    k = (i: number, a: number, b: number) => step(a, b, L(i));
  let b = bodyAt(T);
  const act = doing ? ACTS[doing] : null;
  if (act?.[2]) b = act[2](T, u);
  if (rest) b = rest.body;
  const p: Acting = { ...REST(), tool: "", slate: 0, arc: null, spin: null, mist: 0, body: b },
    o = own(b),
    here = rest ? 1 - rest.gone : 1;
  if (rest && !(rest.sit > 0)) p.lean += 1;
  // walking: arms against legs, hips up and down
  p.py += b.bob;
  p.pz += b.sway * 1.6;
  p.twist += b.swing * 7;
  p.tilt += b.go * 2;
  const sw = b.swing * 19;
  p.tp[0] += sw;
  p.tp[1] += Math.abs(sw) * 0.18;
  p.tf[0] -= sw * 0.022;
  p.fp[0] -= sw;
  p.fp[1] += Math.abs(sw) * 0.18;
  p.ff[0] += sw * 0.022;
  const plain = off > 0 ? Object.fromEntries(HELD.map((k) => [k, p[k as keyof Pose]])) : null;
  const grab = (e: number, both: Partial<Pose>) => blend(p, both, e),
    hands = (e: number, a: P | null, c: P | null, fa?: P, ba?: P, fc?: P, bc?: P) =>
      e > 0 &&
      grab(e, {
        ...(a ? { tp: o.at(a), tf: o.dir(fa || [0, 0, -1]), tb: o.dir(ba || [0, 1, 0]) } : {}),
        ...(c ? { fp: o.at(c), ff: o.dir(fc || fa || [0, 0, -1]), fb: o.dir(bc || ba || [0, 1, 0]) } : {}),
      });
  if (!rest || !rest.sit) {
    if (T < stop(0)) {
      const e = 1 - k(0, 6.2, 7);
      ACTS.think[1](p, life, e * (1 - on(0, 2.4, 6.4, 0.7)), o);
      ACTS.slate[1](p, L(0), on(0, 2.4, 6.4, 0.7), o);
      p.yaw += 14 * Math.sin(L(0) * 0.9) * e;
    }
    {
      const e = on(1, 3.9, 99) * (1 - k(2, 4, 4.4)) * here,
        c = keys(CRANE, T)[0],
        push = on(1, 4, 8.4, 0.5);
      if (e > 0 && L(1) > 3.6) {
        hands(e * (1 - k(2, 0, 0.4)), [c + 767, 141, 17], [c + 769, 143, -17], [-0.8, 0.1, 0.55], [0, 1, 0.1], [-1, -0.1, 0]);
        grab(push, { tilt: 9, lean: 13, nod: -2 });
      }
    }
    {
      const e = on(2, 0, 4.3);
      hands(e, [771, 150 - 6 * Math.sin(L(2) * 5), 12], [769, 143, -17], [-0.8, 0.1, 0.55], [0, 1, 0.1], [-1, -0.1, 0]);
      p.yaw -= e * 5;
      p.nod += e * 8 * k(2, 1, 3.4);
    }
    {
      const e = on(2, 9.6, 12, 0.6) * here;
      if (e > 0 && T < START[3] + 0.2) {
        p.tool = "wrench";
        wrenching(p, -1, L(2) > 11 ? 1 - k(3, 0, 0.3) : e, o);
      }
    }
    {
      const e = on(3, 1.9, 4, 0.5),
        c = Math.sin(L(3) * 4) * 5;
      grab(e, {
        tp: [-34, 196 + c, 30],
        tf: [-0.3, 1, 0],
        tb: [1, 0, 0.2],
        fp: [-34, 192 - c, -30],
        ff: [-0.3, 1, 0],
        fb: [1, 0, -0.2],
        nod: -8,
        yaw: 10 * (1 - k(3, 3, 4)),
      });
    }
    {
      const w = wheel0(T),
        e = on(3, 8.6, 11.3, 0.4);
      hands(e, [w[0] - 30, 80, 180], [w[0] - 18, 92, 163], [0.75, -0.6, -0.2], [-0.4, 0.9, 0], [0.8, -0.5, 0.1]);
      grab(e, { tilt: 12, lean: 26, nod: 10, py: -9 });
    }
    for (const [a, z, x] of [[12.1, 15.4, 150], [17.7, 20, 530]]) {
      const e = on(3, a, z, 0.6);
      grab(e, KNEEL);
      const w = x === 150 ? wheel0(T) : null;
      if (w) hands(on(3, 12.3, 13.4, 0.35), [x + 30, 82, w[2] + 14], [x - 30, 82, w[2] + 14], [0, 0.6, -0.8], [0, 0.8, 0.6]);
      const d = on(3, x === 150 ? 13.5 : a + 0.5, z - 0.6, 0.3);
      if (d > 0.1) p.tool = "driver";
      bolts(p, L(3) - a - 0.8, d, o, x);
      p.nod += e * 6;
    }
    {
      const e = on(4, 2.3, 4, 0.5);
      grab(e, {
        tp: [-36, 188 + Math.sin(L(4) * 4) * 5, 27],
        tf: [-0.4, 1, 0],
        tb: [1, 0, 0.2],
        fp: [-34, 180 - Math.sin(L(4) * 4) * 5, -27],
        ff: [-0.4, 1, 0],
        fb: [1, 0, -0.2],
        nod: -10,
      });
    }
    {
      const h = hood(T) * RAD,
        c = [414 + Math.cos(h) * 176, 122 + Math.sin(h) * 176, 78],
        e = on(4, 7.3, 8.75, 0.45);
      hands(e, c, add(c, [-40, -34, 3]), [0, 0.5, -0.9], [0, 0.9, 0.5]);
      grab(e, { lean: 7 + 12 * k(4, 8.1, 8.6), tilt: 4 });
      p.nod -= e * 14 * (1 - k(4, 8, 8.6));
    }
    {
      p.nod -= on(5, 1, 3.2) * 16;
      const y = exhaustY(T),
        e = on(5, 5.2, 9, 0.35),
        low = on(5, 5.1, 7.6, 0.7);
      hands(e, [256, y + 12, 40], [212, y + 12, 40], [0, 0.2, -1], [0, -0.9, -0.3]);
      grab(low, { py: -58, px: 12, tilt: 34, lean: 26, nod: 16, own: 1, fa: [-6, 0, 17, 0], fo: [6, 0, -17, 0] });
      const up = on(5, 7.6, 9.2, 0.5);
      grab(up, { lean: -5, nod: -22 });
    }
    p.mask = T < START[5] + 5 || T > START[6] + 1.2 ? 0 : T < START[6] ? 1 + k(5, 8.9, 9.25) : 1 + (1 - k(6, 0.1, 0.45));
    {
      const e = on(5, 8.7, 9.3, 0.25);
      grab(e, { fp: [-27, 232, -4], ff: [0.2, 1, 0.2], fb: [-1, 0, 0] });
      const w = on(5, 9.4, 12.8, 0.5);
      if (w > 0.05) p.tool = "torch";
      welding(p, L(5), w, o);
    }
    {
      const s = on(6, 5.4, 11.3, 0.4),
        y = Math.sin(L(6) * 4.2);
      if (L(6) > 5.2 && L(6) < 11.4) p.tool = "spray";
      const f = unit([-0.25, -0.05 + y * 0.12, -1]);
      hands(s, [b.x - 26, 112 + y * 26, 172], null, f, unit(cross([0, 1, 0], f)));
      p.mist = L(6) > 5.9 && L(6) < 10.9 ? 1 : 0;
      p.nod += s * (6 - y * 6);
      p.yaw -= s * 16;
      p.lean += s * 3;
      p.twist -= s * 12;
    }
    {
      const e = k(7, 1, 1.5),
        w = Math.sin(life * 7.5) * 9;
      if (L(7) > 0.9) grab(e * (1 - on(7, 4.9, 7.8, 0.5)), { tp: [-9, 258, 42 + w], tf: [0, 1, 0.02 * w], tb: [1, 0, 0], nod: -4, side: 2 });
    }
    if (plain) {
      // the story stopped in the middle of something: they let go of it
      blend(p, { ...plain, mask: Math.min(1, p.mask) }, off);
      if (off > 0.5) Object.assign(p, { tool: "", slate: 0, arc: null, spin: null, mist: 0 });
    }
    if (act && !rest) act[1](p, u, step(0.05, 0.75, u) * (1 - step(act[0] - 0.75, act[0] - 0.05, u)), o);
    if ((rest || (doing && doing !== "weld")) && T >= stop(5) - 0.01 && T < START[6]) p.mask = 1;
  }
  if (rest) {
    blend(p, SIT, rest.sit);
    const sip = rest.sit * rest.sip;
    if (rest.sit > 0.3) p.tool = "mug";
    blend(p, { tp: [2, 122, 17], tf: [-0.7, 0.05, -0.7], tb: [-0.6, 0.1, 0.7], fp: [7, 108, -17], ff: [-1, -0.2, 0.2], fb: [0, 1, 0] }, rest.sit);
    blend(p, { tp: [2, 190, 6], nod: -2 }, sip);
    p.yaw += rest.sit * Math.sin(life * 0.5) * 12;
  }
  return p;
}
export const wheel0 = (T: number) => {
  const u = T - START[3],
    x = u < 9.2 ? WAIT0[0] : mix(WAIT0[0], 150, glideWalk((u - 9.2) / 2)),
    z = mix(WAIT0[1], 114, step(12.7, 13.3, u));
  return [x, 47, z];
};
const glideWalk = (q: number) => {
  const w = WAY[6].plan.at(clamp(q));
  return clamp((w.x + 122) / 210);
};
export const hood = (T: number) => {
  const q = T - START[4];
  return q < 8.2 ? keys(HOOD, T)[0] : q < 8.75 ? 56 * (1 - ((q - 8.2) / 0.55) ** 2) : Math.abs(spring(q - 8.75, 2, 18, 9));
};
export const exhaustY = (T: number) => {
  const u = T - START[5];
  return mix(-9, keys(RAISE, T)[0], u < 5 ? 0 : step(6.3, 8.3, u));
};

const HELD = Object.keys(REST());
/** people don't jump between poses: what is drawn is the average of the last third of a second */
export function pose(T: number, life: number, doing: string | null, u: number, rest: Rest | null, off = 0): Acting {
  const n = 6,
    l: Acting[] = [];
  for (let i = 0; i < n; i++) {
    const back = i * 0.06;
    l.push(acting(doing || rest ? T : Math.max(0, T - back), life, doing, Math.max(0, u - (doing ? back : 0)), rest && (i ? rest.past(back) : rest), off));
  }
  const p = l[0];
  if (doing && u < 0.3) return p;
  // the held numbers are all alike, so they are gone through by name
  const all = l as unknown as Record<string, number | number[]>[],
    to = all[0];
  for (const key of HELD) {
    const v = to[key];
    to[key] = Array.isArray(v) ? v.map((_, i) => all.reduce((s, q) => s + (q[key] as number[])[i], 0) / n) : all.reduce((s, q) => s + (q[key] as number), 0) / n;
  }
  return p;
}
/** from how they hold themselves to where every bone is */
export function skeleton(B: Matrix[], p: Acting) {
  const b = p.body,
    R = M4.mul(M4.move(b.x, 0, b.z), M4.turn([0, 1, 0], b.head)),
    pelvis = M4.mul(R, M4.mul(M4.move(p.px, p.py, p.pz), M4.about([0, 108, 0], [0, 0, 1], p.tilt))),
    trunk = M4.mul(
      pelvis,
      M4.mul(M4.about([0, 124, 0], [0, 0, 1], p.lean), M4.mul(M4.about([0, 124, 0], [0, 1, 0], p.twist), M4.about([0, 124, 0], [1, 0, 0], p.side))),
    );
  B[N.pelvis] = pelvis;
  B[N.trunk] = trunk;
  B[N.head] = M4.mul(trunk, M4.mul(M4.about(SKULL, [0, 1, 0], p.yaw - p.twist * 0.7), M4.about(SKULL, [0, 0, 1], p.nod - (p.tilt + p.lean) * 0.62)));
  B[N.mask] = M4.mul(B[N.head], M4.about(add(SKULL, [1, 19, 0]), [0, 0, 1], -82 * (1 - clamp(p.mask - 1))));
  for (const k of [0, 1]) {
    const f = unit(M4.dir(R, k ? p.ff : p.tf));
    let y = M4.dir(R, k ? p.fb : p.tb);
    y = unit(sub(y, mul(f, dot(y, f))));
    const z = mul(f, -1),
      M = k ? M4.basis(z, y, cross(z, y), M4.at(R, p.fp)) : M4.basis(cross(y, z), y, z, M4.at(R, p.tp)),
      w = M4.at(M, WRIST[k]);
    let s = M4.at(trunk, SH[k]);
    const up = clamp((w[1] - s[1]) / 90 + 0.45);
    s = add(s, M4.dir(trunk, [-2 * up, 7.5 * up, k ? 2.5 * up : -2.5 * up]));
    const pole = M4.dir(R, [0.45, -0.75, k ? -0.62 : 0.62]),
      q = bend(s, w, pole, ARM),
      v0 = sub(EL[k], SH[k]),
      u0 = unit(sub(WR[k], SH[k])),
      n0 = cross(unit(sub(v0, mul(u0, dot(v0, u0)))), u0),
      gap = sub(q.end, w);
    M[12] += gap[0];
    M[13] += gap[1];
    M[14] += gap[2];
    B[[N.uA, N.uB][k]] = M4.mul(frame(s, q.mid, q.n), M4.rigid(frame(SH[k], EL[k], n0)));
    B[[N.fA, N.fB][k]] = M4.mul(frame(q.mid, q.end, q.n), M4.rigid(frame(EL[k], WR[k], n0)));
    B[[N.hA, N.hB][k]] = M;
    // the leg: the foot where it was put down, or where the pose wants it
    const own_ = k ? p.fo : p.fa,
      g = M4.at(R, [own_[0], 0, own_[2]]),
      t = b.feet[k],
      e = clamp(p.own),
      foot = {
        x: mix(t.x, g[0], e),
        z: mix(t.z, g[2], e),
        lift: mix(t.lift, own_[1], e) + Math.sin(Math.PI * e) * 3,
        pitch: mix(t.pitch, own_[3], e),
        yaw: t.yaw,
      },
      c = Math.cos(foot.pitch * RAD),
      s_ = Math.sin(foot.pitch * RAD),
      toe = foot.pitch > 0 ? [18 * c - 11.5 * s_ - 18, 18 * s_ + 11.5 * c - 11.5] : [-8 * c - 11.5 * s_ + 8, -8 * s_ + 11.5 * c - 11.5],
      F = M4.turn([0, 1, 0], foot.yaw),
      off = M4.dir(F, [toe[0], 0, 0]),
      a = [foot.x + off[0], AN[k][1] + foot.lift + toe[1], foot.z + off[2]],
      h = M4.at(pelvis, HJ[k]),
      K = bend(h, a, M4.dir(R, [-1, 0.05, k ? -0.22 : 0.22]), LEG),
      w0 = sub(KN[k], HJ[k]),
      t0 = unit(sub(AN[k], HJ[k])),
      m0 = cross(unit(sub(w0, mul(t0, dot(w0, t0)))), t0);
    B[[N.tA, N.tB][k]] = M4.mul(frame(h, K.mid, K.n), M4.rigid(frame(HJ[k], KN[k], m0)));
    B[[N.sA, N.sB][k]] = M4.mul(frame(K.mid, K.end, K.n), M4.rigid(frame(KN[k], AN[k], m0)));
    B[[N.ftA, N.ftB][k]] = M4.mul(M4.move(...K.end), M4.mul(F, M4.mul(M4.turn([0, 0, 1], foot.pitch), M4.move(-AN[k][0], -AN[k][1], -AN[k][2]))));
  }
  B[N.slate] = M4.mul(R, M4.mul(M4.move(-52, 170, 2), M4.turn([0, 0, 1], -14)));
}
// the break: over to the stool, down, and back when the timer goes on
const BY_STOOL = add([STOOL[0], 0, STOOL[1]], unit([-0.55, 0, 0.84]), 38);
const SEAT: Spot = [[BY_STOOL[0], BY_STOOL[2]], [-0.55, 0.84]];
export function breakOf(T: number): Break {
  const s = spotAt(T),
    go = plan(route(s[0], SEAT[0], T), s[1], SEAT[1]),
    back = plan(route(SEAT[0], s[0], T), SEAT[1], s[1]);
  return { go, back, dGo: go.L / PACE + 0.4, dBack: back.L / PACE + 0.4 };
}
/** how a break looks: phase go, sit or back, u seconds into it */
export function resting(brk: Break, phase: "go" | "sit" | "back", u: number): Rest {
  const seat = standing(SEAT),
    r =
      phase === "go"
        ? { body: brk.go.at(u / brk.dGo), sit: 0, sip: 0 }
        : phase === "sit"
          ? { body: seat, sit: step(0, 0.8, u), sip: step(2, 2.6, u % 9) * (1 - step(4, 4.6, u % 9)) }
          : u < 0.8
            ? { body: seat, sit: 1 - step(0, 0.8, u), sip: 0 }
            : { body: brk.back.at((u - 0.8) / brk.dBack), sit: 0, sip: 0 };
  return {
    ...r,
    gone: phase === "go" ? step(0, 0.4, u) : phase === "sit" ? 1 : 1 - step(brk.dBack + 0.4, brk.dBack + 0.8, u),
    past: (d) => resting(brk, phase, Math.max(0, u - d)),
  };
}
