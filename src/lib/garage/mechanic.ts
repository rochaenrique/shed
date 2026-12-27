import { M4, TAU, add, bone, carve, clamp, dot, egg, len, lerp, melt, mix, step, sub, tab, unit } from "./maths";
import type { P } from "./maths";
import { N, as, block, box8, curve, cyl, lathe, pen, put, tube, turned } from "./mesh";
import type { Mesh, Pen } from "./mesh";

// ---- the mechanic: soft volumes melted together, turned into a surface, then hung on joints
/** the surface where f is zero, found on a grid; blocks far from it are skipped */
function skin(f: (p: P) => number, lo: P, hi: P, c: number): Mesh {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / c / 6) * 6 + 1),
    val = new Float32Array(n[0] * n[1] * n[2]).fill(9),
    id = (x: number, y: number, z: number) => x + n[0] * (y + n[1] * z),
    P = (x: number, y: number, z: number) => [lo[0] + x * c, lo[1] + y * c, lo[2] + z * c],
    live: P[] = [],
    B = 6;
  for (let z = 0; z < n[2] - 1; z += B)
    for (let y = 0; y < n[1] - 1; y += B)
      for (let x = 0; x < n[0] - 1; x += B) {
        const d = f(P(x + B / 2, y + B / 2, z + B / 2));
        if (Math.abs(d) < c * B * 1.25) live.push([x, y, z]);
        else
          for (let k = 0; k <= B; k++)
            for (let j = 0; j <= B; j++)
              for (let i = 0; i <= B; i++) {
                const q = id(x + i, y + j, z + k);
                if (val[q] === 9) val[q] = d > 0 ? 8 : -8;
              }
      }
  for (const [x, y, z] of live)
    for (let k = 0; k <= B; k++)
      for (let j = 0; j <= B; j++)
        for (let i = 0; i <= B; i++) {
          const q = id(x + i, y + j, z + k);
          if (Math.abs(val[q]) >= 8) val[q] = f(P(x + i, y + j, z + k));
        }
  const o: Mesh = { p: [], n: [], i: [] },
    vert = new Map<number, number>(),
    cell = (x: number, y: number, z: number) => {
      const key = id(x, y, z);
      let v = vert.get(key);
      if (v !== undefined) return v;
      let s = [0, 0, 0],
        m = 0;
      const C = (i: number, j: number, k: number) => val[id(x + i, y + j, z + k)];
      for (let a = 0; a < 8; a++)
        for (const b of [1, 2, 4]) {
          if (a & b) continue;
          const p = [a & 1, (a >> 1) & 1, a >> 2],
            q = [(a | b) & 1, ((a | b) >> 1) & 1, (a | b) >> 2],
            u = C(p[0], p[1], p[2]),
            w = C(q[0], q[1], q[2]);
          if (u > 0 === w > 0) continue;
          s = add(s, lerp(p, q, u / (u - w)));
          m++;
        }
      const p = add([lo[0] + x * c, lo[1] + y * c, lo[2] + z * c], s, c / (m || 1));
      const e = c * 0.7,
        gr = (p: P) => [
          f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]),
          f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e]),
        ];
      o.p.push(p);
      o.n.push(unit(gr(p)));
      v = o.p.length - 1;
      vert.set(key, v);
      return v;
    };
  for (const [bx, by, bz] of live)
    for (let z = bz; z < bz + B; z++)
      for (let y = by; y < by + B; y++)
        for (let x = bx; x < bx + B; x++) {
          const a = val[id(x, y, z)] > 0;
          [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(([i, j, k], ax) => {
            const b = val[id(x + i, y + j, z + k)] > 0;
            if (a === b) return;
            const u = (ax + 1) % 3,
              w = (ax + 2) % 3,
              at = [x, y, z];
            if (!at[u] || !at[w]) return;
            const q = (du: number, dw: number) => {
                const r = at.slice();
                r[u] -= du;
                r[w] -= dw;
                return cell(r[0], r[1], r[2]);
              },
              v = [q(1, 1), q(0, 1), q(0, 0), q(1, 0)];
            o.i.push(...(b ? [v[0], v[1], v[2], v[0], v[2], v[3]] : [v[0], v[2], v[1], v[0], v[3], v[2]]));
          });
        }
  return o;
}

