import { M4, RAD, TAU, add, cross, flat, len, lerp, mix, mul, seed } from "./maths";
import type { Matrix, P } from "./maths";
import type { Mesh, Pen } from "./mesh";
import { GHOST, as, block, box8, curve, cyl, edges, lathe, mirror, pen, plate, put, ring, tube, turned } from "./mesh";

export const LAMP = [590, 338, 16];
/** the side of the car without its wheels' arches, for a drawing of it */
const BODY = "M 20 -32 C 8 -40 2 -58 3 -78 C 3 -95 4 -109 7 -120 C 42 -125 82 -135 118 -147 C 165 -165 225 -178 288 -178 C 336 -178 366 -161 412 -131 C 465 -134 535 -128 586 -108 C 620 -96 650 -63 651 -52 C 653 -42 648 -30 638 -25 L 581 -24 L 202 -23 L 96 -29 Z";
export function room() {
  const W = -262,
    pl = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
      const o: Mesh = { p: [], n: [], i: [] };
      for (let a = 0; a <= nx; a++)
        for (let b = 0; b <= ny; b++) {
          o.p.push([mix(x0, x1, a / nx), mix(y0, y1, b / ny), W]);
          o.n.push([0, 0, 1]);
          if (a && b) {
            const k = a * (ny + 1) + b;
            o.i.push(k, k - ny - 2, k - 1, k, k - ny - 1, k - ny - 2);
          }
        }
      return o;
    };
  as("floor", "world", () => {
    const f = pl(-1600, -2200, 972, 360, 4, 4);
    f.p = f.p.map((p) => [p[0], 0, p[1]]);
    f.n = f.n.map(() => [0, 1, 0]);
    put(mirror(f), "floor", { id: 3 });
  });
  as("wallB", "world", () => {
    put(pl(-330, 0, 952, 440, 4, 4), "wall", { id: 2 });
    put(pl(-330, 440, 952, 1400, 1, 1), "wall", { id: 2, part: "wallB^" });
    pen(
      [[-330, 0.4, W + 1], [952, 0.4, W + 1]],
      { w: 0.8, a: 0.6, c: "faint" },
    );
  });
  as("wallB", "world", () => {
    // the board and its tools
    const B = [-60, 176, 214, 338];
    put(block(B[0], B[1], W, B[2], B[3], W + 5, 1), "wood", { id: 106 });
    edges(B[0], B[1], W + 5, B[2], B[3], W + 5.5, { w: 0.95, over: 24 });
    const F = W + 6,
      on = (d: string, x: number, y: number, s: number, mat: string, o: { id?: number; t?: number } = {}) => {
        const q = flat(d).map((p) => [x + p[0] * s, y + p[1] * s]);
        put(plate(q, F, F + (o.t || 4), 0.8), mat, { id: o.id });
        pen(
          [...q, q[0]].map((p) => [...p, F + (o.t || 4)]),
          { w: 0.6, over: 3, twice: false },
        );
      };
    for (let i = 0; i < 6; i++) {
      const L = 46 + i * 11;
      on(
        `M -3 -10 R 0 -14 9 -50 -130 L -3 -10 Z`
          .replace("M -3 -10 ", "M 3 -6 L 6 -7 ")
          .replace(
            "R 0 -14 9 -50 -130 L -3 -10 Z",
            `C 10 -10 11 -18 7 -22 L 3 -14 L -3 -14 L -7 -22 C -11 -18 -10 -10 -6 -7 L -3 -6 L -2.4 ${L - 6} C -8 ${L - 3} -8 ${L + 8} 0 ${L + 8} C 8 ${L + 8} 8 ${L - 3} 2.4 ${L - 6} Z`,
          ),
        -36 + i * 23,
        304,
        0.92,
        i % 3 === 1 ? "iron" : "metal",
        { id: 108 + (i % 2) },
      );
    }
    on("M -20 -8 L 14 -9 L 24 0 L 14 8 L -20 7 Z", 134, 314, 1, "iron", { id: 110, t: 9 });
    on("M -5 0 L 5 0 L 6 84 L -6 84 Z", 130, 306, 1, "leather", { id: 111, t: 7 });
    ([["red", 168], ["metal", 182], ["red", 196]] as const).forEach(([m, x], i) => {
      on("M -4 0 L 4 0 L 3 32 L -3 32 Z", x, 320, 1, m, { id: 112 + i, t: 7 });
      put(
        tube(
          [[x, 288, F + 3], [x, 262 + i * 5, F + 3]],
          1.3,
          6,
        ),
        "metal",
        { id: 115 },
      );
    });
    {
      const l = ring(176, 212, F + 3, 22, 40);
      put(tube(l, 2.4, 8, false), "dark", { id: 116 });
      pen(l, { w: 0.6, over: 6 });
    }
    // the drawing of the finished car
    const D = [262, 222, 408, 326];
    put(block(D[0], D[1], W, D[2], D[3], W + 2, 0.4), "sheet", { id: 117 });
    edges(D[0], D[1], W + 2, D[2], D[3], W + 2.4, { w: 0.8, over: 20 });
    const S = 0.19;
    // in the colour it will have
    put(
      plate(flat(BODY).map(([x, y]) => [274 + x * S, 246 + y * S]), 0, 0.4),
      "swatch",
      { id: 40, xf: M4.move(0, 0, W + 2.2) },
    );
    for (const d of [
      "M 20 -32 C 8 -40 2 -58 3 -78 C 3 -95 4 -109 7 -120 C 42 -125 82 -135 118 -147 C 165 -165 225 -178 288 -178 C 336 -178 366 -161 412 -131 C 465 -134 535 -128 586 -108 C 620 -96 650 -63 651 -52 C 653 -42 648 -30 638 -25 L 581 -24 R 530 -47 53 24 -204 L 202 -23 R 150 -47 53 26 -206 L 96 -29 Z",
      "M 392 -130 C 366 -149 340 -167 296 -169 C 246 -170 204 -161 168 -146 C 188 -138 230 -134 270 -132 C 320 -129 360 -129 392 -130 Z",
      "R 150 -47 44 0 360 Z", "R 530 -47 44 0 360 Z", "M -20 0 L 690 0",
    ])
      pen(
        flat(d).map(([x, y]) => [274 + x * S, 246 + y * S, W + 3]),
        { c: "faint", w: 0.9, over: 4, a: 1 },
      );
    // bench with a vice and tins, behind the car
    put(block(420, 92, W + 2, 700, 100, W + 74, 1.5), "wood", { id: 118 });
    edges(420, 92, W + 2, 700, 100, W + 74, { w: 0.7, over: 20, a: 0.8 });
    for (const x of [428, 684]) for (const z of [W + 8, W + 64]) put(block(x, 0, z, x + 8, 92, z + 7, 1), "wood", { id: 119 });
    put(block(428, 24, W + 8, 692, 29, W + 70, 1), "wood", { id: 119 });
    ([[448, 11, 24, "iron"], [474, 9, 32, "red"], [496, 9, 28, "metal"], [522, 13, 18, "leather"]] as const).forEach(([x, r, h, m], i) => {
      put(
        turned(
          lathe(
            [[0, 0], [r, 0], [r, h], [r * 0.5, h + 3], [r * 0.5, h + 6], [0, h + 6]],
            22,
            0.3,
          ),
          M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [x, 100, W + 34]),
        ),
        m,
        { id: 121 + i },
      );
    });
    put(block(636, 100, W + 40, 676, 108, W + 60, 2), "iron", { id: 125 });
    put(block(640, 108, W + 42, 654, 124, W + 58, 2), "iron", { id: 126 });
    put(block(658, 108, W + 42, 668, 124, W + 58, 2), "metal", { id: 128 });
    put(cyl([668, 113, W + 50], [688, 113, W + 50], 2.4, 10), "metal", { id: 129 });
  });
  // the red chest on its castors
  as("chest", "chest", () => {
    const C = [752, 12, -58, 838, 150, 14] as const;
    put(block(...C, 2), "chest", { id: 132 });
    edges(...C, { w: 0.95, over: 20 });
    for (let i = 0; i < 6; i++) {
      const y = 22 + i * 21;
      put(block(757, y, 14, 833, y + 18, 16.5, 0.8), "chest", { id: 133 + (i % 2) });
      put(
        tube(
          [[778, y + 12, 18.5], [812, y + 12, 18.5]],
          1.5,
          8,
        ),
        "chrome",
        { id: 135 },
      );
      put(block(750, y, -53, 752, y + 18, 9, 0.6), "chest", { id: 133 + (i % 2) });
    }
    for (const x of [762, 828])
      for (const z of [-50, 6]) {
        put(cyl([x, 6, z - 3], [x, 6, z + 3], 6, 18), "tyre", { id: 136 });
        put(block(x - 3, 6, z - 4, x + 3, 12, z + 4, 0.6), "iron", { id: 138 });
      }
    put(
      turned(
        lathe(
          [[0, 0], [9, 0], [16, 13], [15, 13], [8.4, 1.4], [0, 1.4]],
          28,
          0.3,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [776, 150, -8]),
      ),
      "metal",
      { id: 140 },
    );
    put(
      turned(
        lathe(
          [[0, 0], [7, 0], [7, 22], [3, 27], [3, 33], [0, 33]],
          20,
          0.3,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [812, 150, -30]),
      ),
      "iron",
      { id: 141 },
    );
    put(block(796, 150, -6, 826, 157, 8, 1.5), "red", { id: 142 });
  });
  // the lamp
  as("lamp", "lamp", () => {
    const o = {},
      L = M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], LAMP);
    put(
      lathe(
        [[43, 0], [44, 1.5], [36, 13], [18, 25], [11, 36], [7, 38], [6, 48], [0, 50]],
        44,
        0.35,
      ),
      "iron",
      { ...o, xf: L, id: 144 },
    );
    put(
      lathe(
        [[42, 0.4], [34, 12], [16, 23], [0, 26]].reverse(),
        44,
        0.6,
      ),
      "light",
      { ...o, xf: L, id: 145 },
    );
    put(
      lathe(
        [[0, -7], [9, -5], [13, 3], [9, 13], [0, 15]],
        24,
        0.9,
      ),
      "light",
      { ...o, xf: L, id: 145 },
    );
    pen(
      ring(0, 0, 0, 43.5, 60).map((p) => [LAMP[0] + p[0], LAMP[1], LAMP[2] + p[1]]),
      { ...o, w: 1, over: 18 },
    );
    put(
      tube(
        [[LAMP[0], 386, LAMP[2]], [LAMP[0], 700, LAMP[2]]],
        1,
        6,
      ),
      "iron",
      o,
    );
    pen(
      [[LAMP[0], 386, LAMP[2]], [LAMP[0], 640, LAMP[2]]],
      { ...o, w: 0.7 },
    );
  });
  // the draughtsman's own lines, left on the paper: axles, circles on the floor, a box to put the car in
  const g: Pen = { c: "faint", w: 0.6, over: 40, twice: false, part: "lines" };
  for (const x of [150, 530]) {
    pen(
      [[x, 47, -190], [x, 47, 200]],
      { ...g, a: 0.7 },
    );
    pen(
      [[x, 0.5, -210], [x, 0.5, 230]],
      { ...g, a: 0.8 },
    );
    for (const z of [-129, 129])
      pen(
        [[x, -4, z], [x, 118, z]],
        { ...g, a: 0.6 },
      );
  }
  for (const z of [-129, 129])
    pen(
      [[-70, 0.5, z], [760, 0.5, z]],
      { ...g, a: 0.9 },
    );
  pen(
    [[-90, 0.5, 0], [800, 0.5, 0]],
    { ...g, a: 0.5 },
  );
  for (const s of [-1, 1]) {
    const l = [
      [-30, 128, s * 96], [70, 138, s * 100], [180, 181, s * 74], [280, 187, s * 70], [370, 170, s * 74], [470, 138, s * 78],
      [600, 108, s * 66], [700, 72, s * 40],
    ];
    pen(curve(l, 8), { ...g, a: s > 0 ? 0.5 : 0.25, over: 30 });
  }
  pen(ring(150, 47, 131, 58, 60, -40, 330), { ...g, a: 0.55, over: 14 });
  pen(
    [[4, 0.5, -170], [4, 0.5, 190]],
    { ...g, a: 0.6 },
  );
  pen(
    [[652, 0.5, -170], [652, 0.5, 190]],
    { ...g, a: 0.6 },
  );
}

