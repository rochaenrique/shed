import { M4, RAD, add, bend, clamp, frame, step } from "./maths";
import type { Matrix, P } from "./maths";
import { BONES, N } from "./mesh";
import { HINGE, HUB } from "./car";
import { LAMP } from "./room";
import {
  BOOM,
  BRING,
  CHEST,
  COAT,
  CRANE,
  DOOR_UP,
  LAMP_X,
  PISTON,
  RAISE,
  START,
  WAIT0,
  away,
  brought,
  carAt,
  clawAt,
  keys,
  lay,
  placed,
  spring,
  stop,
} from "./story";
import { exhaustY, hood, pose, skeleton, wheel0 } from "./acting";
import type { Acting, Rest } from "./acting";

export type World = {
  /** where every bone is */
  B: Matrix[];
  /** how much of every part shows, 0 to 1; open: how far up the door is */
  show: Record<string, number>;
  p: Acting;
  /** how high the lift has the car */
  raise: number;
  car: Matrix;
  /** how far it has driven, and how fast it goes */
  gone: number;
  speed: number;
  /** how far along the car the new paint is */
  coat: number;
  tail: number;
  head: number;
  beam: number;
  /** how bright the lamps are */
  power: number;
  arc: P | null;
};
type Doing = { doing?: string | null; u?: number; rest?: Rest | null; power?: number; /** 0 to 1: how far they have let go of what the story has them at */ off?: number };
/** the whole garage at one moment. T: where the story is; life: seconds that only keep things breathing; doing: what they are at meanwhile, u seconds in */
export function world(T: number, life: number, { doing = null, u = 0, rest = null, power = 1, off = 0 }: Doing = {}): World {
  const B = Array.from({ length: BONES }, M4.id),
    show: Record<string, number> = {},
    L = (i: number) => T - START[i],
    k = (i: number, a: number, b: number) => step(a, b, L(i)),
    base = keys(RAISE, T)[0],
    bounce = spring(L(3) - 22.1, 3.4) + spring(L(6) - 5, 4) + spring(L(4) - 8.75, 1.4, 20) + spring(L(7) - 1.9, 1.2, 24, 5),
    raise = base - bounce,
    [gone, speed] = away(T),
    idling = L(7) > 1.9 ? Math.sin(life * 61) * 0.3 : 0;
  const car = M4.mul(
    carAt(T, raise + idling),
    M4.about([326, 30, 0], [0, 0, 1], L(7) > 3.5 ? 0.7 * step(0, 0.6, L(7) - 3.5) * (1 - step(2.6, 3.4, L(7) - 3.5)) : 0),
  );
  B[N.car] = car;
  B[N.hood] = M4.mul(car, M4.about(HINGE, [0, 0, 1], hood(T)));
  B[N.panes] = M4.mul(car, M4.move(0, -47 * (1 - k(4, 6.7, 7.8)), 0));
  B[N.steer] = car;
  // the hoist and the engine
  const cx = keys(CRANE, T)[0],
    a = keys(BOOM, T)[0],
    P = [727, 262, 0],
    C = M4.move(cx, 0, 0),
    boom = M4.about(P, [0, 0, 1], -a),
    tip = M4.at(boom, [497, 262, 0]),
    since = L(1) - 8.3,
    sw =
      since < 0 ? 1.6 * Math.sin(life * 2.2) - 2.5 * k(1, 4, 5) : 4.6 * Math.exp(-0.5 * since) * Math.cos(2.5 * since) + Math.sin(life * 1.3) * 0.25,
    still = 1 - k(2, 1.2, 3.2);
  B[N.crane] = C;
  B[N.boom] = M4.mul(C, boom);
  B[N.ram] = M4.mul(
    C,
    M4.about(
      [716, 114, 0],
      [0, 0, 1],
      (Math.atan2(M4.at(boom, [656, 258, 0])[1] - 114, M4.at(boom, [656, 258, 0])[0] - 716) - Math.atan2(258 - 114, 656 - 716)) / RAD,
    ),
  );
  B[N.hook] = M4.mul(C, M4.mul(M4.move(tip[0] - 497, tip[1] - 262, 0), M4.about([497, 262, 0], [0, 0, 1], sw * still)));
  const hung = L(2) < 3.9;
  B[N.engine] = hung ? M4.mul(B[N.hook], M4.move(0, 42, 0)) : car;
  show.engine = L(1) > 0 ? 1 : 0;
  show.crane = show.sling = L(1) > 0 && L(2) < 8.5 ? 1 : 0;
  if (L(2) > 4.2) show.sling = 0;
  show.hoses = L(2) > 6 ? 1 : 0;
  // the parts, brought or not yet
  for (const b of BRING) {
    const n = b.o,
      id = N[n.startsWith("wheel") ? "w" + n[5] : n];
    B[id] = T >= b.b ? car : T <= b.a ? placed(b, b.from.slice(0, 3), b.from[3], b.from[4]) : brought(b, T, raise);
    show["g:" + n] = 1 - step(b.b - 0.9, b.b, T);
  }
  {
    const w = wheel0(T),
      h = HUB[0];
    B[N.w0] =
      L(3) > 13.3
        ? car
        : M4.mul(
            M4.move(w[0], w[1] + (L(3) > 12.7 ? 7 * step(12.7, 13.3, L(3)) : 0), w[2]),
            M4.mul(M4.turn([0, 0, 1], -(w[0] - WAIT0[0]) / 46.3 / RAD), M4.move(-h[0], -h[1], -h[2])),
          );
    show["g:wheel0"] = 1 - step(12.4, 13.3, L(3));
  }
  if (T > stop(3) - 3) {
    const droop = -clamp((base - 14) / 2, 0, 9) + bounce * 0.8;
    for (let j = 0; j < 4; j++) B[N["w" + j]] = M4.mul(car, M4.mul(M4.move(0, droop, 0), M4.about(HUB[j], [0, 0, 1], -gone / 46.3 / RAD)));
  }
  show["g:engine"] = 0.42 * (1 - k(2, 1.6, 3.6));
  show["g:exhaust"] = (1 - k(5, 6.8, 8.2)) * 0.8;
  const appear = T < stop(0) ? (q: number) => k(0, 1 + q, 2.2 + q) : () => 1;
  for (const [n, q] of [
    ["clip", 3], ["engine", 2.4], ["screen", 1.6], ["rear", 0.4], ["exhaust", 0.2], ["wheel0", 0.3], ["wheel1", 0.3], ["wheel2", 2.8],
    ["wheel3", 2.8],
  ] as const)
    show["g:" + n] = (show["g:" + n] ?? 1) * appear(q);
  B[N.exhaust] = L(5) > 8.3 ? car : M4.move(0, exhaustY(T), 0);
  show.panes = L(4) > 6.6 ? 1 : 0;
  {
    const f = k(3, 21.2, 21.5);
    show.stands = f < 1 ? 1 : 0;
    const s = (47 / 40) * (1 - 0.8 * f),
      m = M4.id();
    m[5] = s;
    B[N.stands] = m;
  }
  B[N.piston] = M4.move(0, keys(PISTON, T)[0], 0);
  {
    const [x, z] = keys(CHEST, T);
    B[N.chest] = M4.move(x, 0, z);
  }
  {
    const h = keys(DOOR_UP, T)[0];
    B[N.door] = M4.move(0, h, 0);
    show.door = 1;
    show.open = h;
  }
  {
    const [x, tilt] = keys(LAMP_X, T),
      m = M4.mul(M4.move(x - LAMP[0], 0, 0), M4.about([LAMP[0], 760, LAMP[2]], [0.3, 0, 1], Math.sin(life * 0.9) * 0.55 * (tilt ? 0.3 : 1)));
    B[N.lamp] = tilt ? M4.mul(m, M4.about([LAMP[0], LAMP[1] + 48, LAMP[2]], [0, 0, 1], tilt)) : m;
  }
  {
    const c = clawAt(T, raise),
      S0 = [clamp(c.p[0] - 150, -250, 860), 440, clamp(c.p[2] - 60, -210, 390)],
      w = add(c.p, [0, 26, 0]),
      q = bend(S0, w, [-1, 0.6, -0.3], [200, 200]),
      n0 = [0, 0, 1];
    B[N.bridge] = M4.move(S0[0], 0, 0);
    B[N.trolley] = M4.move(S0[0], 0, S0[2]);
    B[N.arm1] = M4.mul(frame(S0, q.mid, q.n), M4.rigid(frame([0, 440, 0], [200, 440, 0], n0)));
    B[N.arm2] = M4.mul(frame(q.mid, q.end, q.n), M4.rigid(frame([200, 440, 0], [400, 440, 0], n0)));
    let yaw = 0;
    if (c.b) {
      const m = brought(c.b, T, raise);
      yaw = -Math.atan2(m[2], m[0]) / RAD;
    }
    B[N.claw] = M4.mul(M4.move(...q.end), M4.turn([0, 1, 0], yaw));
    show.pads = c.hold === "pads" ? 1 : 0;
    show.grab = c.hold === "grab" ? 1 : 0;
  }
  const p = pose(T, life, doing, u, rest, off);
  skeleton(B, p);
  for (const t of ["wrench", "driver", "torch", "spray", "cloth"]) show["t:" + t] = p.tool === t ? 1 : 0;
  show.mug = p.tool === "mug" ? 1 : 0;
  show.mugThere = 1 - show.mug;
  show.mask = p.mask > 0.5 ? 1 : 0;
  show.slate = p.slate || 0;
  show.man = 1;
  const flick = (i: number, at: number) => {
    const q = L(i) - at;
    return q < 0 ? 0 : q < 0.5 ? (Math.sin(q * 60) > 0 ? 0.8 : 0.1) : 1;
  };
  const beam = k(7, 1.9, 2.3);
  show.beams = beam;
  const lights = T < stop(0) ? (L(0) < 0.5 ? 0.12 : L(0) < 1.1 ? (Math.sin(L(0) * 47) > 0 ? 0.8 : 0.25) : 1) : 1;
  return {
    B,
    show,
    p,
    raise,
    car,
    gone,
    speed,
    coat: T < START[6] ? 720 : keys(COAT, T)[0],
    tail: flick(6, 11.6),
    head: flick(6, 13.2),
    beam,
    power: power * lights,
    arc: p.arc,
  };
}

