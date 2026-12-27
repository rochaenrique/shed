import { M4, RAD, TAU, add, clamp, cross, flat, inside, len, melt, mix, mul, step, sub, tab, unit } from "./maths";
import type { P } from "./maths";
import { GHOST, N, as, block, cyl, join, lathe, mirror, other, pen, plate, put, ring, split, tube, turned } from "./mesh";
import type { Cut, Mesh, Pen, Put } from "./mesh";

// ---- the car's body: one smooth surface over a net of 26 x 11 points (one half; the other is its mirror), then cut into real panels
// Eleven lines run from tail to nose, from under the sill to the middle of the roof. Each is a height and a half-width along x, and where it ends, at the rear and at the front.
const RUN = [
  { y: [[40, 26], [598, 26]], z: [[40, 66], [598, 66]], rear: [24, 25], front: [622, 24] },
  { y: [[40, 25], [150, 23], [598, 23]], z: [[40, 101], [150, 112], [300, 109], [530, 112], [598, 97]], rear: [20, 27], front: [634, 22] },
  { y: [[40, 37], [150, 35], [530, 35], [598, 36]], z: [[40, 113], [150, 125], [300, 119], [424, 119], [530, 125], [598, 111]], rear: [10, 38], front: [641, 30] },
  { y: [[40, 62], [150, 62], [300, 59], [424, 59], [530, 60], [598, 56]], z: [[40, 119], [150, 131], [300, 120], [424, 121], [530, 130], [598, 116]], rear: [4, 54], front: [646, 37] },
  { y: [[40, 92], [150, 101], [300, 97], [424, 96], [530, 92], [598, 74]], z: [[40, 118], [150, 133], [230, 129], [300, 126], [424, 126], [530, 130], [598, 112]], rear: [2, 65], front: [650, 44] },
  { y: [[40, 110], [112, 121], [150, 126], [230, 121], [300, 119], [424, 113], [492, 110], [530, 106], [568, 98], [598, 88]], z: [[40, 111], [150, 124], [230, 123], [300, 120], [424, 119], [530, 119], [598, 101]], rear: [2, 70], front: [651, 49] },
  { y: [[40, 118], [75, 126], [112, 134], [150, 138], [190, 136], [230, 132], [300, 130], [356, 129], [402, 126], [424, 121], [455, 119], [492, 117], [530, 113], [568, 105], [598, 94]], z: [[40, 97], [112, 107], [150, 108], [230, 112], [300, 112], [356, 111], [402, 108], [424, 105], [492, 103], [530, 101], [568, 95], [598, 84]], rear: [2, 74], front: [651.5, 53] },
  { y: [[40, 121], [75, 129], [112, 139], [150, 147], [190, 151], [230, 152], [300, 151], [330, 149], [356, 143], [380, 135], [402, 129], [424, 124], [455, 123], [492, 121], [530, 117], [568, 108.5], [598, 97]], z: [[40, 76], [112, 88], [150, 90], [190, 95], [230, 98], [330, 98], [380, 97], [402, 95], [424, 90], [492, 84], [530, 82], [568, 76], [598, 67]], rear: [2, 76], front: [652, 56] },
  { y: [[40, 122.5], [75, 131.5], [112, 142], [150, 154], [190, 164], [230, 169.5], [265, 171.5], [300, 171], [330, 166.5], [356, 156.5], [380, 143.5], [402, 132], [424, 126.5], [455, 126], [492, 124], [530, 120], [568, 111], [598, 99]], z: [[40, 55], [112, 66], [150, 70], [190, 76], [230, 79], [330, 81], [380, 84], [402, 84], [424, 72], [492, 63], [530, 60], [598, 47]], rear: [2, 78], front: [652, 59] },
  { y: [[40, 123.5], [75, 133], [112, 144.5], [150, 158], [190, 169], [230, 175], [265, 177], [300, 176.5], [330, 172], [356, 162], [380, 148.5], [402, 136], [424, 128.5], [455, 128.5], [492, 127], [530, 123], [568, 113.5], [598, 101]], z: [[40, 28], [112, 34], [300, 42], [402, 46], [424, 38], [492, 33], [598, 24]], rear: [2, 79.5], front: [652, 61.5] },
  { y: [[40, 124], [75, 134], [112, 145.5], [150, 159.5], [190, 170.5], [230, 177], [265, 179], [300, 178.5], [330, 174], [356, 164.5], [380, 151.5], [402, 139], [424, 129.5], [455, 129.5], [492, 128.5], [530, 124.5], [568, 115], [598, 102]], z: [[40, 0], [598, 0]], rear: [2, 81], front: [652, 63] },
];
const STOPS = [40, 75, 112, 150, 190, 230, 265, 300, 330, 356, 380, 402, 424, 455, 492, 530, 568, 598];
const NET = (() => {
  const L = RUN.map((l) => ({ ...l, y: tab(l.y), z: tab(l.z) })),
    rows = [];
  rows.push(L.map((l) => [l.rear[0], l.rear[1], 0]));
  rows.push(
    L.map((l, j) =>
      j < 6 ? [l.rear[0] + 1.5, mix(l.y(40), l.rear[1], 0.4), l.z(40) * 0.55] : [4, mix(l.y(40) - 3, l.rear[1], 0.5), l.z(40) * 0.78],
    ),
  );
  rows.push(L.map((l, j) => (j < 6 ? [l.rear[0] + 6, mix(l.y(40), l.rear[1], 0.1), l.z(40) * 0.87] : [6.5, l.y(40) - 1.5, l.z(40) * 0.94])));
  rows.push(L.map((l, j) => [j < 6 ? Math.min(33, l.rear[0] + 20) : 20, j < 6 ? l.y(40) : l.y(40) - 1.8, l.z(40) * 0.985]));
  for (const x of STOPS) rows.push(L.map((l) => [x, l.y(x), l.z(x)]));
  for (const [s, c, dy] of [[0.4, 0.93, 0.25], [0.74, 0.7, 0.56], [0.94, 0.37, 0.85], [1, 0, 1]])
    rows.push(L.map((l) => [mix(598, l.front[0], s), mix(l.y(598), l.front[1], dy), l.z(598) * c]));
  return rows;
})();
export const U = NET.length - 1;
const V = 10;
export const surface = (() => {
  const grid = (net: P[][]) => {
    const wide = net.map((r) => [sub(mul(r[0], 2), r[1]), ...r, [r[V - 1][0], r[V - 1][1], -r[V - 1][2]]]),
      flip = (r: P[]) => r.map((p) => [p[0], p[1], -p[2]]);
    return [flip(wide[1]), ...wide, flip(wide[U - 1])];
  };
  const w = (t: number) => {
    const t2 = t * t,
      t3 = t2 * t;
    return [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6];
  };
  const read = (G: P[][], u: number, v: number) => {
    const i = Math.min(U - 1, Math.floor(u)),
      j = Math.min(V - 1, Math.floor(v)),
      a = w(u - i),
      b = w(v - j),
      o = [0, 0, 0];
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++) {
        const k = a[r] * b[c],
          p = G[i + r][j + c];
        o[0] += p[0] * k;
        o[1] += p[1] * k;
        o[2] += p[2] * k;
      }
    return o;
  };
  let net = NET.map((r) => r.map((p) => p.slice())),
    G = grid(net);
  for (let k = 0; k < 3; k++) {
    net = net.map((r, i) => r.map((p, j) => add(p, sub(NET[i][j], read(G, i, j)), 0.75)));
    G = grid(net);
  }
  return (u: number, v: number) => {
    const p = read(G, clamp(u, 0, U), clamp(v, 0, V));
    for (const cx of [150, 530]) {
      const d = Math.hypot(p[0] - cx, p[1] - 47);
      if (d < 90 && p[2] > 85) p[2] += 3 * Math.exp(-(((d - 50) / 19) ** 2)) * step(60, 122, p[2]);
    }
    return p;
  }; // the lips of the arches
})();
export const normalAt = (u: number, v: number) => {
  const e = 0.02,
    a = sub(surface(Math.min(U, u + e), v), surface(Math.max(0, u - e), v)),
    b = sub(surface(u, Math.min(V, v + e)), surface(u, Math.max(0, v - e))),
    n = cross(a, b),
    l = len(n);
  return l < 1e-7 ? [u < U / 2 ? -1 : 1, 0, 0] : mul(n, 1 / l);
};
/** the place on the body with this x and height (side view), or this x and half-width (from above) */
export function onBody(x: number, want: number, axis = 1): [number, number] {
  let u = 4 + STOPS.length / 2,
    v = 5;
  for (let k = 0; k < 26; k++) {
    let a = 0,
      b = U;
    for (let q = 0; q < 22; q++) {
      const m = (a + b) / 2;
      if (surface(m, v)[0] < x) a = m;
      else b = m;
    }
    u = (a + b) / 2;
    a = 1;
    b = V;
    for (let q = 0; q < 22; q++) {
      const m = (a + b) / 2,
        p = surface(u, m);
      if (axis === 1 ? p[1] < want : p[2] > want) a = m;
      else b = m;
    }
    v = (a + b) / 2;
  }
  return [u, v];
}
/** the place on the nose at this half-width and height */
export function onNose(z: number, y: number): [number, number] {
  let v = 5,
    u = 24;
  for (let k = 0; k < 20; k++) {
    let a = 22.5,
      b = U;
    for (let q = 0; q < 18; q++) {
      u = (a + b) / 2;
      if (surface(u, v)[2] > z) a = u;
      else b = u;
    }
    a = 0;
    b = V;
    for (let q = 0; q < 18; q++) {
      v = (a + b) / 2;
      if (surface(u, v)[1] < y) a = v;
      else b = v;
    }
  }
  return [u, v];
}
export const HINGE = [414, 126, 0]; // the hood turns on its rear edge

