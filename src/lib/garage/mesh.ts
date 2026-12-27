import { M4, RAD, TAU, add, clamp, cross, dot, len, lerp, mix, mul, rnd, sub, unit } from "./maths";
import type { Matrix, P } from "./maths";

// ---- what the scene is made of: every surface goes into one buffer, every pen line into another
/** p points, n directions, i triangles; uv: where a point is on the surface it was cut from */
export type Mesh = { p: P[]; n: P[]; i: number[]; uv?: P[] };
export type Cut = Mesh & { uv: P[] };
/** numbers for the graphics card, and which of them are whose */
export type Bag = { v: number[]; parts: Record<string, number[]> };
export type Put = { id?: number; bone?: number | ((p: P) => number[]); xf?: Matrix | null; to?: Bag; part?: string };
/** w: how thick; c: which ink; over: how far it shoots past its ends; a: how strong; cut: how sharp a corner ends a pull; wob: how unsteady; gap: how far apart its points are */
export type Pen = { w?: number; c?: Ink; bone?: number; over?: number; twice?: boolean; a?: number; xf?: Matrix | null; cut?: number; wob?: number; gap?: number; to?: Bag; part?: string };

/** a material's number, by its name */
export const MAT: Record<string, number> = {};
/** each one's [r, g, b, kind] */
export const PAINT: number[][] = [];
const colour = (name: string, hex: string, kind = 0) => {
  MAT[name] = PAINT.length;
  PAINT.push([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).concat(kind));
};
// kinds: 0 matt, 1 car paint, 2 metal, 3 dark, 4 light, 5 floor, 6 wall, 7 cloth, 8 ground, 9 lens, 10 sky
colour("body", "#66747f", 1);
colour("under", "#48535c", 0);
colour("inner", "#1a2026", 3);
colour("dark", "#10151a", 3);
colour("metal", "#8d99a2", 2);
colour("iron", "#4b565f", 0);
colour("red", "#cf5a2e", 0);
colour("leather", "#94643f", 0);
colour("tyre", "#1a2026", 3);
colour("skin", "#b98a6a", 7);
colour("shirt", "#a9adab", 7);
colour("jeans", "#3f5064", 7);
colour("boot", "#46382f", 7);
colour("hair", "#2a2220", 7);
colour("stubble", "#8f6b55", 7);
colour("wood", "#4e4640", 0);
colour("light", "#ffe6ae", 4);
colour("sheet", "#39444d", 0);
colour("chest", "#8a3c24", 0);
colour("floor", "#20272e", 5);
colour("wall", "#29333b", 6);
colour("copper", "#a86f48", 2);
colour("lens", "#8fa0aa", 9);
colour("glass", "#1b2730", 2);
colour("tail", "#b8431f", 9);
colour("chrome", "#b9c3c9", 2);
colour("ground", "#3a4038", 8);
colour("sky", "#20272e", 10);
colour("stone", "#5a5752", 0);
colour("tree", "#2c3a37", 0);
colour("hill", "#3b3a48", 0);
colour("beam", "#ffe6ae", 0);
colour("cup", "#c9c4b4", 0);
colour("dusk", "#a4684a", 4);
// these two, the body and what a garage is painted in change with whose car it is (looks.ts)
colour("rim", "#b9c3c9", 2);
colour("swatch", "#66747f", 0);
export const bag = (): Bag => ({ v: [], parts: {} });
export const SOLID = bag();
export const GHOST = bag();
export const PEN = bag();
// everything that moves hangs from one of these
export const N: Record<string, number> = Object.fromEntries(
  "world car hood clip screen rear panes engine exhaust w0 w1 w2 w3 lamp door piston crane boom ram hook chest bridge trolley arm1 arm2 claw stands steer slate pelvis trunk head mask uA fA hA uB fB hB tA sA ftA tB sB ftB"
    .split(" ")
    .map((n, i) => [n, i]),
);
export const BONES = Object.keys(N).length;
let ids = 1;
/** which thing a surface is of, so that the pen can go round it; 200 and up is the mechanic, whose lines are drawn again and again */
const newId = () => (ids = (ids + 1) % 195) + 1;
// everything that comes and goes is a part: a name, with its own share of each buffer
let PART = "room";
let BN = 0;
let HOLO = false;
/** what `fn` makes belongs to this part and hangs from this bone; holo: only its lines, in light, for something that isn't there yet */
export const as = (part: string, bone: string, fn: () => void, holo = false) => {
  const was = [PART, BN, HOLO] as const;
  PART = part;
  BN = N[bone];
  HOLO = holo;
  fn();
  [PART, BN, HOLO] = was;
};
/** a surface: p points, n directions, i triangles. bone: a number, or a function of the point giving [bone, bone, how much of the second] */
export function put<M extends Mesh>(
  mesh: M,
  mat: string | number | ((p: P) => string),
  { id = newId(), bone = BN, xf = null, to = HOLO ? GHOST : SOLID, part = PART }: Put = {},
): M {
  if (HOLO) {
    const a = [1e9, 1e9, 1e9],
      b = [-1e9, -1e9, -1e9];
    for (const p of mesh.p)
      for (let k = 0; k < 3; k++) {
        a[k] = Math.min(a[k], p[k]);
        b[k] = Math.max(b[k], p[k]);
      }
    if (len(sub(b, a)) < 26) return mesh;
    mat = 0;
  }
  const I = to.parts[part] || (to.parts[part] = []),
    at = to.v.length / 11,
    m = typeof mat === "string" ? MAT[mat] : 0;
  mesh.p.forEach((p0, k) => {
    let p = p0,
      n = mesh.n[k];
    if (xf) {
      p = M4.at(xf, p);
      n = unit(M4.dir(xf, n));
    }
    const b = typeof bone === "function" ? bone(p) : [bone, bone, 0];
    to.v.push(p[0], p[1], p[2], n[0], n[1], n[2], typeof mat === "function" ? MAT[mat(p0)] : m, id, b[0], b[1], b[2]);
  });
  const flip =
    !!xf && xf[0] * (xf[5] * xf[10] - xf[6] * xf[9]) - xf[4] * (xf[1] * xf[10] - xf[2] * xf[9]) + xf[8] * (xf[1] * xf[6] - xf[2] * xf[5]) < 0;
  for (let k = 0; k < mesh.i.length; k += 3) {
    const [a, b, c] = [mesh.i[k], mesh.i[k + 1], mesh.i[k + 2]],
      out = dot(cross(sub(mesh.p[b], mesh.p[a]), sub(mesh.p[c], mesh.p[a])), add(add(mesh.n[a], mesh.n[b]), mesh.n[c])) < 0;
    if (out !== flip) I.push(at + a, at + c, at + b);
    else I.push(at + a, at + b, at + c);
  }
  return mesh;
}
const INKS = { cream: 0, cyan: 1, faint: 2, ink: 3, white: 4, warm: 5, blue: 6, red: 7 };
type Ink = keyof typeof INKS;
/** a pen line through points: cut at its corners, each pull shooting a little past its ends, drawn twice by a hand that never quite repeats itself */
export function pen(
  pts: P[],
  { w = 1, c = "cream", bone = BN, over = 9, twice = true, a = 1, xf = null, cut = 0.6, wob = 1, gap = 5, to = PEN, part = PART }: Pen = {},
) {
  if (HOLO) {
    c = "cyan";
    w *= 0.6;
    twice = false;
  }
  const I = to.parts[part] || (to.parts[part] = []);
  if (xf) pts = pts.map((p) => M4.at(xf, p));
  const pulls: P[][] = [];
  let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (len(sub(pts[i], cur[cur.length - 1])) < 0.02) continue;
    cur.push(pts[i]);
    if (i < pts.length - 1) {
      const u = unit(sub(pts[i], cur[cur.length - 2])),
        v = unit(sub(pts[i + 1], pts[i]));
      if (len(sub(pts[i + 1], pts[i])) > 0.02 && Math.acos(clamp(dot(u, v), -1, 1)) > cut) {
        pulls.push(cur);
        cur = [pts[i]];
      }
    }
  }
  if (cur.length > 1) pulls.push(cur);
  for (const q of pulls)
    for (let k = 0; k < (twice ? 2 : 1); k++) {
      let l = 0;
      for (let i = 1; i < q.length; i++) l += len(sub(q[i], q[i - 1]));
      if (l < 0.5) continue;
      const o = Math.min(over, l * 0.18),
        A = add(q[0], unit(sub(q[0], q[1])), o * (0.35 + rnd() * 0.9)),
        n = q.length,
        B = add(q[n - 1], unit(sub(q[n - 1], q[n - 2])), o * (0.35 + rnd() * 0.9)),
        line = o > 0.3 ? [A, ...q, B] : q;
      // even steps, so that the wobble has points to bend
      const out = [line[0]];
      let need = gap;
      for (let i = 1; i < line.length; i++) {
        let a0 = line[i - 1],
          d = len(sub(line[i], a0));
        while (d > need) {
          a0 = lerp(a0, line[i], need / d);
          d -= need;
          need = gap;
          out.push(a0);
        }
        need -= d;
      }
      const last = line[line.length - 1];
      if (len(sub(last, out[out.length - 1])) < gap * 0.4 && out.length > 1) out.pop();
      out.push(last);
      const at = to.v.length / 15,
        sd = rnd() * 100,
        N = out.length;
      let s = 0,
        L = 0;
      for (let i = 1; i < N; i++) L += len(sub(out[i], out[i - 1]));
      out.forEach((p, i) => {
        if (i) s += len(sub(p, out[i - 1]));
        const t = unit(sub(out[Math.min(N - 1, i + 1)], out[Math.max(0, i - 1)]));
        for (const side of [-1, 1]) to.v.push(...p, ...t, side, s, L, sd, w * (k ? 0.62 : 1), a * (k ? 0.5 : 1), INKS[c], bone, wob * (k ? 1.9 : 1));
        if (i) {
          const j = at + i * 2;
          I.push(j - 2, j - 1, j, j, j - 1, j + 1);
        }
      });
    }
}