// ---- where the camera is: how far round, how high, how far away, and what it looks at
export const SHOTS = lay(
  [0, [0, -24, 7, 1240, 330, 128, 0], [6.6, 22, 11, 1190, 410, 134, 0]],
  [1, [0.2, 22, 11, 1190, 410, 134, 0], [2.6, -36, 12, 1260, 640, 140, 0], [6, -30, 13, 1240, 600, 146, 0], [9, 22, 14, 1010, 560, 158, 0]],
  [2, [3.6, 26, 17, 780, 540, 132, 0], [5, 20, 14, 960, 580, 136, 0], [7.4, -22, 12, 1120, 600, 132, 0], [10.8, 31, 12, 1060, 455, 136, 0]],
  [
    3, [2.2, 18, 14, 1290, 360, 140, 0], [4.2, 22, 12, 1160, 430, 130, 0], [7.8, -8, 11, 1180, 160, 118, 0],
    [11.4, 4, 9, 980, 130, 100, 40], [12.6, 16, 7, 640, 160, 92, 90], [14.8, 20, 7, 640, 160, 92, 90], [17.4, 34, 8, 680, 500, 92, 90],
    [19.4, 36, 8, 720, 500, 92, 80], [22.2, 31, 11, 1160, 430, 122, 0],
  ],
  [4, [2.4, 20, 14, 980, 420, 142, 0], [5.6, -30, 15, 1020, 290, 142, 0], [7.6, 32, 11, 880, 510, 138, 0], [10.6, 30, 11, 1120, 440, 124, 0]],
  [5, [2.6, 24, 6, 1420, 370, 205, 0], [5.8, 15, 3, 900, 280, 165, 10], [9.4, 22, 1.8, 600, 262, 196, 20]],
  [
    6, [0.6, 24, 3, 800, 290, 190, 10], [3.4, 28, 8, 1360, 400, 175, 0], [6, 18, 9, 1080, 470, 118, 0], [10.6, -16, 9, 1080, 200, 112, 0],
    [13.4, 32, 9, 1130, 340, 116, 0],
  ],
  [7, [0.8, 32, 9, 1130, 345, 116, 0], [3, 12, 9, 1330, 400, 124, 0], [6.4, -36, 10, 1240, 740, 126, 0]],
);
/** and during a break: whoever sits there is behind the engine hoist at one step */
export const REST_SHOT = (i: number) => (i === 2 ? [-24, 12, 1020, 600, 112, -40] : [17, 11, 1010, 560, 116, -40]);