// ---- what hangs on the wall over the bench, one of them in each garage (WALLS in logic/car-look.ts)
export function hangings() {
  const F = WALL.back + 2,
    onWall = (z: number) => M4.move(0, 0, F + z),
    disc = (x: number, y: number, r: number, z: number, t: number, mat: string, id: number) =>
      put(cyl([x, y, F + z], [x, y, F + z + t], r, 40, 0.6), mat, { id });
  as("wall:pennants", "world", () => {
    // two strings of flags, from the drawing to the corner
    for (const [x0, x1, y0, sag] of [[424, 690, 318, 34], [690, 940, 318, 30]]) {
      const at = (t: number): P => [mix(x0, x1, t), y0 - Math.sin(t * Math.PI) * sag, F + 2];
      pen(Array.from({ length: 17 }, (_, i) => at(i / 16)), { w: 0.9, over: 6 });
      for (let i = 0; i < 9; i++) {
        const [a, b] = [at((i + 0.12) / 9), at((i + 0.88) / 9)],
          tip = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 33];
        put(plate([a, b, tip], 0, 1.4), ["swatch", "cup", "red"][i % 3], { id: 41 + (i % 3), xf: onWall(1) });
        pen([a, tip, b].map((p) => [p[0], p[1], F + 3]), { w: 0.7, over: 3, twice: false });
      }
    }
  });
  as("wall:clock", "world", () => {
    disc(478, 268, 36, 0, 5, "red", 44);
    disc(478, 268, 31, 5, 1, "cup", 45);
    for (let i = 0; i < 12; i++) {
      const a = i * 30 * RAD,
        p = (r: number): P => [478 + Math.cos(a) * r, 268 + Math.sin(a) * r, F + 7];
      pen([p(24), p(29)], { c: "ink", w: i % 3 ? 0.8 : 1.6, over: 0, twice: false });
    }
    pen([[478, 268, F + 7], [464, 280, F + 7]], { c: "ink", w: 2, over: 1 });
    pen([[478, 268, F + 7], [494, 288, F + 7]], { c: "ink", w: 1.3, over: 1 });
    // and a poster: the road by the sea
    const [x0, y0, x1, y1] = [716, 176, 812, 312];
    put(block(x0, y0, F - 1, x1, y1, F + 2, 0.4), "cup", { id: 46 });
    put(block(x0 + 6, y0 + 28, F + 2, x1 - 6, y1 - 6, F + 2.6, 0.1), "swatch", { id: 47 });
    disc(784, 280, 12, 2.6, 0.6, "cup", 48);
    put(plate([[722, 204], [806, 204], [806, 236], [780, 256], [758, 238], [742, 248], [722, 230]], 0, 0.8), "sheet", { id: 49, xf: onWall(3) });
    edges(x0, y0, F + 2, x1, y1, F + 2.4, { w: 0.9, over: 14 });
    pen([[728, 190, F + 3], [800, 190, F + 3]], { c: "ink", w: 2, over: 0 });
  });
  as("wall:trophies", "world", () => {
    for (const [x0, x1, y] of [[430, 548, 214], [700, 850, 214]]) box8(x0, y, F, x1, y + 5, F + 30, "wood", { id: 50 }, { w: 0.8, over: 14 });
    ([[452, 1, "copper"], [490, 1.25, "cup"], [528, 0.9, "copper"], [820, 1.1, "copper"]] as const).forEach(([x, s, mat], i) =>
      put(
        turned(
          lathe([[0, 0], [9, 0], [9, 5], [3, 8], [2.4, 16], [9, 24], [12, 38], [10.6, 38], [7, 26], [0, 22]].map(([r, h]) => [r * s, h * s]), 26, 0.5),
          M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [x, 219, F + 15]),
        ),
        mat,
        { id: 51 + i },
      ),
    );
    // a helmet in the car's colour
    const head = Array.from({ length: 11 }, (_, i) => [Math.cos((i / 10) * 100 * RAD - 10 * RAD) * 21, Math.sin((i / 10) * 100 * RAD - 10 * RAD) * 23 + 8]);
    put(turned(lathe([[0, 0], [17, 0], ...head], 30, 0.8), M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [748, 219, F + 21])), "swatch", { id: 55 });
    box8(735, 226, F + 34, 761, 236, F + 44, "dark", { id: 56, b: 2 });
  });
  as("wall:sign", "world", () => {
    // a spanner in a ring of light
    const [x, y] = [776, 252];
    put(tube(ring(x, y, F + 8, 50, 48), 3, 8, false), "light", { id: 57 });
    disc(x, y, 43, 0, 4, "red", 58);
    const s = flat("M -7 -44 L -7 -30 L 7 -30 L 7 -44 C 18 -36 18 -20 6 -14 L 6 14 C 18 20 18 36 7 44 L 7 30 L -7 30 L -7 44 C -18 36 -18 20 -6 14 L -6 -14 C -18 -20 -18 -36 -7 -44 Z").map(([a, b]) => {
      const q = 40 * RAD;
      return [x + (a * Math.cos(q) - b * Math.sin(q)) * 0.86, y + (a * Math.sin(q) + b * Math.cos(q)) * 0.86];
    });
    put(plate(s, 0, 3, 0.6), "cup", { id: 59, xf: onWall(4) });
    pen([...s, s[0]].map((p) => [p[0], p[1], F + 7.4]), { w: 0.8, over: 3 });
    // and a row of number plates
    ["swatch", "cup", "red"].forEach((mat, i) => box8(434, 292 - i * 34, F, 516, 314 - i * 34, F + 2, mat, { id: 60 + i }, { w: 0.8, over: 5 }));
  });
}