// ---- simple solids
export const join = (...ms: Mesh[]): Mesh => {
  const o: Mesh = { p: [], n: [], i: [] };
  for (const m of ms) {
    const a = o.p.length;
    for (const v of m.p) o.p.push(v);
    for (const v of m.n) o.n.push(v);
    for (const v of m.i) o.i.push(a + v);
  }
  return o;
};
export const turned = (m: Mesh, xf: Matrix): Mesh => ({ p: m.p.map((p) => M4.at(xf, p)), n: m.n.map((n) => unit(M4.dir(xf, n))), i: m.i });
/** a block with its edges taken off */
export function block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b = 1): Mesh {
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    h = [Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, Math.abs(z1 - z0) / 2],
    o: Mesh = { p: [], n: [], i: [] };
  b = Math.min(b, ...h.map((v) => v * 0.9));
  const face = (pts: P[]) => {
    const n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))),
      out = dot(n, pts[0]) + dot(n, pts[2]) < 0;
    if (out) pts.reverse();
    const a = o.p.length,
      m = out ? mul(n, -1) : n;
    for (const p of pts) {
      o.p.push(add(c, p));
      o.n.push(m);
    }
    for (let i = 2; i < pts.length; i++) o.i.push(a, a + i - 1, a + i);
  };
  for (let k = 0; k < 3; k++) {
    const u = (k + 1) % 3,
      v = (k + 2) % 3;
    for (const s of [-1, 1]) {
      face(
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
          const p: P = [];
          p[k] = s * h[k];
          p[u] = i * (h[u] - b);
          p[v] = j * (h[v] - b);
          return p;
        }),
      );
      if (b > 0)
        for (const t of [-1, 1])
          face(
            [[0, -1], [1, -1], [1, 1], [0, 1]].map(([i, j]) => {
              const p: P = [];
              p[k] = s * (i ? h[k] - b : h[k]);
              p[u] = t * (i ? h[u] : h[u] - b);
              p[v] = j * (h[v] - b);
              return p;
            }),
          );
    }
  }
  if (b > 0)
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1])
          face([
            [x * h[0], y * (h[1] - b), z * (h[2] - b)], [x * (h[0] - b), y * h[1], z * (h[2] - b)],
            [x * (h[0] - b), y * (h[1] - b), z * h[2]],
          ]);
  return o;
}
/** its twelve edges, as pen lines */
export function edges(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o?: Pen) {
  for (const [a, b] of [
    [[x0, y0, z1], [x1, y0, z1]], [[x0, y1, z1], [x1, y1, z1]], [[x0, y0, z1], [x0, y1, z1]], [[x1, y0, z1], [x1, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0]], [[x0, y1, z0], [x1, y1, z0]], [[x0, y0, z0], [x0, y1, z0]], [[x1, y0, z0], [x1, y1, z0]],
    [[x0, y0, z0], [x0, y0, z1]], [[x1, y0, z0], [x1, y0, z1]], [[x0, y1, z0], [x0, y1, z1]], [[x1, y1, z0], [x1, y1, z1]],
  ])
    pen([a, b], o);
}
/** through points, smoothly */
export function curve(pts: P[], per = 6, closed = false): P[] {
  const n = pts.length,
    out: P[] = [],
    g = (i: number) => (closed ? pts[(i + n) % n] : i < 0 ? sub(mul(pts[0], 2), pts[1]) : i >= n ? sub(mul(pts[n - 1], 2), pts[n - 2]) : pts[i]);
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let j = 0; j < per; j++) {
      const t = j / per,
        a = g(i - 1),
        b = g(i),
        c = g(i + 1),
        d = g(i + 2);
      out.push(
        [0, 1, 2].map(
          (k) =>
            0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t),
        ),
      );
    }
  out.push(closed ? out[0] : pts[n - 1]);
  return out;
}
/** a round bar along points; r can change along it */
export function tube(pts: P[], r: number | ((k: number) => number), sides = 10, caps = true): Mesh {
  const o: Mesh = { p: [], n: [], i: [] },
    n = pts.length,
    R = typeof r === "function" ? r : () => r;
  const t = unit(sub(pts[1], pts[0]));
  let u = unit(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t));
  for (let i = 0; i < n; i++) {
    const t2 = unit(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    u = unit(sub(u, mul(t2, dot(u, t2))));
    const v = cross(t2, u),
      q = R(i / (n - 1));
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU,
        d = add(mul(u, Math.cos(a)), v, Math.sin(a));
      o.p.push(add(pts[i], d, q));
      o.n.push(d);
    }
  }
  const w = sides + 1;
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * w + j;
      o.i.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  if (caps)
    for (const e of [0, n - 1]) {
      const d = mul(unit(sub(pts[e], pts[e ? e - 1 : 1])), 1),
        c = o.p.length;
      o.p.push(pts[e]);
      o.n.push(d);
      for (let j = 0; j <= sides; j++) {
        o.p.push(o.p[e * w + j]);
        o.n.push(d);
      }
      for (let j = 0; j < sides; j++) o.i.push(...(e ? [c, c + 1 + j, c + 2 + j] : [c, c + 2 + j, c + 1 + j]));
    }
  return o;
}
/** turned on a lathe about z: [radius, z] pairs; sharp where the profile bends hard */
export function lathe(prof: P[], sides = 40, soft = 0.55): Mesh {
  const o: Mesh = { p: [], n: [], i: [] },
    segs = prof.length - 1,
    dir: P[] = [];
  for (let i = 0; i < segs; i++) {
    const dr = prof[i + 1][0] - prof[i][0],
      dz = prof[i + 1][1] - prof[i][1],
      l = Math.hypot(dr, dz) || 1;
    dir.push([-dz / l, dr / l]);
  }
  const blend = (i: number, k: number) => {
    const a = dir[i],
      b = dir[k];
    if (!b || a[0] * b[0] + a[1] * b[1] < Math.cos(soft)) return a;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  for (let i = 0; i < segs; i++) {
    const n0 = blend(i, i - 1),
      n1 = blend(i, i + 1),
      at = o.p.length;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU,
        c = Math.cos(a),
        s = Math.sin(a);
      o.p.push([c * prof[i][0], s * prof[i][0], prof[i][1]], [c * prof[i + 1][0], s * prof[i + 1][0], prof[i + 1][1]]);
      o.n.push([-c * n0[0], -s * n0[0], -n0[1]], [-c * n1[0], -s * n1[0], -n1[1]]);
    }
    for (let j = 0; j < sides; j++) {
      const a = at + j * 2;
      o.i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  return o;
}
export const ring = (x: number, y: number, z: number, r: number, n = 48, from = 0, to = 360): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = mix(from, to, i / n) * RAD;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
  });