const SIDE = {
  window: inside(
    flat("M 392 -130 C 366 -149 340 -167 296 -169 C 246 -170 204 -161 168 -146 C 188 -138 230 -134 270 -132 C 320 -129 360 -129 392 -130 Z"),
  ),
  head: inside(flat("M 556 -95 C 578 -106 606 -98 632 -72 C 612 -68 580 -76 556 -95 Z")),
  tail: inside(flat("M -8 -113 C 14 -115 36 -114 50 -110 C 36 -104 28 -96 26 -84 C 16 -82 6 -84 -8 -86 Z")),
  vent: inside(flat("M 428 -99 C 446 -103 470 -102 484 -96 C 466 -89 442 -87 429 -88 Z")),
  grille: inside(flat("M 0 -64 L 34 -62 C 44 -60 46 -54 42 -46 C 38 -38 30 -36 0 -36 L -30 -36 C -38 -38 -44 -50 -44 -56 L -34 -62 Z")),
};
const seamX = tab([[24, 428], [55, 424], [88, 420], [119, 412], [135, 409]]);
const cowl = (z: number) => 411 + 15 * (1 - Math.min(1, (z / 104) ** 2));
const nose = (z: number) => 621 - 26 * (z / 78) ** 2;
export function body() {
  const nu = 330,
    nv = 100;
  let m: Cut = { p: [], n: [], uv: [], i: [] };
  for (let a = 0; a <= nu; a++)
    for (let b = 0; b <= nv; b++) {
      const u = (a / nu) * U,
        v = (b / nv) * V;
      m.p.push(surface(u, v));
      m.n.push(normalAt(u, v));
      m.uv.push([u, v]);
    }
  for (let a = 0; a < nu; a++)
    for (let b = 0; b < nv; b++) {
      const k = a * (nv + 1) + b;
      m.i.push(k, k + nv + 1, k + 1, k + 1, k + nv + 1, k + nv + 2);
    }
  const both = (mesh: Mesh, mat: string | ((p: P) => string), o: Put = {}) => {
      put(mesh, mat, o);
      put(mirror(mesh), mat, o);
    },
    ink = (ls: P[][], o: Pen) => {
      for (const l of ls) {
        pen(l, o);
        pen(other(l), o);
      }
    },
    holo = (mesh: Mesh, ls: P[][], w = 1) => {
      put(mesh, 0, { to: GHOST });
      put(mirror(mesh), 0, { to: GHOST });
      ink(ls, { c: "cyan", w, over: 7 });
    };
  /** a piece that comes later: light in its place on the car, and the real thing on a joint of its own */
  const piece = (name: string, bone: string, mesh: Mesh, ls: P[][], mat: string, o: Put = {}, w = 1) => {
    as("g:" + name, "car", () => holo(mesh, ls, w));
    as(name, bone, () => {
      if (mat) both(mesh, mat, o);
      ink(ls, { w: w * 1.1 });
    });
  };
  let ls: P[][], rest: Cut;
  const hoops: P[][][] = [];
  for (const cx of [150, 530]) {
    [, m, ls] = split(m, (p) => 53 - Math.hypot(p[0] - cx, p[1] - 47));
    hoops.push(ls);
  }
  ink(hoops[0], { w: 1.7 });
  as("g:clip", "car", () => ink(hoops[1], { c: "cyan", w: 1 }));
  as("clip", "clip", () =>
    ink(
      hoops[1].map((l) => l.filter((p) => p[0] > 452)),
      { w: 1.7 },
    ),
  );
  const [front, ...frontRest] = split(m, (p) => p[0] - (p[2] > 104 || p[1] < 116 ? seamX(p[1]) : cowl(p[2])));
  [rest, ls] = frontRest;
  ink(ls, { w: 1.1 });
  // the front, still missing, but the hood is there and stands open
  let wing: Cut;
  const [hood, ...hoodRest] = split(front, (p, uv) => Math.min((uv[1] - 6.35) * 14, nose(p[2]) - p[0]));
  [wing, ls] = hoodRest;
  const HB = { bone: N.hood, part: "hood" };
  put(hood, "body", { id: 31, ...HB });
  put(mirror(hood), "body", { id: 31, ...HB });
  ink(ls, { w: 1.3, ...HB });
  const inner = { p: hood.p.map((p, k) => add(p, hood.n[k], -3)), n: hood.n.map((n) => mul(n, -1)), i: mirror(hood).i };
  put(inner, "under", { id: 47, ...HB });
  put(mirror(inner), "under", { id: 47, ...HB });
  pen(
    Array.from({ length: 21 }, (_, i) => {
      const z = mix(-100, 100, i / 20),
        [u, v] = onBody(cowl(z) + 1, Math.abs(z), 2),
        p = surface(u, v);
      return [p[0], p[1], z];
    }),
    { w: 1.2, ...HB },
  );
  for (const s of [-1, 1]) {
    const on = (x: number, z: number) => {
        const [u, v] = onBody(x, Math.abs(z), 2),
          p = add(surface(u, v), normalAt(u, v), -6.5);
        return [p[0], p[1], z];
      },
      q = (a: P, b: P) => Array.from({ length: 9 }, (_, i) => on(mix(a[0], b[0], i / 8), mix(a[1], b[1], i / 8) * s));
    for (const l of [q([432, 88], [592, 58]), q([436, 84], [588, 8]), q([440, 8], [584, 58]), q([432, 86], [430, 0]), q([596, 50], [604, 0])])
      put(tube(l, 3.6, 6), "iron", { id: 53, ...HB });
  }
  ink(
    [
      Array.from({ length: 24 }, (_, i) => {
        const x = mix(430, 606, i / 23),
          z = mix(46, 26, i / 23),
          [u, v] = onBody(x, z, 2);
        return add(surface(u, v), normalAt(u, v), 0.3);
      }),
    ],
    { w: 0.75, a: 0.8, ...HB },
  ); // the crease along it
  const [lens, ...lensRest] = split(wing, (p) => (p[2] > 40 ? SIDE.head(p[0], p[1]) : -9));
  [wing, ls] = lensRest;
  piece("clip", "clip", lens, ls, "lens", { id: 141 });
  const [grille, ...grilleRest] = split(wing, (p) => (p[0] > 625 ? SIDE.grille(p[2], p[1]) : -9));
  [wing, ls] = grilleRest;
  piece("clip", "clip", grille, ls, "dark", { id: 142 }, 1.2);
  {
    let gap: Cut;
    [gap, wing, ls] = split(wing, (p) => SIDE.vent(p[0], p[1]));
    piece("clip", "clip", gap, ls, "dark", { id: 143 }, 0.8);
  }
  as("g:clip", "car", () => {
    [, , ls] = split(wing, (p) => p[0] - 596 - (p[1] - 60) * 0.12);
    ink(ls, { c: "cyan", w: 0.8, over: 7 });
    holo(wing, [], 1);
  });
  as("clip", "clip", () => {
    both(wing, "body", { id: 20 });
    const at = (z: number, y: number) => {
      const q = onNose(z, y);
      return add(surface(...q), normalAt(...q), 0.6);
    };
    for (const y of [40, 44, 48, 52, 56, 60]) {
      const w = [38, 40.5, 42, 42.5, 41, 37][(y - 40) / 4],
        l = Array.from({ length: 15 }, (_, i) => at(Math.abs(mix(-w, w, i / 14)), y)).map((p, i) => (i < 7 ? [p[0], p[1], -p[2]] : p));
      pen(l, { w: 0.85, over: 1, twice: false });
    }
    for (const s of [-1, 1])
      for (const [x, y, r] of [[584, 91.5, 7.4], [606, 85.5, 6]]) {
        const c = onBody(x, y),
          p = add(surface(...c), normalAt(...c), 0.5),
          n = normalAt(...c),
          a = unit(cross([0, 1, 0], n)),
          b = cross(n, a);
        pen(
          Array.from({ length: 25 }, (_, i) => {
            const q = (i / 24) * TAU,
              z = add(add(p, a, Math.cos(q) * r), b, Math.sin(q) * r * 0.8);
            return [z[0], z[1], z[2] * s];
          }),
          { w: 0.7, over: 2 },
        );
      }
    // the arch's lining, and a strut across it so that it keeps its shape while it hangs
    for (const s of [-1, 1]) {
      const l: Mesh = { p: [], n: [], i: [] };
      for (let a = 0; a <= 30; a++)
        for (const z of [100, 127]) {
          const q = mix(-12, 160, a / 30) * RAD;
          l.p.push([530 + Math.cos(q) * 54, 47 + Math.sin(q) * 54, z * s]);
          l.n.push([-Math.cos(q), -Math.sin(q), 0]);
          if (a && z === 127) {
            const k = l.p.length - 1;
            l.i.push(k, k - 1, k - 2, k - 1, k - 3, k - 2);
          }
        }
      put(l, "dark", { id: 149 });
    }
    pen(
      Array.from({ length: 21 }, (_, i) => {
        const z = mix(-96, 96, i / 20),
          [u, v] = onBody(nose(Math.abs(z)), Math.abs(z), 2),
          p = surface(u, v);
        return [p[0], p[1], z];
      }).filter((p) => p[1] > 40),
      { w: 1 },
    );
  });
  for (const k of [2, 4, 5.2])
    as("g:clip", "car", () =>
      ink(
        [
          Array.from({ length: 60 }, (_, i) => surface(mix(16.5, U, i / 59), k)).filter(
            (p) => p[0] > 424 && (k > 4.5 || Math.hypot(p[0] - 530, p[1] - 47) > 55),
          ),
        ],
        { c: "cyan", w: 0.5, a: 0.5, twice: false, over: 0 },
      ),
    );
  for (const u of [16.9, 18, 19.2, 20.4, 21.4, 22.3, 23.2, 24.2])
    as("g:clip", "car", () =>
      ink([Array.from({ length: 40 }, (_, i) => surface(u, mix(0.6, 6.35, i / 39))).filter((p) => Math.hypot(p[0] - 530, p[1] - 47) > 54)], {
        c: "cyan",
        w: 0.45,
        a: 0.42,
        twice: false,
        over: 0,
      }),
    );
  // the shell: openings for the glass, lamps
  let hole: Cut;
  [hole, rest, ls] = split(rest, (p) => (p[1] > 124 ? SIDE.window(p[0], p[1]) : -9));
  ink(ls, { w: 1.25 });
  as("panes", "panes", () => {
    put(hole, "glass", { to: GHOST });
    put(mirror(hole), "glass", { to: GHOST });
  });
  [hole, rest, ls] = split(rest, (p, uv) => {
    const z = Math.abs(p[2]);
    return (
      Math.min(77 - z, p[0] - (319 + 13 * (z / 77) ** 2), 415 - 13 * (z / 77) ** 2 - p[0], p[1] - 126) * (uv[1] > 7 ? 1 : 0) - (uv[1] > 7 ? 0 : 9)
    );
  });
  as("g:screen", "car", () => holo(hole, ls, 1.1));
  as("screen", "screen", () => {
    put(hole, "glass", { to: GHOST });
    put(mirror(hole), "glass", { to: GHOST });
    ink(ls, { w: 1.2 });
  });
  const [pane, ...paneRest] = split(rest, (p, uv) => {
    const z = p[2];
    return uv[1] > 7 ? melt(melt(63 - z - (214 - p[0]) * 0.07, 224 - 9 * (z / 60) ** 2 - p[0], 14), p[0] - 134 - 8 * (z / 60) ** 2, 14) : -9;
  });
  [rest, ls] = paneRest;
  as("g:rear", "car", () => holo(pane, ls, 1));
  as("rear", "rear", () => {
    put(pane, "glass", { to: GHOST });
    put(mirror(pane), "glass", { to: GHOST });
    ink(ls, { w: 0.9 });
  });
  const [lamp, ...lampRest] = split(rest, (p) => (p[2] > 50 && p[1] > 70 ? Math.min(SIDE.tail(Math.max(p[0], 10), p[1]), p[2] - 68) : -9));
  [rest, ls] = lampRest;
  both(lamp, "tail", { id: 83 });
  ink(ls, { w: 0.9 });
  both(rest, "body", { id: 20 });
  // seams and creases, drawn on the surface
  const side = (d: string, o: { w: number; a?: number; }) => {
    const l = flat(d).map(([x, y]) => {
      const [u, v] = onBody(x, y),
        p = add(surface(u, v), normalAt(u, v), 0.25);
      return p;
    });
    ink([l], o);
  };
  side("M 399 -127 C 406 -100 404 -66 397 -39 C 396 -34 394 -33 390 -33 L 272 -33 C 250 -52 238 -92 246 -131", { w: 1 });
  side("M 206 -30 L 424 -30", { w: 0.7, a: 0.8 });
  ink(
    [
      Array.from({ length: 50 }, (_, i) => {
        const u = mix(2.6, 15.6, i / 49);
        return add(surface(u, 4.45), normalAt(u, 4.45), 0.2);
      }),
    ],
    { w: 0.55, a: 0.55 },
  ); // the shoulder
  ink(
    [
      Array.from({ length: 24 }, (_, i) => {
        const x = mix(134, 26, i / 23),
          z = mix(62, 84, i / 23) - Math.max(0, i - 19) * 2,
          [u, v] = onBody(x, z, 2);
        return add(surface(u, v), normalAt(u, v), 0.3);
      }),
    ],
    { w: 0.9 },
  ); // the boot lid
  const lip = Array.from({ length: 33 }, (_, i) => surface(2.15, mix(6, 10, 1 - Math.abs(i / 16 - 1)))).map((p, i) =>
    i < 16 ? p : [p[0], p[1], -p[2]],
  );
  pen(lip, { w: 1.2 });
  {
    ink(
      [
        ring(196, 118, 0, 8, 24).map(([x, y]) => {
          const q = onBody(x, y);
          return add(surface(...q), normalAt(...q), 0.2);
        }),
      ],
      { w: 0.6 },
    );
    const h = (x: number, y: number) => {
      const q = onBody(x, y);
      return add(surface(...q), normalAt(...q), 1.8);
    };
    both(tube([h(258, 105.5), h(266, 106), h(276, 106), h(284, 105.5)], 1.9, 8), "chrome", { id: 91 });
  }
  pen(
    [[1.2, 62, -30], [1.2, 62, 30]],
    { w: 0.7 },
  );
  pen(
    [[1.4, 92, -30], [1.4, 92, 30]],
    { w: 0.7 },
  );
  pen(
    [[1.4, 62, -30], [1.4, 92, -30]],
    { w: 0.7 },
  );
  pen(
    [[1.4, 62, 30], [1.4, 92, 30]],
    { w: 0.7 },
  ); // the plate
  for (const z of [-62, 62]) {
    put(
      tube(
        [[30, 33, z], [9, 32, z]],
        7,
        18,
      ),
      "chrome",
      { id: 95 },
    );
    put(
      tube(
        [[10, 32, z], [8.8, 32, z]],
        5.6,
        18,
      ),
      "dark",
    );
  }
}
/** a wheel about its own middle, its face towards +z */
const SPOKE = [[-2.6, 6], [-2.2, 20], [-3.4, 34.5], [3.4, 34.5], [2.2, 20], [2.6, 6]];
function wheelMesh() {
  const tyre = lathe(
      [[36, -13], [40, -15], [44, -14.5], [46, -11], [46.3, 0], [46, 11], [44, 14.5], [40, 15], [36.6, 13.5], [36, 12]],
      72,
      0.9,
    ),
    rim = lathe(
      [[36.4, 13.4], [35.2, 13.8], [34, 12.2], [33.4, 4], [32.6, -13]],
      72,
      0.5,
    ),
    spokes = [];
  for (let i = 0; i < 10; i++) {
    const s = plate(SPOKE, 7.5, 12.4, 0.9);
    s.p = s.p.map(([x, y, z]) => [x, y, z - Math.sin(clamp((y - 6) / 29) * Math.PI) * 2.2 + (y < 12 ? -0.6 : 0)]);
    spokes.push(turned(s, M4.turn([0, 0, 1], i * 36 + 8)));
  }
  return {
    tyre,
    rim,
    spokes: join(...spokes),
    cap: lathe(
      [[9.4, 4], [9.4, 12], [8, 13.6], [4, 14.2], [3.6, 13], [0, 13]],
      30,
      0.5,
    ),
  };
}
/** the middle of wheel k: 0 and 1 at the rear, 2 and 3 in front; the even ones are on our side */
export const HUB = [0, 1, 2, 3].map((k) => [k < 2 ? 150 : 530, 47, k % 2 ? -114 : 114]);
const hubAt = (k: number) => (k % 2 ? M4.mul(M4.move(...HUB[k]), M4.turn([0, 1, 0], 180)) : M4.move(...HUB[k]));
export function wheels() {
  for (let k = 0; k < 4; k++) {
    const w = wheelMesh(),
      xf = hubAt(k);
    as("wheel" + k, "w" + k, () => {
      put(w.tyre, "tyre", { xf, id: 101 });
      put(w.rim, "chrome", { xf, id: 107 });
      put(w.spokes, "chrome", { xf, id: 131 });
      put(w.cap, "chrome", { xf, id: 137 });
      put(
        lathe(
          [[33, -12], [0, -12]],
          40,
        ),
        "dark",
        { xf, id: 139 },
      );
      pen(ring(0, 0, 14, 46), { xf, w: 1.4, over: 14 });
      pen(ring(0, 0, 13.8, 36), { xf, w: 0.9, over: 9 });
    });
    as("g:wheel" + k, "car", () => {
      put(w.tyre, 0, { xf, to: GHOST });
      for (const [r, z, q] of [[46, 14, 1], [36, 13.8, 0.8], [46, -13, 0.5], [9, 14, 0.6]])
        pen(ring(0, 0, z, r, 60), { xf, c: "cyan", w: q, over: 12 });
      for (let i = 0; i < 10; i++)
        pen(
          [...SPOKE, SPOKE[0]].map(([x, y]) => [x, y, 12.5]),
          { xf: M4.mul(xf, M4.turn([0, 0, 1], i * 36 + 8)), c: "cyan", w: 0.45, a: 0.6, over: 0, twice: false },
        );
    });
  }
}
/** what a wheel goes on: disc, caliper, studs */
export function hub(x: number, s: number) {
  const H = hubAt((x > 300 ? 2 : 0) + (s > 0 ? 0 : 1));
  put(
    lathe(
      [[27, -4], [27, 0], [14, 0], [13, 4], [10, 4], [10, 10], [4, 10], [4, 14], [0, 14]],
      64,
      0.4,
    ),
    "metal",
    { xf: H, id: 113 },
  );
  put(CALIPER(), "red", { xf: H, id: 127 });
  for (let i = 0; i < 5; i++) {
    const a = i * 72 * RAD;
    put(cyl([Math.cos(a) * 7, Math.sin(a) * 7, 9], [Math.cos(a) * 7, Math.sin(a) * 7, 14], 1.3, 8, 0.2), "chrome", { xf: H, id: 7 });
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU,
      r = 17.5 + (i % 3) * 3;
    if (a > 0.05 && a < 1.3) continue;
    put(cyl([Math.cos(a) * r, Math.sin(a) * r, 0], [Math.cos(a) * r, Math.sin(a) * r, 0.3], 0.9, 8, 0.05), "dark", { xf: H, id: 113 });
  }
  pen(ring(0, 0, 0.2, 27), { xf: H, w: 1.1, over: 10 });
  pen(ring(0, 0, 10.2, 10, 24), { xf: H, w: 0.7, over: 4 });
}
const CALIPER = () =>
  plate(
    [...ring(0, 0, 0, 29.5, 10, 8, 68), ...ring(0, 0, 0, 16, 8, 68, 8)].map((p) => [p[0], p[1]]),
    -7,
    5,
    1.6,
  );