// ---- the rest of the garage: what lifts, carries and opens
export const WALL = { back: -262, right: 952, left: -330, near: 440 };
export const DOOR = [205, 332];
export const STOOL = [778, -160];
/** a flat piece from a corner, along two edges */
const sheet = (o: P, a: P, b: P, n: P, k = 1) => {
  const m: Mesh = { p: [], n: [], i: [] };
  for (let i = 0; i <= k; i++)
    for (let j = 0; j <= k; j++) {
      m.p.push(add(add(o, a, i / k), b, j / k));
      m.n.push(n);
      if (i && j) {
        const q = i * (k + 1) + j;
        m.i.push(q, q - k - 2, q - 1, q, q - k - 1, q - k - 2);
      }
    }
  return m;
};
export function garage() {
  const { right: R, left: L, near: Z, back: W } = WALL,
    [dz, dh] = DOOR;
  // the wall with the door in it
  as("wallR", "world", () => {
    for (const [a, b, y0, y1] of [[W, -dz, 0, dh], [dz, Z, 0, dh], [W, Z, dh, 440], [W, Z, 440, 1400]])
      put(sheet([R, y0, a], [0, 0, b - a], [0, y1 - y0, 0], [-1, 0, 0], 3), "wall", { id: 2, part: y0 > 400 ? "wallR^" : "wallR" });
    box8(R - 26, dh - 2, -dz - 14, R - 1, dh + 34, dz + 14, "iron", { id: 151, b: 4 }, { w: 0.9 });
    for (const s of [-1, 1]) box8(R - 9, 0, s * dz - 5, R - 1, dh, s * dz + 5, "iron", { id: 152 }, { w: 0.7, a: 0.7 });
    pen(
      [[R - 1, 0.5, W], [R - 1, 0.5, -dz]],
      { w: 0.8, a: 0.6, c: "faint" },
    );
    pen(
      [[R - 1, 0.5, dz], [R - 1, 0.5, Z]],
      { w: 0.8, a: 0.6, c: "faint" },
    );
    box8(R - 8, 116, dz + 34, R - 1, 146, dz + 54, "red", { id: 153 }, { w: 0.6, over: 5 });
    put(cyl([R - 8, 136, dz + 44], [R - 11, 136, dz + 44], 3.4, 14), "cup", { id: 154 });
    put(cyl([R - 8, 125, dz + 44], [R - 11, 125, dz + 44], 3.4, 14), "dark", { id: 155 });
    {
      const c = [R - 11, 60, dz + 110];
      put(cyl(c, add(c, [0, 56, 0]), 10, 22, 3), "red", { id: 156 });
      put(cyl(add(c, [0, 56, 0]), add(c, [0, 66, 0]), 3.4, 12), "iron", { id: 157 });
      put(tube(curve([add(c, [0, 62, 0]), add(c, [-8, 64, 8]), add(c, [-11, 50, 12]), add(c, [-10, 26, 11])], 6), 1.8, 8), "dark", { id: 158 });
    }
  });
  as("door", "door", () => {
    for (let i = 0; i < 20; i++) put(block(R - 7, i * 16.6, -dz + 3, R - 2, i * 16.6 + 15.4, dz - 3, 1.6), "under", { id: 159 + (i % 2) });
    for (let i = 0; i < 20; i++)
      pen(
        [[R - 7.6, i * 16.6 + 15.8, -dz + 4], [R - 7.6, i * 16.6 + 15.8, dz - 4]],
        { w: 0.55, a: 0.5, over: 0, twice: false },
      );
    box8(R - 10, 0, -dz + 3, R - 1, 7, dz - 3, "iron", { id: 161 }, { w: 0.8 });
  });
  // the wall behind the first view: a window on the evening, shelves
  as("wallN", "world", () => {
    for (const [a, b, part] of [[0, 440, "wallN"], [440, 1400, "wallN^"]] as const)
      put(sheet([L, a, Z], [R - L, 0, 0], [0, b - a, 0], [0, 0, -1], 3), "wall", { id: 2, part });
    pen(
      [[L, 0.5, Z - 1], [R, 0.5, Z - 1]],
      { w: 0.8, a: 0.6, c: "faint" },
    );
    const w = [430, 138, 742, 318];
    put(block(w[0], w[1], Z - 3, w[2], w[3], Z - 1, 0.5), "dusk", { id: 162 });
    put(
      plate(
        [[w[0], w[1]], [w[2], w[1]], [w[2], 186], [680, 204], [610, 190], [540, 176], [480, 168], [w[0], 172]],
        Z - 4.5,
        Z - 3.2,
      ),
      "hill",
      { id: 163 },
    );
    for (const x of [w[0], 534, 638, w[2]]) box8(x - 4, w[1], Z - 9, x + 4, w[3], Z - 2, "wood", { id: 164 });
    for (const y of [w[1], 232, w[3]]) box8(w[0] - 5, y - 4, Z - 9, w[2] + 5, y + 4, Z - 2, "wood", { id: 164 });
    edges(w[0] - 5, w[1] - 4, Z - 9.5, w[2] + 5, w[3] + 4, Z - 9, { w: 0.9, over: 18 });
    box8(w[0] - 14, w[1] - 12, Z - 26, w[2] + 14, w[1] - 5, Z - 2, "wood", { id: 165 }, { w: 0.6 });
    put(
      turned(
        lathe(
          [[0, 0], [10, 0], [13, 16], [0, 16]],
          18,
          0.3,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [470, 133, Z - 15]),
      ),
      "leather",
      { id: 166 },
    );
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7,
        l = [
          [470, 149, Z - 15], [470 + Math.cos(a) * 9, 166 + (i % 3) * 5, Z - 15 + Math.sin(a) * 6],
          [470 + Math.cos(a) * 21, 163 + (i % 4) * 7, Z - 15 + Math.sin(a) * 9],
        ];
      put(
        tube(curve(l, 5), (t) => 0.6 + 2.6 * Math.sin(t * Math.PI) ** 2, 6),
        "tree",
        { id: 167 },
      );
    }
    for (const x of [-60, 330]) box8(x, 0, Z - 66, x + 8, 236, Z - 6, "iron", { id: 168 });
    for (const y of [22, 92, 162, 228]) box8(-60, y, Z - 68, 338, y + 6, Z - 5, "wood", { id: 169 }, { w: 0.6 });
    (
      [
      [-40, 28, 70, 44, "leather"], [44, 28, 60, 34, "sheet"], [226, 28, 84, 50, "leather"], [-44, 98, 54, 30, "iron"],
      [22, 98, 40, 42, "red"], [250, 98, 66, 36, "sheet"], [-30, 168, 76, 32, "sheet"], [66, 168, 46, 44, "leather"],
      [140, 168, 70, 26, "iron"],
    ] as const).forEach(([x, y, a, h, m], i) => {
      box8(x, y, Z - 60, x + a, y + h, Z - 16, m, { id: 170 + i, b: 2 }, { w: 0.55, over: 4 });
    });
    for (const x of [128, 176])
      put(
        turned(
          lathe(
            [[24, -10], [30, -11], [33, -7], [33, 7], [30, 11], [24, 10]],
            36,
            0.8,
          ),
          M4.move(x, 61, Z - 38),
        ),
        "tyre",
        { id: 101 },
      );
    (
      [
      [96, 12, 34, "red"], [126, 10, 28, "metal"], [156, 13, 38, "cup"], [190, 11, 30, "iron"], [220, 9, 24, "leather"],
    ] as const).forEach(([x, r, h, m], i) =>
      put(
        turned(
          lathe(
            [[0, 0], [r, 0], [r, h], [r * 0.9, h + 2], [0, h + 2]],
            20,
            0.3,
          ),
          M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [x, 98, Z - 38]),
        ),
        m,
        { id: 180 + i },
      ),
    );
    [0, 1, 2, 3, 4, 5, 6].forEach((i) =>
      box8(236 + i * 11, 168, Z - 52, 245 + i * 11, 196 + ((i * 7) % 12), Z - 18, ["red", "sheet", "cup", "leather", "iron", "sheet", "red"][i], {
        id: 186 + i,
      }),
    );
  });
  as("wallL", "world", () => {
    for (const [a, b, part] of [[0, 440, "wallL"], [440, 1400, "wallL^"]] as const)
      put(sheet([L, a, W], [0, 0, Z - W], [0, b - a, 0], [1, 0, 0], 3), "wall", { id: 2, part });
    pen(
      [[L + 1, 0.5, W], [L + 1, 0.5, Z]],
      { w: 0.8, a: 0.6, c: "faint" },
    );
    box8(L + 1, 0, 60, L + 6, 288, 190, "sheet", { id: 171 }, { w: 0.9, over: 16 });
    for (const [a, b] of [[20, 128], [146, 268]])
      edges(L + 6, a, 78, L + 6.5, b, 172, { w: 0.55, over: 3, a: 0.7 });
    put(cyl([L + 6, 134, 176], [L + 14, 134, 176], 3, 12), "chrome", { id: 172 });
    put(
      tube(
        [[L + 14, 134, 178], [L + 14, 134, 164]],
        2,
        8,
      ),
      "chrome",
      { id: 172 },
    );
    for (let i = 0; i < 4; i++)
      put(
        turned(
          lathe(
            [[22, -13], [36, -15], [44, -11], [45.5, 0], [44, 11], [36, 15], [22, 13]],
            44,
            0.8,
          ),
          M4.basis([1, 0, 0], [0, 0, 1], [0, -1, 0], [L + 62 + (i % 2) * 5, 15 + i * 30, -178 - (i % 3) * 3]),
        ),
        "tyre",
        { id: 101 + i },
      );
    for (let i = 0; i < 4; i++)
      pen(
        ring(0, 0, 0, 45.6, 40).map((p) => [L + 62 + (i % 2) * 5 + p[0], 30 * i + 26, -178 - (i % 3) * 3 + p[1]]),
        { w: 0.8, over: 8, twice: false },
      );
    {
      const l = [[L + 14, 0, -70], [L + 5, 210, -76]];
      put(tube(l, 2.2, 8), "leather", { id: 173 });
      box8(L + 4, 0, -92, L + 22, 26, -48, "wood", { id: 174, b: 3 });
    }
  });
  // where they sit when the timer stops
  as("stool", "world", () => {
    const [x, z] = STOOL,
      up = M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [x, 58, z]);
    put(
      turned(
        lathe(
          [[0, 0], [15, 0], [18, 3], [18, 6], [14, 8.5], [0, 9]],
          30,
          0.8,
        ),
        up,
      ),
      "leather",
      { id: 175 },
    );
    for (let i = 0; i < 4; i++) {
      const a = (i * 90 + 45) * RAD;
      put(
        tube(
          [[x + Math.cos(a) * 9, 59, z + Math.sin(a) * 9], [x + Math.cos(a) * 18, 0.5, z + Math.sin(a) * 18]],
          1.9,
          8,
        ),
        "metal",
        { id: 176 },
      );
    }
    const l = ring(x, z, 0, 14.4, 30).map((p) => [p[0], 20, p[1]]);
    put(tube(l, 1.3, 6, false), "metal", { id: 176 });
  });
  const mug = (xf: Matrix) => {
    put(
      lathe(
        [[0, 0], [5.4, 0], [5.8, 1], [5.8, 13], [4.9, 13], [4.8, 3], [0, 3]],
        24,
        0.4,
      ),
      "cup",
      { id: 177, xf },
    );
    put(
      turned(
        tube(
          Array.from({ length: 11 }, (_, i) => {
            const a = mix(-80, 80, i / 10) * RAD;
            return [5.4 + Math.cos(a) * 4, Math.sin(a) * 4.4, 0];
          }),
          0.9,
          6,
        ),
        M4.mul(xf, M4.basis([1, 0, 0], [0, 0, 1], [0, -1, 0], [0, 0, 7])),
      ),
      "cup",
      { id: 177 },
    );
  };
  as("mugThere", "world", () => mug(M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [606, 100, WALL.back + 54])));
  as("mug", "hA", () => mug(M4.basis([0, 0, 1], [0, 1, 0], [-1, 0, 0], [6, 1.4, -8.2])));

  // the hoist: rolls on its legs, lifts with its boom. It stands here with the engine in its place on the car.
  as("crane", "crane", () => {
    for (const s of [-1, 1]) {
      box8(474, 5, s * 30 - 4, 752, 13, s * 30 + 4, "red", { id: 181, b: 1.4 }, { w: 0.6, over: 6, twice: false });
      for (const x of [480, 750]) {
        put(cyl([x, 6, s * 30 - 3 + (x > 700 ? s * 12 : 0)], [x, 6, s * 30 + 3 + (x > 700 ? s * 12 : 0)], 6, 16), "tyre", { id: 136 });
      }
    }
    box8(716, 5, -46, 756, 14, 46, "red", { id: 182, b: 1.4 }, { w: 0.6, over: 5 });
    box8(719, 13, -8, 735, 258, 8, "red", { id: 183, b: 1.6 }, { w: 0.8, over: 9 });
    for (const s of [-1, 1]) {
      const l = [[727, 122, s * 7], [748, 14, s * 34]];
      put(tube(l, 3, 8), "red", { id: 184 });
      put(
        plate(
          [[-13, -14], [13, -14], [9, 14], [-9, 14]],
          0,
          2,
          0.5,
        ),
        "iron",
        { id: 185, xf: M4.move(727, 262, s * 8.4 + (s < 0 ? -2 : 0)) },
      );
      put(cyl([727, 262, s * 10], [727, 262, s * 13], 5, 14), "chrome", { id: 186 });
    }
    for (const s of [-1, 1])
      put(
        tube(
          curve(
            [[734, 126, s * 7], [752, 136, s * 15], [768, 139, s * 24]],
            5,
          ),
          2.4,
          10,
        ),
        "iron",
        { id: 187 },
      );
    put(
      tube(
        [[768, 139, -25], [768, 139, 25]],
        2.6,
        12,
      ),
      "dark",
      { id: 188 },
    );
  });
  as("crane", "ram", () => {
    put(cyl([713, 106, 0], [687, 176, 0], 7, 18), "iron", { id: 189 });
    put(cyl([690, 168, 0], [656, 258, 0], 3.6, 14), "chrome", { id: 190 });
  });
  as("crane", "boom", () => {
    box8(488, 256, -6.4, 750, 270, 6.4, "red", { id: 191, b: 1.6 }, { w: 0.8, over: 9 });
    put(cyl([497, 262, -9], [497, 262, 9], 5.4, 16), "chrome", { id: 192 });
    box8(647, 247, -8, 663, 262, 8, "iron", { id: 193 });
  });
  as("crane", "hook", () => {
    for (let i = 0; i < 6; i++) {
      const c = [497, 252 - i * 6, 0],
        l = Array.from({ length: 13 }, (_, k) => {
          const a = (k / 12) * TAU,
            u = Math.sin(a) * 2.4,
            v = Math.cos(a) * 4.4;
          return add(c, i % 2 ? [u, v, 0] : [0, v, u]);
        });
      put(tube(l, 1, 6, false), i % 2 ? "metal" : "iron", { id: 194 });
    }
    put(
      tube(
        curve(
          [[497, 218, 0], [497, 210, 0], [502, 204, 0], [498, 198, 0], [491, 200, 0], [490, 205, 0]],
          5,
        ),
        2,
        8,
      ),
      "red",
      { id: 195 },
    );
  });
  as("sling", "hook", () => {
    for (const x of [462, 532])
      for (const z of [-19, 19]) {
        put(
          tube(
            [[497, 203, 0], [x, 158, z]],
            1,
            6,
          ),
          "metal",
          { id: 196 },
        );
        put(cyl([x, 151, z], [x, 159, z], 2.2, 8), "chrome", { id: 7 });
      }
  });

  // the arm under the ceiling: a beam that rolls, a trolley on it, two links and something to grip with
  as("arm", "bridge", () => {
    for (const s of [-1, 1]) box8(s * 12 - 5, 474, WALL.back, s * 12 + 5, 492, WALL.near, "iron", { id: 145 }, { w: 0.7, over: 14 });
  });
  as("arm", "trolley", () => {
    box8(-22, 458, -22, 22, 474, 22, "under", { id: 146, b: 3 }, { w: 0.7 });
    put(cyl([0, 438, 0], [0, 460, 0], 13, 26), "iron", { id: 147 });
    put(cyl([0, 440, -13], [0, 440, 13], 12, 26), "red", { id: 148 });
  });
  const link = (a: P, b: P, r0: number, r1: number, id: number) => {
    put(
      tube([a, b], (t) => mix(r0, r1, t), 16),
      "under",
      { id },
    );
    for (const t of [0.3, 0.72]) {
      const c = lerp(a, b, t);
      put(tube([add(c, [-3, 0, 0]), add(c, [3, 0, 0])], mix(r0, r1, t) + 1, 16), "red", { id: id + 1 });
    }
    put(tube(curve([add(a, [14, 8, 3]), add(lerp(a, b, 0.5), [0, 13, 4]), add(b, [-14, 7, 3])], 8), 1.5, 6), "dark", { id: id + 2 });
  };
  as("arm", "arm1", () => {
    link([0, 440, 0], [200, 440, 0], 9.4, 7.4, 150);
    put(cyl([200, 440, -11], [200, 440, 11], 10.4, 24), "red", { id: 153 });
  });
  as("arm", "arm2", () => {
    link([200, 440, 0], [400, 440, 0], 7.4, 5, 154);
  });
  as("arm", "claw", () => {
    put(cyl([0, -8, 0], [0, 8, 0], 8, 20), "red", { id: 157 });
    put(cyl([0, -26, 0], [0, -6, 0], 4.4, 16), "chrome", { id: 158 });
  });
  as("pads", "claw", () => {
    box8(-4, -31, -58, 4, -25, 58, "iron", { id: 160 }, { w: 0.5, over: 3, twice: false });
    for (const z of [-50, 50]) {
      put(cyl([0, -40, z], [0, -31, z], 2.4, 10), "chrome", { id: 161 });
      put(
        turned(
          lathe(
            [[10, 0], [9, 3], [4, 6], [0, 6]],
            22,
            0.6,
          ),
          M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -46, z]),
        ),
        "dark",
        { id: 162 },
      );
    }
  });
  as("grab", "claw", () => {
    for (const s of [-1, 1]) {
      put(
        tube(
          curve(
            [[0, -26, 0], [s * 30, -28, 0], [s * 50, -48, 0], [s * 51, -74, 0]],
            6,
          ),
          3.4,
          10,
        ),
        "iron",
        { id: 163 },
      );
      box8(s * 48 - 3, -84, -9, s * 48 + 3, -62, 9, "red", { id: 164 });
    }
  });

  // the lift: a piston out of the floor with four red arms
  as("piston", "piston", () => {
    put(cyl([326, -420, 0], [326, 18, 0], 17, 30), "chrome", { id: 165 });
    put(cyl([326, 14, 0], [326, 22, 0], 24, 30), "iron", { id: 166 });
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const d = [a * 128, 0, b * 58],
          l = len(d),
          u = mul(d, 1 / l);
        box8(
          12,
          -3,
          -7,
          l,
          3,
          7,
          "red",
          { id: 167, b: 1, xf: M4.basis(u, [0, 1, 0], cross(u, [0, 1, 0]), [326, 19, 0]) },
          { w: 0.55, over: 4, twice: false },
        );
        put(cyl([326 + d[0], 20, d[2]], [326 + d[0], 24, d[2]], 8, 18), "dark", { id: 168 });
      }
  });
  as("floor", "world", () => {
    put(
      turned(
        lathe(
          [[34, 0], [34, 0.8], [18, 0.8]],
          40,
          0.2,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [326, 0, 0]),
      ),
      "iron",
      { id: 169 },
    );
  });
  // the exhaust: two pipes, a box, two ends
  const exhaust = () => {
    for (const s of [-1, 1]) {
      put(
        tube(
          curve(
            [[404, 22, s * 15], [380, 15, s * 17], [310, 14, s * 22], [262, 14, s * 22]],
            7,
          ),
          4.6,
          14,
        ),
        "copper",
        { id: 171 },
      );
      put(
        tube(
          curve(
            [[206, 14, s * 24], [170, 14, s * 30], [110, 16, s * 40], [70, 22, s * 58], [30, 32, s * 62]],
            7,
          ),
          4.6,
          14,
        ),
        "copper",
        { id: 172 },
      );
      pen(
        curve(
          [[404, 27, s * 15], [380, 20, s * 17], [310, 19, s * 22], [262, 19, s * 22]],
          7,
        ),
        { w: 0.6, twice: false, over: 2 },
      );
    }
    put(block(204, 6, -38, 264, 21, 38, 6), "metal", { id: 173 });
    edges(204, 6, -38, 264, 21, 38, { w: 0.6, over: 4 });
  };
  as("exhaust", "exhaust", exhaust);
  as("g:exhaust", "car", exhaust, true);
  as("beams", "car", () => {
    for (const s of [-1, 1]) {
      const a = [622, 88, s * 88],
        l: P[] = [];
      void l;
      const m = lathe(
        [[7, 0], [150, 640]],
        28,
        0.4,
      );
      put(m, "beam", {
        to: GHOST,
        xf: M4.mul(M4.move(...a), M4.mul(M4.turn([0, 0, 1], -3.5), M4.basis([0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 0]))),
      });
    }
  });
  // what the mechanic looks things up on: a pane of light with the car on it
  as("slate", "slate", () => {
    const q = (x: number, y: number) => [0, y, x];
    put(sheet([0, -15, -24], [0, 0, 48], [0, 30, 0], [1, 0, 0], 2), 0, { to: GHOST });
    const o: Pen = { c: "cyan", over: 2, gap: 2.4, wob: 0.4 };
    pen([q(-24, -15), q(24, -15), q(24, 15), q(-24, 15), q(-24, -15)], { ...o, w: 0.8 });
    const S = 0.064;
    for (const d of [
      "M 20 -32 C 8 -40 2 -58 3 -78 C 3 -95 4 -109 7 -120 C 42 -125 82 -135 118 -147 C 165 -165 225 -178 288 -178 C 336 -178 366 -161 412 -131 C 465 -134 535 -128 586 -108 C 620 -96 650 -63 651 -52 C 653 -42 648 -30 638 -25 L 581 -24 L 202 -23 L 96 -29 Z",
      "R 150 -47 44 0 360 Z", "R 530 -47 44 0 360 Z",
    ])
      pen(
        flat(d).map(([x, y]) => q((x - 326) * S, y * S - 8)),
        { ...o, w: 0.6, twice: false },
      );
    for (const [y, l] of [[11, 26], [8, 18]])
      pen([q(-20, y), q(-20 + l, y)], { ...o, w: 0.5, twice: false });
  });
}