/** a flat outline given thickness along z */
export function plate(poly: P[], z0: number, z1: number, bevel = 0): Mesh {
  const P = poly.slice();
  const area = P.reduce((s, p, i) => {
    const q = P[(i + 1) % P.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);
  if (area < 0) P.reverse();
  const n = P.length,
    o: Mesh = { p: [], n: [], i: [] },
    idx = P.map((_, i) => i),
    tris: number[] = [],
    cr = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 2 && guard++ < 4000) {
    let done = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length],
        b = idx[k],
        c = idx[(k + 1) % idx.length];
      if (cr(P[a], P[b], P[c]) <= 1e-9) continue;
      if (idx.some((q) => q !== a && q !== b && q !== c && cr(P[a], P[b], P[q]) >= 0 && cr(P[b], P[c], P[q]) >= 0 && cr(P[c], P[a], P[q]) >= 0))
        continue;
      tris.push(a, b, c);
      idx.splice(k, 1);
      done = true;
      break;
    }
    if (!done) break;
  }
  const inset = (i: number) => {
      if (!bevel) return P[i];
      const a = P[(i + n - 1) % n],
        b = P[i],
        c = P[(i + 1) % n],
        u = unit([b[0] - a[0], b[1] - a[1], 0]),
        v = unit([c[0] - b[0], c[1] - b[1], 0]),
        m = unit([-u[1] - v[1], u[0] + v[0], 0]);
      return [b[0] + m[0] * bevel, b[1] + m[1] * bevel];
    },
    Q = P.map((_, i) => inset(i));
  for (const [z, d] of [[z1, 1], [z0, -1]]) {
    const at = o.p.length;
    for (const q of Q) {
      o.p.push([q[0], q[1], z]);
      o.n.push([0, 0, d]);
    }
    for (let k = 0; k < tris.length; k += 3)
      o.i.push(at + tris[k], at + tris[d > 0 ? k + 1 : k + 2], at + tris[d > 0 ? k + 2 : k + 1]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      m = unit([P[j][1] - P[i][1], P[i][0] - P[j][0], 0]),
      quad = (a: P, b: P, c: P, d: P, nn: P) => {
        const at = o.p.length;
        o.p.push(a, b, c, d);
        o.n.push(nn, nn, nn, nn);
        o.i.push(at, at + 1, at + 2, at, at + 2, at + 3);
      };
    const zb = bevel;
    quad([...P[i], z0 + zb], [...P[j], z0 + zb], [...P[j], z1 - zb], [...P[i], z1 - zb], m);
    if (bevel) {
      quad([...P[i], z1 - zb], [...P[j], z1 - zb], [...Q[j], z1], [...Q[i], z1], unit([m[0], m[1], 1]));
      quad([...Q[i], z0], [...Q[j], z0], [...P[j], z0 + zb], [...P[i], z0 + zb], unit([m[0], m[1], -1]));
    }
  }
  return o;
}
type Side = Cut & { map: Map<number, number> };
/** where a cut crosses an edge: the point, and its number on either side */
type Edge = { p: P; k: number[]; id: number };
/** cut a surface where f crosses zero: [where f > 0, the rest, the lines of the cut] */
export function split(m: Cut, f: (p: P, uv: P) => number): [Cut, Cut, P[][]] {
  const val = m.p.map((p, k) => f(p, m.uv[k])),
    side = [0, 1].map((): Side => ({ p: [], n: [], uv: [], i: [], map: new Map() })),
    cuts = new Map<number, Edge>(),
    segs: Edge[][] = [];
  const take = (s: Side, k: number) => {
    let j = s.map.get(k);
    if (j === undefined) {
      j = s.p.length;
      s.p.push(m.p[k]);
      s.n.push(m.n[k]);
      s.uv.push(m.uv[k]);
      s.map.set(k, j);
    }
    return j;
  };
  const mid = (a: number, b: number) => {
    if (a > b) [a, b] = [b, a];
    const id = a * 1e6 + b;
    let c = cuts.get(id);
    if (!c) {
      const t = clamp(val[a] / (val[a] - val[b]), 0.001, 0.999),
        p = lerp(m.p[a], m.p[b], t);
      c = {
        p,
        k: side.map((s) => {
          s.p.push(p);
          s.n.push(unit(lerp(m.n[a], m.n[b], t)));
          s.uv.push([mix(m.uv[a][0], m.uv[b][0], t), mix(m.uv[a][1], m.uv[b][1], t)]);
          return s.p.length - 1;
        }),
        id,
      };
      cuts.set(id, c);
    }
    return c;
  };
  for (let q = 0; q < m.i.length; q += 3) {
    const t = [m.i[q], m.i[q + 1], m.i[q + 2]],
      pos = t.map((k) => val[k] > 0),
      c = pos.filter(Boolean).length;
    if (c === 0 || c === 3) {
      const s = side[c ? 0 : 1];
      s.i.push(take(s, t[0]), take(s, t[1]), take(s, t[2]));
      continue;
    }
    const lone = c === 1 ? pos.indexOf(true) : pos.indexOf(false),
      a = t[lone],
      b = t[(lone + 1) % 3],
      d = t[(lone + 2) % 3],
      ab = mid(a, b),
      ad = mid(a, d),
      S = c === 1 ? 0 : 1,
      one = side[S],
      two = side[1 - S];
    one.i.push(take(one, a), ab.k[S], ad.k[S]);
    two.i.push(ab.k[1 - S], take(two, b), take(two, d), ab.k[1 - S], take(two, d), ad.k[1 - S]);
    segs.push([ab, ad]);
  }
  const near = new Map<number, Edge[][]>();
  for (const s of segs)
    for (const e of s) {
      const l = near.get(e.id);
      if (l) l.push(s);
      else near.set(e.id, [s]);
    }
  const used = new Set<Edge[]>(),
    lines: P[][] = [];
  const walk = (s0: Edge[], from: Edge) => {
    const out: P[] = [];
    let s: Edge[] | undefined = s0,
      e = from;
    while (s && !used.has(s)) {
      used.add(s);
      out.push(e.p);
      e = s[0] === e ? s[1] : s[0];
      s = near.get(e.id)?.find((q) => !used.has(q));
    }
    out.push(e.p);
    return out;
  };
  for (const s of segs) for (const e of s) if (!used.has(s) && near.get(e.id)?.length === 1) lines.push(walk(s, e));
  for (const s of segs) if (!used.has(s)) lines.push(walk(s, s[0]));
  return [side[0], side[1], lines.filter((l) => l.length > 3)];
}
export const mirror = (m: Mesh): Mesh => {
  const i: number[] = [];
  for (let k = 0; k < m.i.length; k += 3) i.push(m.i[k], m.i[k + 2], m.i[k + 1]);
  return { p: m.p.map((p) => [p[0], p[1], -p[2]]), n: m.n.map((n) => [n[0], n[1], -n[2]]), i, uv: m.uv };
};
export const other = (l: P[]): P[] => l.map((p) => [p[0], p[1], -p[2]]);

/** a round bar from a to b */
export const cyl = (a: P, b: P, r: number, sides = 24, bevel = 0.8) => {
  const d = unit(sub(b, a)),
    l = len(sub(b, a)),
    u = unit(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)),
    w = cross(d, u);
  return turned(
    lathe(
      [[0, 0], [r - bevel, 0], [r, bevel], [r, l - bevel], [r - bevel, l], [0, l]],
      sides,
      0.3,
    ),
    M4.basis(u, w, d, a),
  );
};
export const bolt = (p: P, d: P = [0, 1, 0], r = 1.5) => put(cyl(p, add(p, d, 1.5), r, 6, 0.3), "chrome", { id: 7 });
/** a block, with its edges drawn when asked */
export const box8 = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  mat: string,
  o: Put & { b?: number } = {},
  l: Pen | null = null,
) => {
  put(block(x0, y0, z0, x1, y1, z1, o.b ?? 1), mat, o);
  if (l) edges(x0, y0, z0, x1, y1, z1, { w: 0.7, over: 12, ...l, xf: o.xf });
};
