// ---- small maths. x runs from the rear bumper to the nose, y is up from the floor, z comes towards the first view. 138 units are a metre.
/** a point or a direction: x, y, z (or x, y on something flat) */
export type P = number[];
/** 4x4, column by column as WebGL reads it */
export type Matrix = number[];

export const TAU = Math.PI * 2;
export const RAD = Math.PI / 180;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const ease = (k: number) => k * k * (3 - 2 * k);
export const step = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a)));
export const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: P) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: P): P => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a: P, b: P, k: number): P => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
// chance that comes out the same every time, from a seed
let dice = 1;
export const seed = (n: number) => {
  dice = (n * 2654435761) >>> 0 || 1;
};
export const rnd = () => {
  dice = (dice + 0x6d2b79f5) >>> 0;
  let x = Math.imul(dice ^ (dice >>> 15), 1 | dice);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
export const M4 = {
  id: (): Matrix => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a: Matrix, b: Matrix): Matrix {
    const o: Matrix = new Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  /** from its three axes and where it stands */
  basis: (x: P, y: P, z: P, o: P): Matrix => [...x, 0, ...y, 0, ...z, 0, ...o, 1],
  move: (...to: P): Matrix => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, to[0], to[1], to[2], 1],
  turn(axis: P, deg: number): Matrix {
    const [x, y, z] = unit(axis),
      a = deg * RAD,
      c = Math.cos(a),
      s = Math.sin(a),
      t = 1 - c;
    return [
      t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y,
      t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1,
    ];
  },
  /** a turn about a point */
  about: (p: P, axis: P, deg: number): Matrix => M4.mul(M4.move(...p), M4.mul(M4.turn(axis, deg), M4.move(-p[0], -p[1], -p[2]))),
  /** the inverse, when nothing is scaled */
  rigid(m: Matrix): Matrix {
    const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1],
      t = [m[12], m[13], m[14]];
    for (let i = 0; i < 3; i++) r[12 + i] = -(r[i] * t[0] + r[4 + i] * t[1] + r[8 + i] * t[2]);
    return r;
  },
  at: (m: Matrix, p: P): P => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ],
  dir: (m: Matrix, p: P): P => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]],
  lens(fov: number, aspect: number, near: number, far: number): Matrix {
    const f = 1 / Math.tan((fov * RAD) / 2);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  },
  look(eye: P, to: P, up: P = [0, 1, 0]): Matrix {
    const z = unit(sub(eye, to)),
      x = unit(cross(up, z)),
      y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  },
};
/** a smooth curve through [x, value] pairs that never overshoots them */
export function tab(k: P[]) {
  const n = k.length,
    d: number[] = [],
    m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((k[i + 1][1] - k[i][1]) / (k[i + 1][0] - k[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  return (x: number) => {
    if (x <= k[0][0]) return k[0][1];
    if (x >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (x > k[i + 1][0]) i++;
    const h = k[i + 1][0] - k[i][0],
      t = (x - k[i][0]) / h,
      t2 = t * t,
      t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * k[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
/** the flat drawing's own paths, as points with y up */
export function flat(d: string) {
  const tok: string[] = d.match(/[MLCRZ]|-?[\d.]+/g) ?? [],
    out: P[] = [];
  let i = 0,
    x = 0,
    y = 0,
    op = "";
  const n = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/[MLCRZ]/.test(tok[i])) op = tok[i++];
    if (op === "Z") continue;
    if (op === "M") {
      x = n();
      y = n();
      out.push([x, -y]);
    } else if (op === "L") {
      const a = n(),
        b = n(),
        c = Math.max(1, Math.ceil(Math.hypot(a - x, b - y) / 8));
      for (let j = 1; j <= c; j++) out.push([mix(x, a, j / c), -mix(y, b, j / c)]);
      x = a;
      y = b;
    } else if (op === "C") {
      const v = [n(), n(), n(), n(), n(), n()],
        c = Math.max(4, Math.ceil(Math.hypot(v[4] - x, v[5] - y) / 6));
      for (let j = 1; j <= c; j++) {
        const u = j / c,
          w = 1 - u;
        out.push([
          w * w * w * x + 3 * w * w * u * v[0] + 3 * w * u * u * v[2] + u * u * u * v[4],
          -(w * w * w * y + 3 * w * w * u * v[1] + 3 * w * u * u * v[3] + u * u * u * v[5]),
        ]);
      }
      x = v[4];
      y = v[5];
    } else {
      const a = n(),
        b = n(),
        r = n(),
        f = n() * RAD,
        e = n() * RAD,
        c = Math.max(8, Math.ceil((Math.abs(e - f) * r) / 5));
      for (let j = 0; j <= c; j++) {
        const q = mix(f, e, j / c);
        out.push([a + Math.cos(q) * r, -(b + Math.sin(q) * r)]);
      }
      x = a + Math.cos(e) * r;
      y = b + Math.sin(e) * r;
    }
  }
  return out;
}
/** how far a point is inside a closed outline; outside is negative */
export function inside(poly: P[]) {
  let a = 1e9,
    b = 1e9,
    c = -1e9,
    d = -1e9;
  for (const [x, y] of poly) {
    a = Math.min(a, x);
    b = Math.min(b, y);
    c = Math.max(c, x);
    d = Math.max(d, y);
  }
  return (x: number, y: number) => {
    const far = Math.max(a - x, x - c, b - y, y - d);
    if (far > 12) return -far;
    let best = 1e9,
      hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[i],
        [x2, y2] = poly[j],
        dx = x2 - x1,
        dy = y2 - y1,
        t = clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)),
        q = (x1 + dx * t - x) ** 2 + (y1 + dy * t - y) ** 2;
      if (q < best) best = q;
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit;
    }
    return Math.sqrt(best) * (hit ? 1 : -1);
  };
}

// ---- soft volumes: how far a point is from them, negative inside
/** two of them, melted together where they meet */
export const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** one with the other taken out of it */
export const carve = (a: number, b: number, k: number) => -melt(-a, b, k);
/** a bar from a to b, thicker at one end */
export const bone = (p: P, a: P, b: P, r1: number, r2: number) => {
  const d = sub(b, a),
    t = clamp(dot(sub(p, a), d) / dot(d, d));
  return len(sub(p, add(a, d, t))) - mix(r1, r2, t);
};
export const egg = (p: P, c: P, r: P) => {
  const q = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]],
    k = len(q);
  return k < 1e-4 ? -Math.min(...r) : (k * (k - 1)) / len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]);
};

/** the middle joint of a limb from a to b, bending towards a side; b comes closer when it is out of reach */
export function bend(a: P, b: P, pole: P, [l0, l1]: number[]) {
  const d = sub(b, a),
    l = Math.min(len(d), l0 + l1 - 0.3),
    u = unit(d),
    q = (l0 * l0 - l1 * l1 + l * l) / (2 * l),
    h = Math.sqrt(Math.max(0, l0 * l0 - q * q)),
    v = unit(sub(pole, mul(u, dot(pole, u))));
  return { mid: add(add(a, u, q), v, h), end: add(a, u, l), n: cross(v, u) };
}
/** the axes of a limb that goes from a to b */
export const frame = (a: P, b: P, n: P) => {
  const x = unit(sub(b, a)),
    z = unit(sub(n, mul(x, dot(n, x))));
  return M4.basis(x, cross(z, x), z, a);
};