// ---- outside: the front of the garage, the drive, the coast road
export const roadZ = (x: number) => {
  const t = Math.max(0, (x - 2300) / 1000);
  return 760 * (1 - Math.cos(t * 0.5));
};
export function outside() {
  const X = 974,
    [dz, dh] = DOOR;
  as("facade", "world", () => {
    for (const [a, b, y0, y1] of [[-470, -dz, 0, dh], [dz, 640, 0, dh], [-470, 640, dh, 452]])
      put(sheet([X, y0, a], [0, 0, b - a], [0, y1 - y0, 0], [1, 0, 0], 2), "stone", { id: 21 });
    for (const [a, b] of [[-470, -dz], [dz, 640]])
      pen(
        [[X + 1, 0, a], [X + 1, 0, b]],
        { w: 0.9 },
      );
    pen(
      [[X + 1, 0, -dz], [X + 1, dh, -dz], [X + 1, dh, dz], [X + 1, 0, dz]],
      { w: 1.3, over: 16 },
    );
    for (const z of [-470, 640])
      pen(
        [[X + 1, 0, z], [X + 1, 452, z]],
        { w: 1, over: 20 },
      );
    for (let i = 0; i < 26; i++) {
      const y = 24 + ((i * 37) % 410),
        z = -450 + ((i * 173) % 1060),
        l = 40 + ((i * 29) % 70);
      if (y < dh + 8 && z < dz + 8 && z + l > -dz - 8) continue;
      pen(
        [[X + 0.8, y, z], [X + 0.8, y, z + l]],
        { w: 0.5, a: 0.5, over: 3, twice: false },
      );
    }
    box8(X - 60, 452, -520, X + 58, 470, 690, "sheet", { id: 22, b: 2 }, { w: 1.1, over: 30 });
    put(
      plate(
        [[X - 60, 470], [X + 58, 470], [X - 60, 545]],
        -520,
        690,
      ),
      "iron",
      { id: 23 },
    );
    pen(
      [[X - 58, 545, -520], [X - 58, 545, 690]],
      { w: 0.8 },
    );
    for (const z of [-dz - 62, dz + 62]) {
      box8(X, 214, z - 8, X + 9, 250, z + 8, "iron", { id: 24 });
      put(block(X + 9, 218, z - 6, X + 17, 244, z + 6, 3), "light", { id: 25 });
    }
    for (const s of [-1, 1]) box8(944, 0, s * (dz + 6) - 6, X + 1, dh, s * (dz + 6) + 6, "stone", { id: 26 });
    box8(944, dh, -dz - 12, X + 1, dh + 8, dz + 12, "stone", { id: 26 });
  });
  as("outside", "world", () => {
    put(sheet([972, -0.6, -9000], [13500, 0, 0], [0, 0, 18000], [0, 1, 0], 24), "ground", { id: 3 });
    {
      const o: Mesh = { p: [], n: [], i: [] },
        r = 13000,
        k = 40;
      for (let i = 0; i <= k; i++)
        for (const y of [-300, 1500, 9000]) {
          const a = mix(-115, 115, i / k) * RAD;
          o.p.push([Math.cos(a) * r, y, Math.sin(a) * r]);
          o.n.push([-Math.cos(a), 0, -Math.sin(a)]);
          if (i && y > 0) {
            const q = o.p.length - 1;
            o.i.push(q, q - 3, q - 1, q - 3, q - 4, q - 1);
          }
        }
      put(o, "sky", { id: 2 });
    }
    // hills on the land side, one behind the other
    seed(11);
    for (const [x, z0, z1, h, k] of [[10800, 900, 9000, 1150, 0], [9000, 1900, 9000, 1500, 1], [6400, 2600, 9000, 900, 2]]) {
      const l: P[] = [],
        n = 26;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        l.push([mix(z0, z1, t), h * Math.sin((Math.min(1, t * 1.9) * Math.PI) / 2) * (0.72 + 0.28 * Math.sin(t * 9 + k * 2)) + 4]);
      }
      put(plate([...l, [z1, -4], [z0, -4]], 0, 1), "hill", { id: 27 + k, xf: M4.basis([0, 0, 1], [0, 1, 0], [-1, 0, 0], [x, 0, 0]) });
      pen(
        l.map(([z, y]) => [x - 4, y, z]),
        { w: 3.4, over: 60, gap: 60, a: 0.8, wob: 5 },
      );
    }
    // cypresses by the road, posts and a rail on the side of the sea
    [
      [1500, 640, 360], [1840, 700, 420], [2260, -640, 380], [2700, 0, 460], [3250, 0, 430], [3900, 0, 500], [4500, 0, 440], [5200, 0, 480],
      [6000, 0, 470], [7000, 0, 500], [8200, 0, 480],
    ].forEach(([x, z, h], i) => {
      const c = [x, 0, z || roadZ(x) + 560 + ((i * 97) % 160)],
        r = h * 0.13,
        xf = M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], c);
      put(
        lathe(
          [[4, 0], [5, h * 0.1], [r * 0.7, h * 0.12], [r, h * 0.3], [r * 0.86, h * 0.55], [r * 0.5, h * 0.82], [r * 0.12, h]],
          14,
          0.8,
        ),
        "tree",
        { id: 31 + i, xf },
      );
      for (const a of [40, 160, 250, 310]) {
        const q = (t: number, w: number) => add(c, [Math.cos(a * RAD) * w * r, h * t, Math.sin(a * RAD) * w * r]);
        pen(curve([q(0.14, 0.75), q(0.32, 1.04), q(0.6, 0.86), q(0.98, 0.1)], 8), { w: 1.5, over: 8, gap: 16, a: 0.8, twice: false, wob: 3 });
      }
    });
    for (let x = 2500, l = null; x < 10500; x += 260) {
      const c = [x, 0, roadZ(x) - 390];
      put(block(c[0] - 5, 0, c[2] - 5, c[0] + 5, 62, c[2] + 5, 1), "iron", { id: 28 });
      if (l)
        for (const y of [56, 36]) {
          put(
            tube(
              [[l[0], y, l[2]], [c[0], y, c[2]]],
              3,
              5,
              false,
            ),
            "metal",
            { id: 29 },
          );
          pen(
            [[l[0], y + 3, l[2]], [c[0], y + 3, c[2]]],
            { w: 1.2, over: 3, twice: false, gap: 40 },
          );
        }
      l = c;
    }
    for (let i = 0; i < 26; i++) {
      const a = mix(-70, 60, (i * 0.618) % 1) * RAD,
        r = 12600,
        y = 2600 + ((i * 977) % 3400),
        s = 14 + (i % 3) * 7;
      pen(
        [[Math.cos(a) * r, y - s, Math.sin(a) * r], [Math.cos(a) * r, y + s, Math.sin(a) * r]],
        { w: 2.4, a: 0.5, over: 0, twice: false, gap: 60 },
      );
    }
  });
}
