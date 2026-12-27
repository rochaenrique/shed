import { M4, TAU, add, mix } from "./maths";
import type { P } from "./maths";
import { as, block, bolt, curve, cyl, edges, lathe, pen, plate, put, ring, tube, turned } from "./mesh";
import { hub } from "./car";

// ---- under the missing front: twelve cylinders, and what holds them
export const PIVOT = [557, 116, 21]; // the bolt the wrench is on
export function engine() {
  const X0 = 442,
    X1 = 552;
  put(
    plate(
      [[-30, 48], [-22, 38], [22, 38], [30, 48], [30, 62], [17, 78], [-17, 78], [-30, 62]],
      0,
      X1 - X0,
      2,
    ),
    "metal",
    { id: 11, xf: M4.basis([0, 0, 1], [0, 1, 0], [1, 0, 0], [X0, 0, 0]) },
  );
  put(block(X0 + 8, 28, -18, X1 - 12, 40, 18, 3), "iron", { id: 13 });
  for (let i = 0; i < 7; i++) put(block(X0 + 8 + i * 15, 44, 28, X0 + 11 + i * 15, 63, 32.5, 0.6), "metal", { id: 11 });
  put(cyl([X0 - 34, 56, 0], [X0, 56, 0], 17), "iron", { id: 17 });
  put(cyl([X0 - 12, 58, 0], [X0, 58, 0], 29), "metal", { id: 18 });
  for (const s of [-1, 1]) {
    // a bank leans out 30 degrees: its own axes, x along the car, y up the cylinders, z outwards
    const B = M4.mul(M4.move(0, 60, 0), M4.turn([1, 0, 0], s * 30));
    put(block(X0 + 2, 4, -15, X1 - 2, 28, 15, 1.5), "metal", { id: 21 + s, xf: B });
    put(block(X0, 28, -15.5, X1, 33, 15.5, 1), "iron", { id: 24 + s, xf: B });
    const cover = plate(
      [[-14, 33], [14, 33], [14, 38], [9, 43.5], [-9, 43.5], [-14, 38]],
      0,
      X1 - X0 - 4,
      1.4,
    );
    put(cover, "red", { id: 27 + s, xf: M4.mul(B, M4.basis([0, 0, 1], [0, 1, 0], [1, 0, 0], [X0 + 2, 0, 0])) });
    for (const z of [-6, -2, 2, 6]) put(block(X0 + 8, 43, z - 0.7, X1 - 10, 44.7, z + 0.7, 0.3), "red", { id: 27 + s, xf: B });
    for (let i = 0; i < 7; i++)
      for (const z of [-12, 12]) put(cyl([X0 + 7 + i * 16, 37, z], [X0 + 7 + i * 16, 40.5, z], 1.4, 6, 0.3), "chrome", { id: 7, xf: B });
    pen(
      [[X0 + 2, 33, 14.4 * s], [X1 - 2, 33, 14.4 * s]],
      { xf: B, w: 0.8 },
    );
    pen(
      [[X0 + 4, 43.8, 9 * s], [X1 - 4, 43.8, 9 * s]],
      { xf: B, w: 0.7 },
    );
    // six pipes down to the exhaust, six across to the intake
    for (let i = 0; i < 6; i++) {
      const x = X0 + 11 + i * 17.5,
        a = M4.at(B, [x, 21, 15 * s]),
        l = curve([a, add(a, [0, -1, 9 * s]), [x + 7, 62 - 2, s * 47], [x + 15, 50, s * 46]], 6);
      put(tube(l, 3.7, 12), "copper", { id: 33 + (i % 2) });
      put(cyl(M4.at(B, [x, 21, 14 * s]), M4.at(B, [x, 21, 17 * s]), 5.4, 12), "iron");
    }
    put(
      tube(
        curve(
          [[X0 + 22, 48, s * 46], [X1 - 30, 47, s * 46], [X0 + 100, 46, s * 45], [X0 + 60, 36, s * 44].map((v, i) => (i ? v : X1 + 2))].slice(0, 3),
          6,
        ),
        5.2,
        14,
      ),
      "copper",
      { id: 37 },
    );
    put(
      tube(
        curve(
          [[X0 + 24, 48, s * 46], [X0 - 6, 40, s * 44], [X0 - 60, 30, s * 36]],
          8,
        ),
        5.2,
        14,
      ),
      "copper",
      { id: 39 },
    );
    put(
      tube(
        [[X0 + 4, 111, s * 19], [X1 - 4, 111, s * 19]],
        (t) => 8.6 - 1.4 * (Math.abs(t - 0.5) * 2) ** 8,
        22,
      ),
      "chrome",
      { id: 41 + s },
    );
    for (const x of [X0 + 14, X0 + 52, X0 + 90])
      put(
        tube(
          [[x - 1.6, 111, s * 19], [x + 1.6, 111, s * 19]],
          9.6,
          22,
        ),
        "iron",
        { id: 44 },
      );
    for (let i = 0; i < 6; i++) {
      const x = X0 + 11 + i * 17.5,
        a = M4.at(B, [x, 30, -13 * s]);
      put(
        tube(
          curve(
            [[x, 107, s * 19], [x, 104, s * 9], [x, 97, s * 5], [a[0], a[1] + 2, a[2] * 0.9]],
            5,
          ),
          4,
          12,
        ),
        "metal",
        { id: 46 + (i % 2) },
      );
    }
    put(cyl([X1 - 6, 111, s * 19], [X1 + 6, 111, s * 19], 6.4), "iron", { id: 49 });
  }
  put(block(X0 + 12, 98, -8, X1 - 12, 107, 8, 2), "iron", { id: 51 }); // the coils, down the middle
  for (let i = 0; i < 6; i++)
    for (const s of [-1, 1])
      put(
        tube(
          curve(
            [
              [X0 + 16 + i * 16, 107, 3 * s], [X0 + 18 + i * 16, 114, 6 * s], [X0 + 14 + i * 16, 103, 26 * s],
              M4.at(M4.mul(M4.move(0, 60, 0), M4.turn([1, 0, 0], s * 30)), [X0 + 11 + i * 17.5, 43, 0]),
            ],
            5,
          ),
          0.9,
          6,
        ),
        "dark",
        { id: 52 },
      );
  // the front face: pulleys and their belt
  const wheels = [[96, 0, 9], [82, 25, 9.5], [82, -25, 9.5], [57, 0, 14], [58, 27, 6.5], [58, -27, 6.5]];
  put(
    plate(
      [[-26, 44], [26, 44], [34, 84], [20, 104], [-20, 104], [-34, 84]],
      0,
      4,
      1,
    ),
    "metal",
    { id: 55, xf: M4.basis([0, 0, 1], [0, 1, 0], [1, 0, 0], [X1, 0, 0]) },
  );
  for (const [y, z, r] of wheels) {
    put(
      turned(
        lathe(
          [[0, 4], [r * 0.35, 4], [r * 0.4, 2], [r * 0.75, 2], [r * 0.82, 5], [r, 5], [r, 0], [0, 0]].reverse(),
          32,
          0.3,
        ),
        M4.basis([0, 0, -1], [0, 1, 0], [1, 0, 0], [X1 + 6, y, z]),
      ),
      "chrome",
      { id: 57 },
    );
    bolt([X1 + 8, y, z], [1, 0, 0], 2);
    pen(
      ring(0, 0, 0, r, 30).map((p) => [X1 + 11.4, y + p[1], z + p[0]]),
      { w: 0.7, over: 5 },
    );
  }
  {
    const hull = [[96, 0, 9.8], [82, -25, 10.3], [58, -27, 7.3], [57, 0, 14.8], [58, 27, 7.3], [82, 25, 10.3]],
      pts: P[] = [];
    hull.forEach(([y, z, r], i) => {
      const p = hull[(i + 5) % 6],
        q = hull[(i + 1) % 6],
        A = Math.atan2(y - p[0], z - p[1]) + Math.PI / 2,
        B0 = Math.atan2(q[0] - y, q[1] - z) + Math.PI / 2;
      let d = B0 - A;
      while (d < 0) d += TAU;
      while (d > TAU) d -= TAU;
      if (d > Math.PI) d = 0;
      for (let k = 0; k <= 6; k++) {
        const a = A + (d * k) / 6 + Math.PI;
        pts.push([X1 + 9, y + Math.sin(a) * r, z + Math.cos(a) * r]);
      }
    });
    put(tube([...pts, pts[0]], 1.5, 6, false), "dark", { id: 59 });
  }
  // the bolt under the wrench
  put(cyl([PIVOT[0], 88, PIVOT[2]], [PIVOT[0], 106, PIVOT[2]], 3, 6, 0.4), "chrome", { id: 7 });
  put(block(550, 88, 12, 566, 96, 30, 1.5), "iron", { id: 61 });
}
export function front() {
  put(
    plate(
      [[-104, 40], [104, 40], [104, 108], [94, 122], [-94, 122], [-104, 108]],
      0,
      8,
      2,
    ),
    "body",
    { id: 63, xf: M4.basis([0, 0, 1], [0, 1, 0], [1, 0, 0], [408, 0, 0]) },
  );
  put(block(414, 116, -92, 428, 121, 92, 1.5), "iron", { id: 65 });
  pen(
    [[416, 122, -94], [416, 122, 94]],
    { w: 0.9 },
  );
  put(block(415, 58, -44, 418, 112, 22, 2), "inner", { id: 66 });
  for (const z of [-34, -11, 12])
    pen(
      [[418.4, 62, z], [418.4, 108, z]],
      { w: 0.4, a: 0.4, over: 2, twice: false },
    );
  put(cyl([416, 96, 52], [434, 96, 52], 13), "iron", { id: 67 });
  put(block(428, 92, 34, 446, 100, 44, 2), "metal", { id: 69 });
  put(cyl([437, 100, 39], [437, 110, 39], 4.5, 16), "inner", { id: 73 });
  put(
    tube(
      curve(
        [[416, 84, 70], [440, 78, 80], [470, 74, 84], [500, 80, 82]],
        6,
      ),
      1.3,
      6,
    ),
    "red",
    { id: 72 },
  );
  put(
    tube(
      curve(
        [[416, 78, 66], [440, 72, 74], [480, 64, 78], [520, 58, 92]],
        6,
      ),
      1.1,
      6,
    ),
    "dark",
    { id: 72 },
  );
  for (const s of [-1, 1]) {
    const z = (a: number, b: number) => [Math.min(a * s, b * s), Math.max(a * s, b * s)],
      [r0, r1] = z(50, 63);
    put(block(410, 40, r0, 634, 56, r1, 2), "iron", { id: 75 });
    edges(410, 40, r0, 634, 56, r1, { w: 0.55, a: 0.75, twice: false });
    for (const x of [440, 466, 580, 604]) put(cyl([x, 48, s * 62.6], [x, 48, s * 63.4], 3.6, 16, 0.1), "dark");
    // tower, spring, arms, hub and brake
    put(
      turned(
        lathe(
          [[17, 0], [17, 4], [14, 7], [8, 7], [8, 9], [0, 9]],
          30,
          0.3,
        ),
        M4.basis([1, 0, 0], [0, 0, -1], [0, 1, 0], [530, 93, s * 86]),
      ),
      "iron",
      { id: 77 },
    );
    for (let i = 0; i < 3; i++) bolt([530 + Math.cos(i * 2.1) * 11, 100, s * 86 + Math.sin(i * 2.1) * 11]);
    for (const a of [-1, 1])
      put(
        tube(
          [[530 + a * 14, 94, s * 80], [530 + a * 24, 56, s * 60]],
          3.4,
          10,
        ),
        "iron",
        { id: 77 },
      );
    put(
      tube(
        Array.from({ length: 90 }, (_, i) => {
          const a = (i / 89) * TAU * 5.5;
          return [530 + Math.cos(a) * 9.5, 52 + (i / 89) * 41, s * mix(94, 86, i / 89) + Math.sin(a) * 9.5];
        }),
        1.7,
        7,
      ),
      "copper",
      { id: 79 },
    );
    put(cyl([530, 38, s * 97], [530, 94, s * 86], 4), "metal", { id: 81 });
    if (s > 0) {
      put(
        tube(
          [[530, 104, -80], [530, 104, 80]],
          2.6,
          12,
        ),
        "red",
        { id: 83 },
      );
      for (const z of [-82, 82]) put(block(520, 101, z - 7, 540, 104, z + 7, 1), "metal", { id: 82 });
    }
    for (const x of [502, 556]) {
      put(
        tube(
          [[x, 46, s * 62], [530, 36, s * 104]],
          3.2,
          10,
        ),
        "iron",
        { id: 84 },
      );
      put(
        tube(
          [[x, 72, s * 70], [530, 70, s * 103]],
          2.6,
          10,
        ),
        "iron",
        { id: 85 },
      );
    }
    put(
      tube(
        [[574, 52, s * 60], [556, 52, s * 104]],
        1.8,
        8,
      ),
      "metal",
      { id: 86 },
    );
    put(block(522, 34, s > 0 ? 98 : -106, 538, 74, s > 0 ? 106 : -98, 3), "metal", { id: 87 });
    hub(530, s);
    // the stands under it, front and rear
    for (const X of [484, 244])
      as("stands", "stands", () => {
        const T = M4.move(X, 0, s * 57),
          G = X > 300 ? 36 : 26;
        if (G < 30) put(block(-9, G - 6, -7, 9, G - 2, 7, 1), "iron", { xf: T, id: 88 });
        if (G > 30) put(block(-9, 36, -7, 9, 40, 7, 1), "iron", { xf: T, id: 88 });
        put(cyl([0, 14, 0], [0, G - 4, 0], 3.4, 12), "metal", { xf: T, id: 89 });
        put(block(-6, 18, -6, 6, 24, 6, 1.5), "red", { xf: T, id: 90 });
        for (const a of [-1, 1])
          for (const b of [-1, 1])
            put(
              tube(
                [[a * 4, 21, b * 4], [a * 15, 1.5, b * 14]],
                2.2,
                6,
              ),
              "red",
              { xf: T, id: 90 },
            );
        for (const a of [-1, 1]) {
          put(
            tube(
              [[a * 15, 1.6, -15], [a * 15, 1.6, 15]],
              1.6,
              6,
            ),
            "red",
            { xf: T, id: 90 },
          );
          put(
            tube(
              [[-15, 1.6, a * 14], [15, 1.6, a * 14]],
              1.4,
              6,
            ),
            "red",
            { xf: T, id: 90 },
          );
        }
      });
  }
  // radiator, its fans and the bar he leans on
  put(block(602, 44, -58, 611, 82, 58, 1.5), "inner", { id: 92 });
  for (let i = 0; i < 12; i++) put(block(611, 47 + i * 3, -55, 612, 48.2 + i * 3, 55, 0.2), "metal", { id: 92 });
  put(block(599, 44, -66, 613, 82, -57, 2), "iron", { id: 93 });
  put(block(599, 44, 57, 613, 82, 66, 2), "iron", { id: 93 });
  put(block(598, 80, -68, 614, 86.5, 68, 2.4), "iron", { id: 94 });
  edges(598, 80, -68, 614, 86.5, 68, { w: 0.75 });
  put(block(599, 38, -72, 618, 45, 72, 2), "iron", { id: 96 });
  for (const z of [-29, 29]) {
    put(
      turned(
        lathe(
          [[19, 0], [19, 6], [17, 6], [17, 0]],
          40,
          0.3,
        ),
        M4.basis([0, 0, 1], [0, 1, 0], [-1, 0, 0], [602, 63, z]),
      ),
      "dark",
      { id: 97 },
    );
    for (let i = 0; i < 7; i++)
      put(
        turned(
          plate(
            [[-1.5, 3], [-3, 16], [3.4, 16], [1.5, 3]],
            2,
            3,
          ),
          M4.mul(M4.basis([0, 0, 1], [0, 1, 0], [-1, 0, 0], [602, 63, z]), M4.turn([0, 0, 1], i * 51.4)),
        ),
        "iron",
        { id: 98 },
      );
  }
  as("hoses", "car", () => {
    put(
      tube(
        curve(
          [[562, 96, 6], [574, 98, 14], [588, 92, 34], [600, 78, 44]],
          8,
        ),
        4.4,
        12,
      ),
      "dark",
      { id: 99 },
    );
    put(
      tube(
        curve(
          [[562, 48, -10], [580, 42, -20], [600, 50, -40]],
          8,
        ),
        4.4,
        12,
      ),
      "dark",
      { id: 99 },
    );
  });
  put(block(566, 58, 72, 594, 80, 92, 2), "inner", { id: 102 });
  put(block(568, 80, 74, 592, 83, 90, 1), "red", { id: 103 });
  put(block(572, 56, -94, 596, 88, -72, 5), "sheet", { id: 104 });
  put(cyl([584, 88, -83], [584, 93, -83], 4.6, 16), "tail", { id: 105 });
}

// ---- the garage