// They are modelled standing up, facing the tail (-x), feet at the origin, arms a little away from the body. Their left (+z) hand holds the tools.
const HIP = [0, 118, 0];
const NECK = [0, 212, 0];
export const SH = [[0.8, 191, 21], [0.8, 191, -21]];
export const ARM = [47, 43];
export const LEG = [47.05, 47.5];
export const HJ = [[0, 108, 9.5], [0, 108, -9.5]];
export const SKULL = [-3.1, 218.2, 0];
export const EL = SH.map((s, k) => add(s, unit([0.12, -0.8, k ? -0.55 : 0.55]), ARM[0]));
export const WR = EL.map((e, k) => add(e, unit([-0.35, -0.85, k ? -0.3 : 0.3]), ARM[1]));
export const KN = HJ.map((h, k) => add(h, unit([-1.5, -47, k ? -1.5 : 1.5]), LEG[0]));
export const AN = KN.map((h) => add(h, unit([2, -47.4, 0]), LEG[1]));
// where a hand's wrist is, from the middle of its grip. Tool hand: x to the thumb, y the back of the hand, -z where the knuckles point. The free one: -x along the fingers, y the back.
export const WRIST = [[-8, 5.4, 10], [8.6, 3.4, 0]];
export function mechanic() {
  const wide = tab([[-0.3, 20], [0, 18.6], [0.3, 18.8], [0.62, 22.6], [0.82, 22], [0.96, 14], [1.1, 9]]),
    deep = tab([[-0.3, 15.5], [0, 13.4], [0.3, 13.6], [0.62, 16], [0.82, 14.6], [0.96, 10.5], [1.1, 8.5]]),
    tOf = (p: P) => (p[1] - HIP[1]) / 94;
  const trunk = (p: P, more = 0) => {
    const t = tOf(p),
      x = p[0] - Math.sin(clamp(t) * Math.PI) * 2.2,
      w = wide(t) + more,
      d = deep(t) + more,
      k = Math.hypot(x / d, p[2] / w);
    return (k - 1) * Math.min(w, d) * 0.92;
  };
  const fold = (p: P, a: number, b: number) =>
    Math.sin(p[0] * 0.21 + p[1] * 0.33 + Math.sin(p[2] * 0.16 + p[1] * 0.07) * 2.2) * a +
    Math.sin(p[1] * 0.52 - p[0] * 0.3 + p[2] * 0.23 + Math.sin(p[0] * 0.13) * 1.7) * b;
  const sleeve = (p: P, k: number) => {
    const s = SH[k],
      d = unit(sub(EL[k], s));
    return Math.max(bone(p, s, add(s, d, 34), 10.4, 9.6), dot(sub(p, s), d) - 29);
  };
  const shirt = (p: P) => {
    const t = tOf(p);
    let d = Math.max(trunk(p, 1.7 * step(0.3, 0.02, t)), -(t + 0.02) * 94, (t - 1.07) * 94);
    for (const k of [0, 1]) d = melt(d, bone(p, add(NECK, [-2.4, -9.2, k ? -13 : 13]), SH[k], 7.6, 9.6), 9);
    for (const k of [0, 1]) d = melt(d, sleeve(p, k), 6);
    d = carve(d, len(sub(p, add(NECK, [0.6, 7, 0]))) - 10.6, 1.2);
    return d + fold(p, 0.34, 0.12) * step(0.6, 0.05, t) + fold(p, 0.12, 0.05);
  };
  const armW = (p: P, k: number) => {
      const s = SH[k],
        a = bone(p, s, EL[k], 9, 9),
        l = dot(sub(p, s), unit(sub(EL[k], s)));
      return Math.max(step(6, -4, a - trunk(p)) * step(-1, 16, l + 5) * step(0.42, 0.62, tOf(p)), step(3, 13, l) * step(4.5, 2, a));
    },
    onBack = (p: P) => step(-0.02, 0.36, tOf(p));
  as("man", "trunk", () =>
    put(skin(shirt, [-28, 110, -72], [28, 228, 72], 1.7), "shirt", {
      id: 200,
      bone: (p) => {
        const a = armW(p, 0),
          b = armW(p, 1);
        return a > 0.01 ? [N.trunk, N.uA, a] : b > 0.01 ? [N.trunk, N.uB, b] : [N.pelvis, N.trunk, onBack(p)];
      },
    }),
  );
  as("man", "pelvis", () => {
    put(
      skin(
        (p: P) => {
          const t = tOf(p);
          return Math.max(trunk(p, 0.9), Math.abs(t + 0.035) * 94 - 3.1);
        },
        [-22, 100, -28],
        [22, 130, 28],
        1.3,
      ),
      "leather",
      { id: 208 },
    );
    put(block(-15.8, 111, -4, -13.6, 118.6, 4, 0.6), "chrome", { id: 209 });
    put(
      skin(
        (p: P) =>
          egg(
            p,
            [14.6 + Math.max(0, 106 - p[1]) * 0.05, 99, 12 + Math.sin(p[1] * 0.2) * 1.4],
            [1.3 + Math.sin(p[2] * 1.3) * 0.4, 9, 3.6 + (104 - p[1]) * 0.08],
          ),
        [8, 80, 0],
        [22, 112, 26],
        0.9,
      ),
      "red",
      { id: 226 },
    );
  });
  // trousers: the seat stays with the hips, each leg goes with its own bones, and a ball in every joint fills it when it bends
  const leg = (p: P, k: number) => {
      let d = bone(p, HJ[k], KN[k], 13.4, 9.6);
      d = melt(d, bone(p, KN[k], AN[k], 9.4, 8.7), 4);
      const a = Math.exp(-(((p[1] - KN[k][1]) / 13) ** 2)),
        b = Math.exp(-(((p[1] - 17) / 10) ** 2));
      return d + Math.sin(p[1] * 0.75 + p[0] * 0.3 + p[2] * 0.2) * (0.4 * a + 0.6 * b);
    },
    T = [N.tA, N.tB],
    S = [N.sA, N.sB];
  as("man", "pelvis", () => {
    put(
      skin(
        (p: P) => {
          const t = tOf(p);
          let d = Math.max(trunk(p, 0.4), (t + 0.03) * 94, -t * 94 - 26);
          d = melt(d, egg(p, [5, 106, 0], [14, 14, 18.6]), 6);
          d = melt(d, leg(p, 0), 5);
          d = melt(d, leg(p, 1), 5);
          return Math.max(d, 10 - p[1]) + fold(p, 0.16, 0.06);
        },
        [-26, 6, -34],
        [28, 132, 34],
        1.6,
      ),
      "jeans",
      {
        id: 216,
        bone: (p) => {
          const k = p[2] > 0 ? 0 : 1;
          if (p[1] > 76) return [N.pelvis, T[k], step(116, 92, p[1]) * mix(0.45, 1, step(0, 6, Math.abs(p[2])))];
          return [T[k], S[k], step(7, -7, p[1] - KN[k][1])];
        },
      },
    );
  });
  for (const k of [0, 1]) {
    const ball = (c: number, r: number) =>
        lathe(
          Array.from({ length: 13 }, (_, i) => {
            const a = (i / 12) * Math.PI;
            return [Math.sin(a) * r, -Math.cos(a) * r];
          }),
          20,
          1,
        ),
      foot = k ? "ftB" : "ftA";
    as("man", k ? "tB" : "tA", () => {
      put(ball(0, 9.2), "jeans", { id: 216, xf: M4.move(...KN[k]) });
      put(ball(0, 12.4), "jeans", { id: 216, xf: M4.move(...HJ[k]) });
    });
    as("man", k ? "uB" : "uA", () => {
      put(ball(0, 5.55), "skin", { id: 230 + k * 2, xf: M4.move(...EL[k]) });
      put(ball(0, 9.6), "shirt", { id: 200, xf: M4.move(...SH[k]) });
    });
    as("man", foot, () => {
      const [x, , z] = AN[k];
      put(
        skin(
          (p: P) => {
            let d = bone(p, [x + 1, 17, z], [x + 2, 7, z], 7.2, 7.4);
            d = melt(d, bone(p, [x + 3, 5.4, z], [x - 21, 4.6, z + (k ? -1.5 : 1.5)], 6.6, 6.2), 7);
            return Math.max(d, 0.4 - p[1], -0.4 * (p[0] - x + 60) + (p[1] - 26));
          },
          [x - 32, -1, z - 12],
          [x + 14, 24, z + 12],
          1.15,
        ),
        "boot",
        { id: k ? 222 : 220 },
      );
      for (const s of [-1, 1])
        pen(
          Array.from({ length: 20 }, (_, i) => {
            const a = mix(-0.1, Math.PI + 0.1, i / 19);
            return [x - 8 + Math.cos(a) * 18.6, 2.6, z + Math.sin(a) * 6.9 * s];
          }),
          { w: 0.5, a: 0.6, twice: false },
        );
      for (let i = 0; i < 3; i++)
        pen(
          [[x - 5 - i * 4, 13.6 - i * 1.9, z - 3], [x - 7 - i * 4, 13.4 - i * 1.9, z + 3.4]],
          { w: 0.5, over: 1, twice: false },
        );
    });
    const box = (...q: P[]): [P, P] => [
        q.reduce((a, b) => a.map((v, i) => Math.min(v, b[i])), [1e9, 1e9, 1e9]).map((v) => v - 10),
        q.reduce((a, b) => a.map((v, i) => Math.max(v, b[i])), [-1e9, -1e9, -1e9]).map((v) => v + 10),
      ],
      down = unit(sub(WR[k], SH[k])),
      U = [N.uA, N.uB][k],
      F = [N.fA, N.fB][k];
    as("man", "trunk", () =>
      put(
        skin(
          (p: P) => {
            const s = SH[k],
              e = EL[k],
              w = WR[k],
              m = lerp(e, w, 0.28);
            let d = bone(p, s, e, 7.2, 5.7);
            d = melt(d, bone(p, e, m, 5.6, 6.1), 3);
            return melt(d, bone(p, m, w, 6.1, 3.9), 3);
          },
          ...box(SH[k], EL[k], WR[k]),
          1.25,
        ),
        "skin",
        { id: 230 + k * 2, bone: (p) => [U, F, step(-5, 5, dot(sub(p, EL[k]), down))] },
      ),
    );
  }
  // the tool hand, closed round a handle
  as("man", "hA", () => {
    const q = (x: number, y: number, s: number) => [-x, y, s];
    put(
      skin(
        (p: P) => {
          let d = egg(p, q(1, 4.6, 0.5), [8.6, 4, 5.2]);
          d = melt(d, bone(p, q(5, 5, 3), WRIST[0], 4.1, 3.9), 5);
          for (let i = 0; i < 4; i++) {
            const x = -6.2 + i * 4.1,
              r = [1.95, 2.1, 2.05, 1.8][i];
            let f = bone(p, q(x, 5, -3.2), q(x - 0.3, 1.6, -5.4), r + 0.15, r);
            f = melt(f, bone(p, q(x - 0.3, 1.6, -5.4), q(x, -3.2, -3), r, r * 0.92), 0.8);
            f = melt(f, bone(p, q(x, -3.2, -3), q(x, -3.6, 1), r * 0.92, r * 0.85), 0.8);
            d = melt(d, f, 1.1);
          }
          return melt(d, melt(bone(p, q(-4, 3.4, 4.6), q(-6.4, 0.6, 5.6), 2.6, 2.2), bone(p, q(-6.4, 0.6, 5.6), q(-5.4, -3, 2.6), 2.2, 1.8), 1), 2);
        },
        [-20, -9, -12],
        [14, 16, 18],
        0.72,
      ),
      "skin",
      { id: 230 },
    );
    for (let i = 0; i < 3; i++)
      pen([q(-4.1 + i * 4.1, 7.6, -1.6), q(-4.2 + i * 4.1, 5.6, -5.4), q(-4.2 + i * 4.1, 1, -7)], { w: 0.5, over: 0, twice: false, gap: 2 });
  });
  as("man", "hB", () =>
    put(
      skin(
        (p: P) => {
          let d = egg(p, [1, 1, 0], [6.8, 3.4, 5.6]);
          d = melt(d, bone(p, [4, 1.8, 0], WRIST[1], 3.8, 3.9), 4);
          for (let i = 0; i < 4; i++) {
            const z = -5.1 + i * 3.4;
            d = melt(
              d,
              melt(bone(p, [-3, 0.8, z], [-9.6, -0.6, z * 1.12], 1.9, 1.7), bone(p, [-9.6, -0.6, z * 1.12], [-13, -4, z * 1.14], 1.7, 1.5), 0.8),
              1,
            );
          }
          return melt(d, bone(p, [2, 0, 5], [-4.6, -1.4, 8.8], 2.2, 1.7), 1.6);
        },
        [-18, -10, -14],
        [16, 12, 14],
        0.8,
      ),
      "skin",
      { id: 232 },
    ),
  );
  // what the tool hand can hold. A handle runs along x; x is up when the thing is held like a drill, and then it points to -z.
  as("t:wrench", "hA", () => {
    put(
      turned(
        lathe(
          [[0, -5], [5.6, -5], [6.6, -4], [6.6, 4], [5.6, 5], [0, 5]],
          26,
          0.3,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [48, -1, 0]),
      ),
      "chrome",
      { id: 236 },
    );
    put(cyl([48, -16, 0], [48, -5, 0], 4.2, 14), "metal", { id: 237 });
    put(
      tube(
        [[43, -0.5, 0], [18, 0, 0], [16, 0, 0], [-18, 0, 0]],
        (t) => (t < 0.5 ? 1.9 : 2.7),
        12,
      ),
      "chrome",
      { id: 238 },
    );
  });
  as("t:driver", "hA", () => {
    put(cyl([-9, 0, 0], [10, 0, 0], 3.6, 14), "inner", { id: 236 });
    box8(-17, -5, -8, -9, 5, 5, "red", { id: 237, b: 1.6 });
    put(cyl([14, 0, 9], [14, 0, -10], 7.4, 22, 1.6), "red", { id: 238 });
    put(cyl([14, 0, -10], [14, 0, -16], 5, 18), "iron", { id: 239 });
    put(cyl([14, 0, -16], [14, 0, -27], 3, 12), "chrome", { id: 246 });
  });
  as("t:torch", "hA", () => {
    put(
      tube(
        [[-22, 0, 6], [-8, 0, 1], [8, 0, 0]],
        3,
        12,
      ),
      "inner",
      { id: 236 },
    );
    put(
      tube(
        curve(
          [[8, 0, 0], [13, 0, -4], [16, 0, -14]],
          5,
        ),
        1.9,
        10,
      ),
      "copper",
      { id: 237 },
    );
    put(cyl([15.6, 0, -13], [17.2, 0, -21], 2.8, 14), "chrome", { id: 238 });
    put(
      tube(
        curve(
          [[-22, 0, 6], [-34, 2, 16], [-52, 0, 22], [-66, -6, 14]],
          6,
        ),
        1.7,
        8,
      ),
      "dark",
      { id: 239 },
    );
  });
  as("t:spray", "hA", () => {
    put(
      tube(
        [[-10, 0, 2], [8, 0, 0]],
        3.1,
        12,
      ),
      "metal",
      { id: 236 },
    );
    put(cyl([12, 0, 8], [12, 0, -13], 4.3, 18, 1), "chrome", { id: 237 });
    put(cyl([12, 0, -13], [12, 0, -17], 5.4, 16), "red", { id: 238 });
    put(
      turned(
        lathe(
          [[0, 0], [3, 0], [9, 8], [9, 23], [8, 25], [0, 25]],
          24,
          0.3,
        ),
        M4.basis([0, 1, 0], [0, 0, 1], [1, 0, 0], [15, 0, -3]),
      ),
      "cup",
      { id: 239 },
    );
  });
  as("t:cloth", "hA", () =>
    put(
      skin(
        (p: P) =>
          egg(
            p,
            [Math.sin(p[2] * 0.7) * 1.2, -5 + Math.sin(p[0] * 0.8) * 0.8, -1],
            [12 + Math.sin(p[2] * 1.1) * 1.6, 2.6 + Math.sin(p[0] * 0.9 + p[2]) * 0.5, 10 + Math.sin(p[0] * 1.2) * 1.6],
          ),
        [-17, -12, -15],
        [17, 2, 14],
        0.95,
      ),
      "red",
      { id: 236 },
    ),
  );
  // the head, sculpted looking along -x about the hinge under the ear, then bowed
  const HB = { bone: N.head, part: "man", xf: M4.move(...SKULL) };
  const skull = (p: P) => {
    const z = Math.abs(p[2]),
      q = [p[0], p[1], z];
    let d = egg(p, [1, 23.6, 0], [13.4, 12.8, 10.3]);
    d = melt(d, egg(p, [-6, 13.4, 0], [8, 12, 8.2]), 5);
    d = melt(d, egg(p, [-6.4, 5.4, 0], [7.2, 4.8, 6.2]), 4);
    d = melt(d, egg(p, [-11.4, 3, 0], [3, 2.9, 3.6]), 3);
    d = melt(d, egg(q, [-9, 12.4, 5.2], [3.6, 3, 2.6]), 3);
    d = melt(d, bone(q, [-12.7, 20.4, 0], [-10.9, 20.4, 6.2], 1.8, 1.5), 2.4);
    d = carve(d, egg(q, [-14.6, 17, 4.1], [2.7, 1.9, 2.8]), 1.8);
    d = melt(d, bone(p, [-13.2, 18.2, 0], [-16.9, 12.4, 0], 1.05, 1.75), 1.6);
    d = melt(d, egg(q, [-14.6, 11.7, 1.7], [1.9, 1.3, 1.3]), 1.2);
    d = melt(d, bone(q, [-14, 7.9, 0], [-12.8, 7.6, 2.6], 1.15, 0.8), 1.1);
    d = melt(d, bone(q, [-13.6, 6, 0], [-12.6, 6.1, 2.2], 1.25, 0.8), 1);
    d = melt(d, bone(p, [2.6, 9, 0], [3, 2, 0], 6.9, 6.2), 5);
    return d;
  };
  const ear = (p: P) => {
    const q = [p[0], p[1], Math.abs(p[2])];
    return carve(egg(q, [2, 14.8, 10], [3, 4.6, 1.5]), egg(q, [1.4, 15.2, 11.4], [1.7, 2.9, 1]), 0.8);
  };
  put(
    skin((p: P) => melt(skull(p), ear(p), 1), [-22, -20, -14], [24, 40, 14], 0.8),
    (p) =>
      p[1] < 9.4 + clamp((p[0] + 9) * 0.55, -2, 6) &&
      p[1] > -0.5 - p[0] * 0.02 &&
      p[0] < 1.5 &&
      !(p[1] > 5.2 && p[1] < 8.8 && p[0] < -12.4 && Math.abs(p[2]) < 2.8)
        ? "stubble"
        : "skin",
    { ...HB, id: 240 },
  );
  put(
    skin(
      (p: P) => {
        const z = Math.abs(p[2]);
        let d = egg(p, [1.6, 24.2, 0], [14.2, 13.9, 11.4]);
        d = melt(d, egg(p, [-5.5, 34, 0], [8.4, 5, 8.6]), 5);
        const line =
          p[0] < -3
            ? 27.6 + (p[0] + 3) * -0.12 - z * 0.12
            : p[0] < 0
              ? mix(12.5, 27.6, clamp((-p[0] - 0.2) / 2.8))
              : p[0] < 5
                ? 18.5
                : mix(18.5, 6.5, clamp((p[0] - 5) / 2.5));
        d = carve(d, (p[1] - line) * 0.8, 1);
        return d + Math.sin(p[2] * 1.5 + p[0] * 0.35 + Math.sin(p[1] * 0.4)) * 0.28;
      },
      [-18, 2, -14],
      [20, 42, 14],
      0.8,
    ),
    "hair",
    { ...HB, id: 244 },
  );
  // a face in a few lines: brows, eyes, mouth
  const on = (y: number, z: number, out = 0.35) => {
      let x = -24;
      for (let i = 0; i < 40; i++) {
        const d = skull([x, y, z]);
        if (d < 0.02) break;
        x += d * 0.8;
      }
      return [x - out, y, z];
    },
    trace = (l: P[], o: Pen) =>
      pen(
        curve(
          l.map(([y, z]) => on(y, z)),
          3,
        ),
        { ...HB, over: 0, gap: 1.4, wob: 0.35, twice: false, ...o },
      );
  for (const s of [-1, 1]) {
    trace(
      [[20.4, 1.9 * s], [21.4, 4 * s], [20.6, 6.8 * s]],
      { c: "ink", w: 1.5 },
    );
    trace(
      [[16.9, 2.3 * s], [17.9, 3.8 * s], [16.9, 5.9 * s]],
      { c: "ink", w: 1.3 },
    );
    trace(
      [[16.4, 3.3 * s], [16.2, 4.6 * s]],
      { c: "ink", w: 1.4 },
    );
    trace(
      [[10.6, 1.2 * s], [10.7, 2.3 * s]],
      { c: "ink", w: 0.8 },
    );
  }
  trace(
    [[7, -2.4], [6.85, 0], [7, 2.4]],
    { c: "ink", w: 0.6, a: 0.65 },
  );
  for (let i = 0; i < 5; i++) {
    const z = -5 + i * 2.6;
    pen(
      curve(
        [[-11.5, 31, z], [-7, 38.4, z * 0.9], [2, 38, z * 0.9 + 0.6], [10, 32.6, z + 1]],
        5,
      ),
      { ...HB, w: 0.45, a: 0.55, over: 2, twice: false, gap: 2 },
    );
  }
  // the neck bends between the chest and the head, and stands inside the collar
  put(
    skin(
      (p: P) => {
        const z = Math.abs(p[2]),
          q = [p[0], p[1], z];
        let d = bone(p, [0.2, 226, 0], [2.4, 200, 0], 6.7, 7.6);
        d = melt(d, bone(q, [2.6, 213, 3], [2.4, 203, 13], 3.4, 4.4), 6);
        d = melt(d, bone(q, [1, 224, 5.2], [-4.6, 206.5, 1.6], 1.5, 1.3), 2.4);
        return d;
      },
      [-16, 194, -22],
      [16, 236, 22],
      0.9,
    ),
    "skin",
    { id: 240, part: "man", bone: (p) => [N.trunk, N.head, step(206, 224, p[1])] },
  );
  as("man", "trunk", () =>
    put(
      tube(
        Array.from({ length: 29 }, (_, i) => {
          const a = (i / 28) * TAU,
            c = Math.cos(a),
            s = Math.sin(a);
          return [1 + c * 8.3, 210.2 + c * 1.9 + Math.abs(s) * 0.9, s * 8.9];
        }),
        1.45,
        8,
      ),
      "shirt",
      { id: 201 },
    ),
  );
  // the welding mask: hangs from the same place as the ears, and tips up
  as("mask", "mask", () => {
    const xf = M4.move(...SKULL),
      shell = (p: P) => {
        const out = Math.max(melt(egg(p, [-3, 17, 0], [18.5, 20, 14.4]), egg(p, [-10, 4, 0], [11, 14, 11]), 5), p[0] - 4),
          inn = melt(egg(p, [-3, 17, 0], [16.6, 18.2, 12.6]), egg(p, [-10, 4, 0], [9.2, 13, 9.2]), 5);
        return carve(out, inn, 0.6);
      };
    put(skin(shell, [-26, -14, -18], [10, 42, 18], 1), "inner", { id: 248, xf });
    put(block(-23.4, 14.5, -8, -20, 22.5, 8, 0.8), "beam", { id: 249, xf });
    pen(
      [[-23.6, 14.5, -8], [-23.6, 22.5, -8], [-23.6, 22.5, 8], [-23.6, 14.5, 8], [-23.6, 14.5, -8]],
      { xf, w: 0.7, over: 1, gap: 2 },
    );
    for (const z of [-14.6, 14.6]) put(cyl([1, 19, z * 0.94], [1, 19, z * 1.06], 3, 14), "red", { id: 250, xf });
  });
}