export function chassis() {
  put(block(58, 24, -100, 424, 30, 100, 1), "dark", { id: 143 }); // the floor pan
  for (const s of [-1, 1]) {
    const arch = tube(ring(150, 47, s * 88, 53.5, 30, -8, 188), 1, 6);
    void arch;
    const l: Mesh = { p: [], n: [], i: [] };
    for (let a = 0; a <= 30; a++)
      for (const z of [52, 128]) {
        const q = mix(-12, 192, a / 30) * RAD;
        l.p.push([150 + Math.cos(q) * 54, 47 + Math.sin(q) * 54, z * s]);
        l.n.push([-Math.cos(q), -Math.sin(q), 0]);
        if (a && z === 128) {
          const k = l.p.length - 1;
          l.i.push(k, k - 1, k - 2, k - 1, k - 3, k - 2);
        }
      }
    put(l, "dark", { id: 149 });
    put(
      plate(
        ring(150, 47, 0, 54, 24, -12, 192).map((p) => [p[0], p[1]]),
        s * 52 - 1,
        s * 52 + 1,
      ),
      "dark",
      { id: 151 },
    );
    hub(150, s);
  }
  // inside: bulkheads, seats, dash and wheel
  put(block(96, 30, -96, 110, 126, 96), "dark", { id: 157 });
  put(block(110, 30, -16, 408, 62, 16, 5), "inner", { id: 161 });
  put(block(168, 30, -92, 214, 104, 92, 8), "inner", { id: 163 });
  const seat = flat(
    "M 262 -44 L 246 -108 C 240 -132 238 -146 244 -156 C 250 -163 262 -161 265 -153 C 267 -140 268 -124 276 -104 L 288 -76 C 300 -74 322 -78 338 -76 C 344 -70 342 -56 336 -48 Z",
  );
  for (const z of [-46, 46]) {
    put(plate(seat, z - 24, z + 24, 6), "leather", { id: 167 });
    pen(
      seat.map(([x, y]) => [x, y, z + 24.4]),
      { w: 0.6, over: 3 },
    );
    for (const w of [-11, 11])
      pen(
        flat("M 263 -150 C 266 -132 270 -118 277 -102 L 289 -73 L 336 -73").map(([x, y]) => [x + 1, y + 1.5, z + w]),
        { w: 0.45, over: 2, a: 0.6 },
      );
  }
  put(plate(flat("M 366 -60 L 352 -92 L 356 -122 C 372 -128 396 -128 414 -124 L 414 -60 Z"), -100, 100, 4), "inner", { id: 173 });
  put(
    tube(
      [[372, 100, 46], [350, 113, 46]],
      2.2,
      8,
    ),
    "iron",
  );
  {
    const xf = M4.mul(M4.move(348, 114, 46), M4.turn([0, 0, 1], -30));
    put(
      tube(
        Array.from({ length: 33 }, (_, i) => {
          const a = (i / 32) * TAU;
          return [0, Math.sin(a) * 18, Math.cos(a) * 18];
        }),
        1.7,
        8,
        false,
      ),
      "leather",
      { xf, id: 179 },
    );
    for (const a of [90, 210, 330])
      put(
        tube(
          [[0, 0, 0], [0, Math.sin(a * RAD) * 17, Math.cos(a * RAD) * 17]],
          1.4,
          6,
        ),
        "metal",
        { xf, id: 181 },
      );
  }
}
