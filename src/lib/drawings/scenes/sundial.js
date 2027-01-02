/**
 * The sundial on its rock, by a broken coast. The shadow goes round and the light with it; the hours gone are gilt. Drawn in code: no picture, no library.
 * The layers, from the back: sky and land (`plate`, with the strokes of `carve` and `edges`), the water that moves (`COAST.live`), the gulls, the meadow with its
 * grass, the rock (`front`), the dial on a sheet of its own (`dialStone`: its rim, its face as `carve_` and `cut` made it), the same face in gold where the hours are gone
 * (`gilt`), the shadow, the blade, and the grass in front.
 */

/** The dial's own colours, which a style may change; the coast's are with the coast (`COAST`) and stay as they are. */
const C = {
  pencil: "#e9e4d6",
  dial: {
    // the stone and its rings from the middle outwards, the two strokes of the chisel, where an edge broke off
    stone: "#716b5e", middle: "#5e574a", field: "#665f52", band: "#787264", chisel: "#d9d0ba", chiselled: "#1a1712", chipped: [150, 142, 124], edge: [226, 214, 186],
    // what is cut in it: letters and numbers, and what is laid in with metal (`carve_` knows metal by its red being 90 above its blue)
    ink: "#fbeecb", bronze: "#dfa244",
    // the gold over the hours gone
    leaf: [206, 154, 72],
    lichen: [[166, 144, 84], [142, 146, 122], [188, 184, 166]], rim: [124, 116, 101], rimLichen: [172, 156, 92], lead: [92, 92, 92],
  },
  blade: { dark: [88, 72, 50], brown: [138, 108, 62], green: [104, 152, 130], rubbed: [232, 184, 100], edge: [142, 112, 64], shine: [255, 226, 158] },
};

const sheetOf = (w, h = w) => new OffscreenCanvas(w, h);
const TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
// a dice that falls the same way for the same seed: a line stays where it was drawn while the slider moves
let dice = 1; const seed = (n) => { dice = (n * 2654435761) >>> 0 || 1; };
const rnd = () => { dice = (dice + 0x6d2b79f5) >>> 0; let x = Math.imul(dice ^ (dice >>> 15), 1 | dice); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const off = (n) => (rnd() - 0.5) * 2 * n;
let g;

// ---- a curve through points, and the strokes a hand makes of it
function thru(p, closed = false) {
  const n = p.length, out = [], m = closed ? n : n - 1, at = (i) => closed ? p[(i + n) % n] : p[clamp(i, 0, n - 1)];
  for (let i = 0; i < m; i++) { const [z, a, b, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)], c = Math.max(4, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let j = 0; j < c; j++) { const u = j / c, u2 = u * u, u3 = u2 * u, h = (k) => 0.5 * (2 * a[k] + (b[k] - z[k]) * u + (2 * z[k] - 5 * a[k] + 4 * b[k] - e[k]) * u2 + (3 * a[k] - z[k] - 3 * b[k] + e[k]) * u3); out.push([h(0), h(1)]); } }
  out.push(closed ? out[0] : p[n - 1]); return out;
}
const ring = (x, y, r, a = 0, b = TAU, ry = r) => { const n = Math.max(8, Math.ceil(Math.abs(b - a) * r / 6)); return Array.from({ length: n + 1 }, (_, i) => { const q = mix(a, b, i / n); return [x + Math.cos(q) * r, y + Math.sin(q) * ry]; }); };
function line(p, w = 1.4, c = C.pencil, a = 0.85, passes = 2) {
  g.strokeStyle = c; g.lineCap = g.lineJoin = "round";
  for (let k = 0; k < passes; k++) { const dx = off(0.9), dy = off(0.9), f = rnd() * 9;
    for (let i = 1; i < p.length; i += 3) { g.beginPath(); const e = Math.min(p.length - 1, i + 3); for (let j = i - 1; j <= e; j++) { const n = Math.sin(j * 0.31 + f) * 0.7, x = p[j][0] + dx + n, y = p[j][1] + dy + Math.cos(j * 0.23 + f) * 0.7; j === i - 1 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.lineWidth = w * (0.7 + rnd() * 0.5) * (k ? 0.6 : 1); g.globalAlpha = a * (0.65 + rnd() * 0.35) * (k ? 0.55 : 1); g.stroke(); } }
  g.globalAlpha = 1;
}
const path = (p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
const fill = (p, c, a = 1) => { path(p); g.globalAlpha = a; g.fillStyle = c; g.fill(); g.globalAlpha = 1; };
/** Shading: parallel pencil strokes inside a shape. */
function hatch(p, { ang = 0.9, gap = 7, c = C.pencil, a = 0.3, w = 1 } = {}) {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, R = Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) + 4;
  g.save(); path(p); g.clip(); g.strokeStyle = c; const [s, k] = [Math.sin(ang), Math.cos(ang)];
  for (let d = -R; d < R; d += gap * (0.75 + rnd() * 0.5)) { g.beginPath(); g.moveTo(cx + k * -R - s * d, cy + s * -R + k * d + off(2)); g.lineTo(cx + k * R - s * d, cy + s * R + k * d + off(2)); g.lineWidth = w * (0.6 + rnd() * 0.7); g.globalAlpha = a * (0.5 + rnd() * 0.7); g.stroke(); }
  g.restore(); g.globalAlpha = 1;
}
/** A limb: a skeleton of points with a width at each, as an outline. */
function limb(pts, w) {
  const mid = thru(pts), n = mid.length, L = [], R = [];
  mid.forEach(([x, y], i) => { const a = mid[Math.max(0, i - 1)], b = mid[Math.min(n - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / (n - 1) * (w.length - 1), k = Math.min(w.length - 2, Math.floor(t)), e = t - k, r = mix(w[k], w[k + 1], e * e * (3 - 2 * e)); L.push([x - (b[1] - a[1]) / m * r, y + (b[0] - a[0]) / m * r]); R.push([x + (b[1] - a[1]) / m * r, y - (b[0] - a[0]) / m * r]); });
  return [...L, ...R.reverse()];
}


const grad = (x0, y0, x1, y1, ...stops) => { const s = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([k, c]) => s.addColorStop(k, c)); return s; };
const glow = (x, y, r, c, a = 1) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${c},${a})`); s.addColorStop(0.35, `rgba(${c},${a * 0.35})`); s.addColorStop(1, `rgba(${c},0)`); g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
const soft = (v, a, b) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const seg = (...p) => p.flatMap((q, i) => { if (!i) return [q]; const o = p[i - 1], n = Math.max(2, Math.ceil(Math.hypot(q[0] - o[0], q[1] - o[1]) / 9)); return Array.from({ length: n }, (_, j) => [mix(o[0], q[0], (j + 1) / n), mix(o[1], q[1], (j + 1) / n)]); });
/** Letters around a circle; `out`: read from inside, along the bottom. */
function round(s, x, y, r, from, size, c, a = 0.9, step = 0, out = false, font = "Georgia, serif") {
  g.font = `600 ${size}px ${font}`; g.fillStyle = c; g.textAlign = "center"; g.textBaseline = "middle"; const gap = step || (size * 0.95) / r;
  [...s].forEach((ch, i) => { const q = out ? from - i * gap : from + i * gap; g.save(); g.translate(x + Math.cos(q) * r, y + Math.sin(q) * r); g.rotate(q + (out ? -TAU / 4 : TAU / 4)); g.globalAlpha = a * (0.75 + rnd() * 0.25); g.fillText(ch, 0, 0); g.restore(); });
  g.globalAlpha = 1;
}



// ---- ground made of noise, looked at from the rock: a height for every place, walked through column by column, lit by the same sun as the dial
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), p = hash(i, j), q = hash(i + 1, j), r = hash(i, j + 1), s = hash(i + 1, j + 1); return p + (q - p) * a + (r - p + (p - q - r + s) * a) * b; };
const fbm = (x, y, n = 5) => { let s = 0, a = 0.5; for (let i = 0; i < n; i++) { s += a * (noise(x, y) - 0.5); [x, y] = [x * 1.62 + y * 1.21 + 7.3, y * 1.62 - x * 1.21 + 3.1]; a *= 0.5; } return s; };
/** Sharp crests: what rain leaves of a mountain. */
const ridge = (x, y, n = 6) => { let s = 0, a = 0.5, w = 1; for (let i = 0; i < n; i++) { let v = 1 - Math.abs(noise(x, y) * 2 - 1); v *= v * w; w = clamp(v * 1.9); s += a * v; [x, y] = [x * 1.66 + y * 1.16 + 5.7, y * 1.66 - x * 1.16 + 1.9]; a *= 0.5; } return s; };
const N = 700, F = 560, NEAR = 2.6, norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, rgbs = (c, a = 1) => `rgba(${c.map((v) => Math.round(clamp(v, 0, 255))).join(",")},${a})`, mul = (a, b) => a.map((v, i) => v * b[i]), lerp3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
/** The dial's hour line at t; the sun stands opposite the shadow, x to the right and z away from you. */
const hourAngle = (t) => mix(Math.PI * 0.95, Math.PI * 0.05, t);
const sunDir = (S, t) => { const q = hourAngle(t), e = S.height(t); return [-Math.cos(q) * Math.cos(e), Math.sin(e), Math.sin(q) * Math.cos(e)]; };
const sunOn = (S, L) => (L[2] < 0.05 ? [9999 * Math.sign(L[0]), 0] : [350 + (F * L[0]) / L[2], S.eye - (F * L[1]) / L[2]]);

/** How near each piece of water is to rock, 1 at its foot: there it breaks. */
function* surf(S, D, M) {
  const f = new Float32Array(N * N); for (let r = 268; r < 460; r += 2) { yield; for (let c = 0; c < N; c += 2) { const i = r * N + c, z = D[i]; if (!M[i] || z > 1400) continue; const x = ((c - 350) / F) * z; let v = 0; out: for (const [d, k] of [[1.5, 1], [4, 0.78], [8, 0.55], [14, 0.34], [22, 0.16]]) for (let a = 0; a < 7; a++) if (S.at(x + Math.cos(a * 0.9 + d) * d, z + Math.sin(a * 0.9 + d) * d, true) > S.sea + 0.02) { v = k; break out; } f[i] = f[i + 1] = f[i + N] = f[i + N + 1] = v; } } return f;
}
/** What each pixel sees: how far, how high, which way the ground faces. Once for a scene. */
/** Made once, a strip at a time; then it is there. */
const survey = (S) => S.ground;
function* measure(S) {
  const D = new Float32Array(N * N), Y = new Float32Array(N * N), NX = new Float32Array(N * N), NY = new Float32Array(N * N), NZ = new Float32Array(N * N), M = new Uint8Array(N * N);
  for (let c = 0; c < N; c++) { if (c % 6 === 5) yield; const k = (c + 0.5 - 350) / F; let low = N, ph = S.at(k * NEAR, NEAR), pz = NEAR;
    for (let z = NEAR; z < S.far && low > 0; z *= 1.0065) { const h = S.at(k * z, z), y = S.eye - (F * h) / z; if (y < low) { const a = Math.max(0, Math.ceil(y)), py = S.eye - (F * ph) / pz; for (let r = a; r < low; r++) { const u = py - y > 0.01 ? clamp((py - r) / (py - y)) : 1, i = r * N + c; D[i] = mix(pz, z, u); Y[i] = mix(ph, h, u); } low = Math.min(low, a); } ph = h; pz = z; }
  }
  for (let i = 0; i < N * N; i++) { if (i % 2800 === 0) yield; const z = D[i]; if (!z) continue; const x = (((i % N) + 0.5 - 350) / F) * z, e = Math.max(0.03, z * 0.0035), h = S.at(x, z); if (S.sea !== undefined && h <= S.sea + 0.01) { NY[i] = 1; M[i] = 1; Y[i] = S.sea; continue; } const a = S.at(x + e, z) - h, b = S.at(x, z + e) - h, l = 1 / Math.hypot(a, b, e); NX[i] = -a * l; NZ[i] = -b * l; NY[i] = e * l; }
  for (let r = 262; r < 345; r++) for (let c = 1; c < N - 6; c++) { const i = r * N + c; if (!(M[i] || !D[i]) || M[i - 1] || !D[i - 1]) continue; let w = 1; while (w < 7 && (M[i + w] || !D[i + w])) w++; if (w < 7 && D[i - 1] > 180 && D[i + w] > 180) for (let k = 0; k < w; k++) { D[i + k] = D[i - 1]; Y[i + k] = Y[i - 1]; NX[i + k] = NX[i - 1]; NY[i + k] = NY[i - 1]; NZ[i + k] = NZ[i - 1]; M[i + k] = 0; } }
  S.pierce({ D, Y, NX, NY, NZ, M });
  S.ground = { D, Y, NX, NY, NZ, M, foam: yield* surf(S, D, M) };
}
/** Whether the sun reaches each place, on every other pixel: a walk over the ground towards it. */
function* shade(S, L) {
  const { D, Y } = survey(S), H = N / 2, out = new Float32Array(H * H).fill(1);
  for (let r = 0; r < H; r++) { if (r % 8 === 7) yield; for (let c = 0; c < H; c++) { const i = r * 2 * N + c * 2, z = D[i]; if (!z || z < 14) continue; const x = ((c * 2 + 0.5 - 350) / F) * z, y = Y[i]; let s = 1, d = z * 0.012 + 0.6; for (let k = 0; k < 15; k++) { const X = x + L[0] * d, Z = z + L[2] * d; if (Z < 14) break; const o = (y + L[1] * d - S.at(X, Z, true)) / d; if (o < 0.035) s = Math.min(s, clamp(o / 0.035)); if (s < 0.02) break; d *= 1.55; } out[r * H + c] = s; } }
  return out;
}
/** Whether a place on the picture belongs to the same thing as pixel i. */
const same = (G, i, x, y) => { const j = clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1), a = G.D[i], b = G.D[j]; return a ? !!b && G.M[i] === G.M[j] && (G.M[i] ? true : b < a * 1.13 + 0.5 && a < b * 1.13 + 0.5) : !b; };
/** The way a layer of rock runs here: along one height. */
const bedding = (G, x, y) => { const i = clamp(Math.round(y), 3, N - 4) * N + clamp(Math.round(x), 3, N - 4), h = G.Y[i + 3] - G.Y[i - 3], v = G.Y[i + 3 * N] - G.Y[i - 3 * N]; return Math.abs(v) + Math.abs(h) < 1e-4 ? 0 : clamp(Math.atan(-h / (v || 1e-4)), -0.75, 0.75); };
/** The outlines, followed from pixel to pixel and evened out, as a hand would draw them. Once for a scene. */
const outlines = (S) => S.lines;
function* follow_(S) {
  const { D, M } = survey(S), E = new Uint8Array(N * N), out = [], farther = (a, j) => { const b = D[j]; return !b || b > a * (M[j] ? 1.16 : a > 170 ? 1.42 : 1.16) + 0.6; };
  for (let r = 2; r < 640; r++) for (let c = 2; c < N - 2; c++) { const i = r * N + c, a = D[i]; if (a && !M[i] && (farther(a, i - N) || farther(a, i - 1) || farther(a, i + 1))) E[i] = 1; }
  const near = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x || y) near.push([x, y, Math.hypot(x, y)]);
  const go = (i, p, dx, dy) => { for (;;) { const x = i % N, y = (i - x) / N; let best = -1, score = 1e9, B; for (const [u, v, l] of near) { const X = x + u, Y = y + v, j = Y * N + X; if (X < 0 || Y < 0 || X >= N || Y >= N || !E[j] || D[j] > D[i] * 1.3 + 0.5 || D[i] > D[j] * 1.3 + 0.5 || u * dx + v * dy < l * 0.05) continue; const s = l + (1 - (u * dx + v * dy) / l) * 1.9; if (s < score) [best, score, B] = [j, s, [u / l, v / l]]; } if (best < 0 || (score > 5.2)) return p; i = best; p.push([i % N, Math.floor(i / N), D[i]]); for (const [u, v, l] of near) if (l < 1.5) { const j = i + v * N + u; if (E[j] === 1 && D[j] < D[i] * 1.3 + 0.5) E[j] = 0; } E[i] = 0; dx = dx * 0.6 + B[0] * 0.4; dy = dy * 0.6 + B[1] * 0.4; } };
  for (let c = 2; c < N; c++) { if (c % 40 === 0) yield; for (let r = 2; r < 640; r++) { const i = r * N + c; if (!E[i]) continue; E[i] = 0; let p = go(i, [[c, r, D[i]]], 1, 0); p = [...go(i, [], -1, 0).reverse(), ...p]; if (p.length < 9) continue; for (let k = 0; k < 2; k++) p = p.map((q, j) => { const a = p[Math.max(0, j - 2)], b = p[Math.max(0, j - 1)], d = p[Math.min(p.length - 1, j + 1)], e = p[Math.min(p.length - 1, j + 2)]; return [(a[0] + b[0] + q[0] * 2 + d[0] + e[0]) / 6, (a[1] + b[1] + q[1] * 2 + d[1] + e[1]) / 6, q[2]]; }); out.push(p); } }
  S.lines = out;
}
function* edges(S, G, P, at) {
  g.lineCap = g.lineJoin = "round"; seed(37);
  let n_ = 0; for (const p of outlines(S)) for (const pass of [0, 1, 2]) { if (++n_ % 30 === 0) yield; let i = 0; while (i < p.length - 1) { const n = 3 + Math.floor(rnd() * (pass ? 9 : 4)), e = Math.min(p.length - 1, i + n), z = p[i][2], f = Math.exp(-z / (S.haze * 1.1)), m = p[(i + e) >> 1], C = at(m[0], m[1] + 1.5); if (!(pass && rnd() < 0.1)) { g.beginPath(); const o = pass ? off(0.35) : 0, y0 = pass === 1 ? 1.1 : 0; for (let j = i; j <= e; j++) { const x = p[j][0] + 0.5 + o, y = p[j][1] + 0.5 + o + y0; j === i ? g.moveTo(x, y) : g.lineTo(x, y); }
        // first what covers the steps of the pixels, then a dark line inside, then the light on the edge
        g.strokeStyle = rgbs(pass === 0 ? C : pass === 1 ? C.map((v) => v * 0.45) : lerp3(C, P.edge, 0.55)); g.globalAlpha = pass === 0 ? 0.85 : pass === 1 ? 0.5 * f : 0.2 + 0.55 * f * (0.5 + rnd() * 0.5); g.lineWidth = pass === 0 ? 1.9 : pass === 1 ? 0.5 + rnd() * 0.9 * f : (0.5 + rnd() * 0.7) * (0.5 + 0.6 * f); g.stroke(); } i = e; } }
  g.globalAlpha = 1;
}
/** The same for work that gives way now and then (`step`). */
function* onto(c, k, draw) { const was = g; g = c.getContext("2d"); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1; yield* draw(); g = was; return c; }
const on = (c, k, draw) => { const was = g; g = c.getContext("2d"); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1; draw(); g = was; return c; };
/** One stroke of the pencil, its weight a little uneven. */
const stroke = (x, y, a, l, w, c, al, bend = 0) => { const dx = Math.cos(a) * l * 0.5, dy = Math.sin(a) * l * 0.5; g.strokeStyle = c; g.globalAlpha = al; g.lineWidth = w; g.beginPath(); g.moveTo(x - dx, y - dy); g.quadraticCurveTo(x - dy * bend, y + dx * bend, x + dx, y + dy); g.stroke(); };

/** Between four places of the shadow map. */
const even = (m, x, y) => { const W = N / 2; let s = 0; for (const [a, b, k] of [[0, 0, 4], [-1, 0, 2], [1, 0, 2], [0, -1, 2], [0, 1, 2], [-1, -1, 1], [1, 1, 1], [-1, 1, 1], [1, -1, 1]]) s += m[clamp(Math.round(y + b), 0, W - 1) * W + clamp(Math.round(x + a), 0, W - 1)] * k; return s / 16; };
/** The colour at a place on the picture: the sky, or at a distance z the land or the sea there; `s`: how much of the sun reaches it. */
function seen(S, t, P, L, sun, c, r, z, y, n, sea, s, foam) {
  const k = (c - 350) / F, v = norm([k, (S.eye - r) / F, 1]), to = clamp(v[0] * L[0] + v[1] * L[1] + v[2] * L[2]), near = Math.pow(to, 5) * 0.62 + Math.pow(to, 60) * 0.5, haze = lerp3(P.haze, P.glow, clamp(near)); if (!z) return S.sky(c, r, t, { P, L, v, to, near, haze, sun });
  const x = k * z, lam = clamp(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]), up = 0.45 + 0.55 * n[1], back = clamp(0.25 - n[2] * 0.3) * 0.22, a = S.stuff(x, y, z, n, t, sea, { to, L, P, foam }), li = [0, 1, 2].map((j) => P.sun[j] * lam * s + P.sky[j] * (up + back)), fog = 1 - Math.exp(-Math.pow(z / S.haze, 0.9));
  return lerp3([a[0] * li[0], a[1] * li[1], a[2] * li[2]], haze, clamp(fog * S.thick));
}
/** The same in a moment: every fifth point, no shadows and no strokes. It stands in until the plate is there. */
function sketch(S, t) {
  const q = 5, W = N / q, H = Math.ceil(LOW / q), L = sunDir(S, t), P = S.light(t), sun = sunOn(S, L), img = new ImageData(W, H), d = img.data, G = S.ground, Z = new Float32Array(H), Y = new Float32Array(H);
  for (let c = 0; c < W; c++) { const X = c * q + 2, k = (X + 0.5 - 350) / F; Z.fill(0);
    if (!G) { let low = H, ph = S.at(k * NEAR, NEAR), pz = NEAR; for (let z = NEAR; z < S.far && low > 0; z *= 1.018) { const h = S.at(k * z, z, true), y = S.eye - (F * h) / z; if (y < low * q) { const a = Math.max(0, Math.ceil(y / q)), py = S.eye - (F * ph) / pz; for (let r = a; r < low; r++) { const u = py - y > 0.01 ? clamp((py - r * q) / (py - y)) : 1; Z[r] = mix(pz, z, u); Y[r] = mix(ph, h, u); } low = Math.min(low, a); } ph = h; pz = z; } }
    for (let r = 0; r < H; r++) { const R_ = r * q + 2, i = R_ * N + X, z = G ? G.D[i] : Z[r], x = k * z; let n, sea, y, foam = 0; if (z) { if (G) { n = [G.NX[i], G.NY[i], G.NZ[i]]; sea = G.M[i]; y = G.Y[i]; foam = G.foam[i]; } else { const e = Math.max(0.03, z * 0.012), h = S.at(x, z, true); y = h; sea = h <= S.sea + 0.01 ? 1 : 0; if (sea) n = [0, 1, 0]; else { const a = S.at(x + e, z, true) - h, b = S.at(x, z + e, true) - h, l = 1 / Math.hypot(a, b, e); n = [-a * l, e * l, -b * l]; } } }
      const C = seen(S, t, P, L, sun, X, R_, z, y, n, sea, 0.8, foam), o = (r * W + c) * 4; d[o] = C[0]; d[o + 1] = C[1]; d[o + 2] = C[2]; d[o + 3] = 255; } }
  const c = sheetOf(W, H), soft_ = sheetOf(W, H), x = soft_.getContext("2d"); c.getContext("2d").putImageData(img, 0, 0); x.drawImage(c, 0, 0); x.filter = "blur(0.9px)"; x.drawImage(c, 0, 0); return soft_;
}
/** Sky and land at a time of the day: tones first, then thousands of strokes that follow the clouds and the slopes. */
function* plate(S, t) {
  const G = survey(S), L = sunDir(S, t), P = S.light(t), sh = yield* shade(S, L), img = new ImageData(N, N), d = img.data, buf = new Float32Array(N * N * 3), sun = sunOn(S, L);
  for (let r = 0; r < LOW; r++) { if (r % 4 === 3) yield; for (let c = 0; c < N; c++) { const i = r * N + c, z = G.D[i], C = z ? seen(S, t, P, L, sun, c, r, z, G.Y[i], [G.NX[i], G.NY[i], G.NZ[i]], G.M[i], even(sh, c / 2 + (hash(c, r) - 0.5) * 0.8, r / 2 + (hash(r, c + 900) - 0.5) * 0.8), G.foam[i]) : seen(S, t, P, L, sun, c, r, 0);
    buf[i * 3] = C[0]; buf[i * 3 + 1] = C[1]; buf[i * 3 + 2] = C[2]; d[i * 4] = C[0]; d[i * 4 + 1] = C[1]; d[i * 4 + 2] = C[2]; d[i * 4 + 3] = 255; } }
  const tone = sheetOf(N); tone.getContext("2d").putImageData(img, 0, 0);
  const at = (x, y) => { const i = (clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1)) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; }, calm = (x, y, l) => { const i = (clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1)) * 3; return Math.abs(buf[i] * 0.3 + buf[i + 1] * 0.5 + buf[i + 2] * 0.2 - l) < 26; };
  return yield* onto(sheetOf(...sized(CROP.back)), PX / 700, function* () { g.imageSmoothingQuality = "high"; g.drawImage(tone, 0, 0, 700, 700); yield; g.lineCap = "round"; seed(31);
    // the strokes: along the clouds in the sky, down the slope on land, level on water
    for (let r = 2; r < 700; r += 5) for (let c = 2; c < 700; c += 5) { if (c === 2) yield; const x = c + off(3.4), y = r + off(3.4), i = clamp(Math.round(y), 0, N - 1) * N + clamp(Math.round(x), 0, N - 1), z = G.D[i], C = at(x, y), lum = C[0] * 0.3 + C[1] * 0.5 + C[2] * 0.2, up = rnd() < 0.56, K = up ? C.map((v) => v * 1.16 + 15) : C.map((v) => v * 0.7); let a, l, w = 0.55 + rnd() * 0.65, al = 0.5 + rnd() * 0.35;
      if (!z) { const q = S.drift ?? 0.1; a = q + fbm(x * 0.011, y * 0.022, 2) * 1.5; l = 9 + rnd() * 15; al *= 0.55; } else if (G.M[i]) { a = off(0.05); l = 5 + rnd() * 9 + 40 / (1 + z / 30); al *= 0.5; } else { const k = (x - 350) / F, nx = G.NX[i], nz = G.NZ[i], ny = G.NY[i], m = Math.hypot(nx, nz) || 1, ux = nx / m, uz = nz / m, uy = -m / Math.max(0.16, ny); const sx = ux - k * uz, sy = -uy - ((S.eye - y) / F) * uz * -1; a = Math.atan2(sy, sx); if (m < 0.1) a = 0.35 + off(0.3); a += off(0.3); l = (4 + rnd() * 9) * (z < 30 ? 1.5 : 1); if (z > S.haze * 0.9) al *= 0.65; }
      const bend = off(0.18); { if (z && !G.M[i] && G.NY[i] < 0.62 && z < 900 && rnd() < 0.5) { a = bedding(G, x, y) + off(0.16); l *= 1.25; } let cut = 0; while (cut < 3 && !(same(G, i, x - Math.cos(a) * l * 0.55, y - Math.sin(a) * l * 0.55) && same(G, i, x + Math.cos(a) * l * 0.55, y + Math.sin(a) * l * 0.55) && (!z || G.M[i] || (calm(x - Math.cos(a) * l * 0.5, y - Math.sin(a) * l * 0.5, lum) && calm(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5, lum))))) { l *= 0.5; cut++; } if (cut > 2) continue; }
      stroke(x, y, a, l, w, rgbs(K), al, bend); }
    g.globalAlpha = 1; yield* S.carve(t, { G, L, P, at, sh }); yield* edges(S, G, P, at);
    g.globalAlpha = 1; yield; S.things(t, { G, L, P, at, sh }); yield; paperGrain(); });
}
const paperGrain = () => { seed(7); for (let i = 0; i < 2600; i++) { g.globalAlpha = rnd() * 0.07; g.fillStyle = rnd() < 0.5 ? "#fff" : "#000"; g.fillRect(rnd() * 700, rnd() * 700, 1 + rnd() * 1.6, 1 + rnd() * 1.6); } g.globalAlpha = 1; };
/** A line broken the way stone breaks: halves of halves, each pushed aside. */
const broken = (p, amp) => p.flatMap((q, i) => { if (!i) return [q]; const go = (a, b, m, n) => { if (!n || Math.hypot(b[0] - a[0], b[1] - a[1]) < 7) return [b]; const o = off(m), l = Math.hypot(b[0] - a[0], b[1] - a[1]), c = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / l) * o, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / l) * o]; return [...go(a, c, m * 0.55, n - 1), ...go(c, b, m * 0.55, n - 1)]; }; return go(p[i - 1], q, amp, 5); });

// ---- the rock the dial lies on. Each face of it takes the same sun as the hills behind
const FACES = [[[[44, 520], [140, 470], [176, 560], [110, 640], [20, 620]], [-0.62, 0.5, -0.6]], [[[584, 492], [628, 540], [600, 640], [520, 700], [500, 600]], [0.66, 0.2, -0.72]], [[[176, 560], [300, 600], [280, 700], [110, 700], [110, 640]], [-0.3, 0.05, -0.95]], [[[300, 600], [500, 600], [520, 700], [280, 700]], [0.05, 0.12, -0.99]], [[[628, 540], [700, 590], [700, 700], [600, 700], [600, 640]], [0.5, 0.62, -0.6]], [[[0, 560], [44, 520], [20, 620], [110, 640], [110, 700], [0, 700]], [-0.5, 0.6, -0.6]]];
const ROCK = [[0, 560], [44, 520], [96, 506], [140, 470], [210, 462], [300, 470], [420, 462], [520, 470], [584, 492], [628, 540], [676, 560], [700, 590], [700, 706], [0, 706], [0, 560]];
/** Shading with no ruler: short strokes that turn with the unevenness of the stone. */
function scrawl(p, ang, c, a, n) { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); g.save(); path(p); g.clip(); for (let i = 0; i < n; i++) { const x = mix(x0, x1, rnd()), y = mix(y0, y1, rnd()); stroke(x, y, ang + fbm(x / 60, y / 60, 3) * 2.6 + off(0.2), 8 + rnd() * 20, 0.6 + rnd(), c, a * (0.4 + rnd() * 0.8), off(0.25)); } g.restore(); g.globalAlpha = 1; }
function* front(S, t) {
  const L = sunDir(S, t), P = S.light(t), lit = (n, a) => [0, 1, 2].map((j) => a[j] * (P.sun[j] * clamp(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) * 1.05 + P.sky[j] * (0.78 + 0.3 * n[1]) + P.sun[j] * 0.13));
  const [, y0] = CROP.rock; return yield* onto(sheetOf(...sized(CROP.rock)), PX / 700, function* () { g.translate(0, -y0); g.lineCap = "round"; seed(13); const tops = lit([0, 1, 0], S.rock), all = broken(ROCK.slice(0, 12), 9), body = [...all, [700, 706], [0, 706]]; fill(body, rgbs(tops));
    g.save(); path(body); g.clip(); scrawl(body, 1.2, rgbs(tops.map((v) => v * 0.5)), 0.6, 2600); yield; scrawl(body, 1.15, rgbs(tops.map((v) => v * 1.25 + 10)), 0.5, 1800);
    for (const [p, n] of FACES) { const e = broken([...p, p[0]], 8), C = lit(norm(n), S.rock); fill(e, rgbs(C)); yield; { const q = 1 + rnd() * 0.8; scrawl(e, q, rgbs(C.map((v) => v * 1.45 + 18)), 0.5, 520); scrawl(e, q + 0.35, rgbs(C.map((v) => v * 0.45)), 0.55, 420); } line(e, 1.2, rgbs(lerp3(C, P.edge, 0.6)), 0.6); }
    yield; for (const q of [[[62, 506], [58, 548], [74, 590], [66, 640]], [[150, 560], [162, 606], [150, 650], [170, 706]], [[74, 590], [96, 612], [118, 618]], [[250, 612], [262, 650], [252, 706]], [[372, 622], [364, 660], [380, 706]], [[262, 650], [292, 668], [306, 704]], [[520, 622], [538, 652], [530, 704]], [[612, 528], [606, 566], [622, 604]], [[668, 552], [660, 590], [676, 622]]]) { const p = broken(q, 11), w = 0.55 + rnd() * 0.45; for (let i = 1; i < p.length; i++) { const k = (0.35 + Math.min(1, (i / p.length) * 5) * 0.65) * (1 - (i / p.length) * 0.8) * (0.6 + rnd() * 0.8), [[a, b], [u, v]] = [p[i - 1], p[i]]; for (const [o, c, al, wd] of [[0, tops.map((n) => n * 0.16), 0.85, 2 * w * k], [1.1 * w, lerp3(tops, P.edge, 0.35), 0.3, 0.7]]) { g.strokeStyle = rgbs(c); g.globalAlpha = al; g.lineWidth = wd; g.beginPath(); g.moveTo(a + o, b + o * 0.3); g.lineTo(u + o, v + o * 0.3); g.stroke(); } } }
    // lichen, in spots that grew together
    yield; for (let i = 0; i < 5200; i++) { if (i % 1300 === 1299) yield; const x = rnd() * 700, y = 470 + rnd() * 230, v = tile(x * 0.55, y * 0.75 + 40) + tile(x * 2.3, y * 2.9) * 0.45; if (v < 0.17) continue; const o = tile(x * 0.2 + 90, y * 0.2) > 0 ? S.lichen : [150, 156, 128]; fill(ring(x, y, 0.5 + rnd() * 1.1, 0, TAU, 0.4 + rnd() * 0.8), rgbs(mul(o, P.sky.map((n, j) => (n * 0.8 + P.sun[j] * 0.22) * (0.8 + v)))), 0.42); }
    { const c = (S.cloudy ??= (() => { const q = sheetOf(256), x = q.getContext("2d"), m = x.createImageData(256, 256); for (let i = 0; i < 65536; i++) { const v = tile(i & 255, i >> 8) * 1.5 + tile((i & 255) * 2 + 60, (i >> 8) * 2) * 0.5; m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = v > 0 ? 255 : 0; m.data[i * 4 + 3] = Math.min(255, Math.abs(v) * 520); } x.putImageData(m, 0, 0); return q; })()); g.globalCompositeOperation = "soft-light"; for (const [k, a] of [[560, 0.26], [170, 0.34]]) { g.globalAlpha = a; for (let x = -40; x < 700; x += k) for (let y = 440; y < 700; y += k) g.drawImage(c, x, y, k, k); } g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; }
    // the dial keeps the sun off the stone below it, on the side away from the light
    const k = L[0] * 46; seed(3); const under = [...ring(338 - k, 566, 262, 0.02, Math.PI - 0.02, 124), [76, 540], [600, 540]]; g.filter = `blur(${PX / 200}px)`; fill(under, "#050608", 0.36); g.filter = "none"; g.restore();
    line(all, 1.3, rgbs(P.edge), 0.55);
    // the land comes up to its foot on both sides, with stones that broke off it
    yield; seed(S.seed); for (const e of S.foot) { const top = broken(e, 10), p = [...top, [e.at(-1)[0], 712], [e[0][0], 712]], C = lit([0, 1, 0], S.soil); fill(p, rgbs(C)); g.save(); path(p); g.clip(); for (let i = 0; i < 1500; i++) { const x = mix(e[0][0], e.at(-1)[0], rnd()), y = 540 + rnd() * 170, v = fbm(x * 0.03, y * 0.05, 3); stroke(x, y, -0.9 + v * 3 + off(0.5), 6 + rnd() * 12, 0.7 + rnd(), rgbs(rnd() < 0.5 ? C.map((q) => q * (1.25 + v) + 8) : C.map((q) => q * (0.5 + v))), 0.75, off(0.4)); } g.restore(); for (let i = 1; i < top.length; i += 1) if (rnd() < 0.3) { const [x, y] = top[i]; stone(x + off(9), y + 8 + rnd() * 50, 5 + rnd() * rnd() * 21, lit, L, P, S.rock); } }
  });
}
function stone(x, y, r, lit, L, P, c) {
  const s = clamp(1.5 - L[1] * 1.3, 0.5, 1.5), m = broken(Array.from({ length: 11 }, (_, i) => { const q = (i / 10) * TAU, v = Math.sin(q); return [x + Math.cos(q) * r * (0.82 + rnd() * 0.36), y - r * 0.28 - (v > 0 ? v * r * (0.55 + rnd() * 0.3) : v * r * 0.3)]; }).map((p, i, a) => (i === 10 ? a[0] : p)), r * 0.16); fill(ring(x - L[0] * r * s * 0.6, y, r * 1.1, 0, TAU, r * 0.26), "#050607", 0.4);
  const low = lit(norm([0, 0.35, -0.9]), c), C = lit(norm([L[0], 0.75, 0.1]), c); fill(m, rgbs(low)); if (r > 3) { g.save(); path(m); g.clip(); const u = r * 0.3; fill(broken([[x - r * 1.4, y - r * 1.5], [x + r * 1.4, y - r * 1.5], [x + r * 1.4, y - r * (0.52 - L[0] * 0.5)], [x + off(u), y - r * 0.5], [x - r * 1.4, y - r * (0.52 + L[0] * 0.5)], [x - r * 1.4, y - r * 1.5]], r * 0.22), rgbs(lerp3(low, C, 0.85))); hatch(m, { ang: 0.9, gap: 3.4, c: rgbs(low.map((v) => v * 0.55)), a: 0.4 }); g.restore(); } line(m, 0.9, rgbs(lerp3(C, P.edge, 0.4)), 0.5, 1);
}
// ---- the coast's dial, carved: a height for every place on it, so that each hour's light falls into the letters from its own side
let PX = 1000; // how many pixels wide the picture is made
const DIAL = [338, 520], SQ = 0.4048, UP = 0.914, RIM = 38;
/** Noise that repeats, made once and looked up after that. */
let tiles; const tile = (x, y) => { if (!tiles) { tiles = new Float32Array(65536); const w = (i, p) => ((i % p) + p) % p; for (let r = 0; r < 256; r++) for (let c = 0; c < 256; c++) { let s = 0, a = 0.5; for (let p = 8; p <= 128; p *= 2) { const X = (c * p) / 256, Y = (r * p) / 256, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, A = u * u * (3 - 2 * u), B = v * v * (3 - 2 * v), h = (m, n) => hash(w(m, p) + p * 7, w(n, p)); s += a * (mix(mix(h(i, j), h(i + 1, j), A), mix(h(i, j + 1), h(i + 1, j + 1), A), B) - 0.5); a *= 0.55; } tiles[r * 256 + c] = s; } } const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = (j & 255) << 8, b = ((j + 1) & 255) << 8, c = i & 255, d = (i + 1) & 255; return mix(mix(tiles[a | c], tiles[a | d], u), mix(tiles[b | c], tiles[b | d], u), v); };
/** A sheet whose dots are looked at afterwards. */
const readable = (w, h = w) => { const c = sheetOf(w, h); c.getContext("2d", { willReadFrequently: true }); return c; };
const pixels = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
/** The light of the hour on something that stands by the dial: x to the right, y towards you, z up. */
const lampOf = (S, t) => { const L = sunDir(S, t), P = S.light(t); return { L: [L[0], -L[2], L[1]], sun: P.sun, sky: P.sky, P }; };

/** The blade, in its own plane: s from the middle outwards, h up. A frame, and scrolls in it. */
const TURN = 3.752, BLADE = [Math.cos(TURN), Math.sin(TURN)], GS = 4, GW = 496, GH = 616;
const volute = (x, y, R, r, a, turns, n = 46) => Array.from({ length: n + 1 }, (_, i) => { const u = i / n, q = a + turns * TAU * u, d = mix(R, r, Math.pow(u, 0.8)); return [x + Math.cos(q) * d, y + Math.sin(q) * d]; });
const leaf = (x, y, a, l, w) => { const c = Math.cos(a), s = Math.sin(a), at = (u, v) => [x + c * u - s * v, y + s * u + c * v]; return thru([at(0, 0), at(l * 0.35, w), at(l * 0.72, w * 0.62), at(l, l * 0.06), at(l * 0.7, -w * 0.45), at(l * 0.3, -w * 0.5)], true); };
function openwork() {
  const W = "#fff", up = (p) => p.map(([s, h]) => [s, -h]), f = (p) => fill(up(p), W);
  f([[-0.5, 141], [2, 141.5], [99, 7], [91.5, 7], [0, 132]]); f(limb([[3.4, 2], [3.3, 40], [2.7, 90], [1.2, 138]], [3.9, 3.1, 2.7, 1.5])); f([[-5, 0], [104, 0], [104, 4.4], [101, 5.2], [99.5, 8.6], [-2.5, 8.6], [-3.4, 5.2], [-5, 4.4]]);
  // a stem from the thin corner up under the slanted edge, curled in at the top; another that leaves it low and makes the great scroll
  const top = volute(18.6, 79, 12.4, 2.6, 1.15, 1.42), great = volute(29.5, 35.5, 22.4, 3.2, -1.25, -1.72);
  f(limb([[93, 8], [76, 17], [60, 34], [46, 57], [35, 76], ...top.filter((_, i) => i % 3 === 0)], [1.4, 2, 2.5, 2.6, 2.4, 2.3, 2.1, 1.9, 1.5, 1.2])); f(ring(18.6, 79, 3.5)); f(limb([[67, 25], [56, 15.5], ...great.filter((_, i) => i % 3 === 0)], [1.6, 2.3, 2.9, 3, 2.8, 2.6, 2.3, 2, 1.6, 1.3])); f(ring(29.5, 35.5, 4.3));
  f(leaf(46.5, 54, 2.62, 19, 4.6)); f(leaf(8, 92, 1.5, 26, 3.6)); f(leaf(8, 56, 1.2, 14, 3.4)); f(leaf(58, 14, 0.25, 15, 3)); f(ring(73, 11, 2.2)); f(limb([[5, 77], [9, 77]], [1.3, 1.3])); f(limb([[5, 35], [9, 35]], [1.6, 1.6]));
}
/** The blade as a stencil: as it is, and as its shadow is, sharp at the foot and soft at the tip. */
let stencil; function* stencils() {
  if (stencil) return stencil; const base = (blur, draw) => on(readable(GW, GH), GS, () => { g.translate(10, 148); if (blur) g.filter = `blur(${blur * GS}px)`; draw(); g.filter = "none"; }), hard = base(0, openwork), x0 = (c) => c.getContext("2d");
  const soft_ = sheetOf(GW, GH), s = x0(soft_), steps = [[0.45, 148, 120, 60], [1.3, 120, 60, 10], [2.9, 60, 10, -60]]; // blur, and the heights (from the top) where it comes and goes
  for (const [b, from, full, to] of steps) { yield; const c = sheetOf(GW, GH), x = x0(c); x.filter = `blur(${b * GS}px)`; x.drawImage(hard, 0, 0); x.filter = "none"; x.globalCompositeOperation = "destination-in"; const l = x.createLinearGradient(0, to * GS, 0, from * GS), k = (full - to) / (from - to); l.addColorStop(0, from === 148 || to === -60 ? "rgba(0,0,0,0)" : "rgba(0,0,0,0)"); l.addColorStop(k, "#000"); l.addColorStop(1, from === 148 ? "#000" : "rgba(0,0,0,0)"); x.fillStyle = l; x.fillRect(0, 0, GW, GH); s.globalCompositeOperation = "lighter"; s.drawImage(c, 0, 0); }
  return (stencil = { hard, soft: soft_ });
}
/** Old bronze: rubbed bright on its edges, green where the rain stands. Lit once for each hour. */
let bronze; function* blade(S, t) {
  const { hard } = yield* stencils(), n = GW * GH; if (!bronze) { const a = pixels(hard), b = pixels(on(readable(GW, GH), 1, () => { g.filter = `blur(${GS * 0.85}px)`; g.drawImage(hard, 0, 0); g.filter = "none"; })), A = new Float32Array(n), HX = new Float32Array(n), HY = new Float32Array(n), skin = new Uint8ClampedArray(n * 3); for (let i = 0; i < n; i++) A[i] = b[i * 4 + 3] / 255;
    for (let r = 2; r < GH - 2; r++) for (let c = 2; c < GW - 2; c++) { if (c === 2 && r % 60 === 0) yield; const i = r * GW + c; if (!a[i * 4 + 3]) continue; const h = (j) => Math.min(1, A[j] * 1.12) * 2.4, hx = (h(i + 2) - h(i - 2)) * GS / 4, hy = (h(i + 2 * GW) - h(i - 2 * GW)) * GS / 4, v = tile(c * 0.5, r * 0.5), w = tile(c * 0.13 + 40, r * 0.07), k = clamp((A[i] - 0.62) * 2.9); HX[i] = hx + v * 0.35; HY[i] = hy + tile(c * 0.5 + 90, r * 0.5) * 0.35;
      // brown skin, verdigris in the hollows and down from them, metal where hands and sleeves go by
      const low = soft(r / GH, 0.5, 1), green = clamp(soft(w + v * 0.6 + low * 0.12 + k * 0.05, 0.0, 0.2)), rub = clamp(1 - k) * soft(v + 0.3, 0.1, 0.4); let q = lerp3(C.blade.dark, C.blade.brown, clamp(0.5 + v * 1.9)); q = lerp3(q, C.blade.green, green * 0.85); q = lerp3(q, C.blade.rubbed, rub * 0.85); skin[i * 3] = q[0]; skin[i * 3 + 1] = q[1]; skin[i * 3 + 2] = q[2]; }
    bronze = { a, HX, HY, C: skin, A }; yield; }
  const { a, HX, HY, C: skin } = bronze, { L, sun, sky, P } = lampOf(S, t), N_ = [BLADE[1], -BLADE[0]], img = new ImageData(GW, GH), d = img.data, V = [0, UP, SQ], Hv = norm([L[0] + V[0], L[1] + V[1], L[2] + V[2]]), low = Math.max(L[2], 0.16);
  for (let i = 0; i < n; i++) { if (!a[i * 4 + 3]) continue; const hx = HX[i], hy = HY[i], l = 1 / Math.sqrt(1 + hx * hx + hy * hy), x = (N_[0] - hx * BLADE[0]) * l, y = (N_[1] - hx * BLADE[1]) * l, z = hy * l, lam = Math.max(0, x * L[0] + y * L[1] + z * low), sp = Math.pow(Math.max(0, x * Hv[0] + y * Hv[1] + z * Hv[2]), 26), amb = 0.74 + 0.5 * z + 0.12 * x, sheen = Math.pow(clamp(0.5 + 0.5 * z + 0.25 * y), 6) * 0.5, j = i * 3, k = i * 4;
    d[k] = skin[j] * (sun[0] * lam * 1.25 + sky[0] * (amb + sheen)) + sp * sun[0] * 120; d[k + 1] = skin[j + 1] * (sun[1] * lam * 1.25 + sky[1] * (amb + sheen)) + sp * sun[1] * 104; d[k + 2] = skin[j + 2] * (sun[2] * lam * 1.25 + sky[2] * (amb + sheen)) + sp * sun[2] * 78; d[k + 3] = a[k + 3]; }
  const face = sheetOf(GW, GH); face.getContext("2d").putImageData(img, 0, 0); const K = PX / 700, [x0, y0, w, h] = CROP.blade, side = Math.max(0, -(BLADE[0] * L[0] + BLADE[1] * L[1])), tint = [0, 1, 2].map((j) => C.blade.edge[j] * (sun[j] * (side * 1.35 + L[2] * 0.12) + sky[j] * 0.5)), edge = sheetOf(GW, GH); { const x = edge.getContext("2d"); x.drawImage(hard, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = rgbs(tint); x.fillRect(0, 0, GW, GH); }
  return on(sheetOf(Math.round(w * K), Math.round(h * K)), K, () => { g.imageSmoothingQuality = "high"; g.translate(DIAL[0] - x0, DIAL[1] - y0); const put = (c, o) => { g.save(); g.transform(BLADE[0], BLADE[1] * SQ, 0, UP, -N_[0] * o, -N_[1] * o * SQ); g.drawImage(c, -10, -148, GW / GS, GH / GS); g.restore(); };
    for (let o = 4.6; o > 0.2; o -= 0.55) put(edge, o); put(face, 0);
    // the light runs along whatever edge looks at the sun
    g.save(); g.transform(BLADE[0], BLADE[1] * SQ, 0, UP, 0, 0); seed(8); g.lineCap = "round"; const shine = (p, a_, w_) => { for (let i = 1; i < p.length; i++) { if (rnd() < 0.1) continue; g.strokeStyle = rgbs(lerp3(P.edge, C.blade.shine, 0.5)); g.globalAlpha = a_ * (0.55 + rnd() * 0.45); g.lineWidth = w_ * (0.6 + rnd() * 0.6); g.beginPath(); g.moveTo(...p[i - 1]); g.lineTo(...p[i]); g.stroke(); } }, slant = norm([BLADE[0] * 0.81, BLADE[1] * 0.81, 0.588]), on_ = clamp(slant[0] * L[0] + slant[1] * L[1] + slant[2] * low); shine(seg([0.6, -140.4], [97.5, -8.4]), 0.3 + 0.7 * on_, 1.1); shine(seg([-0.2, -139], [-0.3, -60], [-0.2, -8]), 0.12 + 0.85 * clamp(side * 1.2), 0.9); g.restore(); });
}
/** What of the picture each drawing covers. */
const CROP = { back: [0, 0, 700, 606], rock: [0, 380, 700, 320], dial: [82, 412, 512, 256], gilt: [82, 412, 512, 216], blade: [240, 382, 116, 146], meadow: [0, 390, 700, 216] }, LOW = 610;
/** So many dots for the plates. What lies on another layer lies on whole dots of it, or it would be blurred. */
function fit(px) { PX = px; const K = px / 700, up = (v) => Math.ceil(v * K) / K, down = (v) => Math.floor(v * K) / K; CROP.back = [0, 0, 700, up(606)]; const top = PX < 900 ? down(380) : 380; CROP.rock = [0, top, 700, PX < 900 ? up(324) : 320]; CROP.dial = [down(82), top + down(412 - top), up(514), up(258)]; CROP.meadow = [0, down(390), 700, up(216)]; }
const sized = ([, , w, h]) => [Math.round((w * PX) / 700), Math.round((h * PX) / 700)];

/** Everything cut into the stone and laid in it, as colour. */
function cut() {
  const A = (h) => hourAngle(h), { ink: I, bronze: B } = C.dial; seed(24); g.lineCap = "round";
  for (const [r, w, k] of [[242, 1.5, I], [212, 2, I], [206.5, 1, B], [166, 1.5, I], [72, 1.7, I], [66.5, 0.9, B]]) line(ring(0, 0, r), w, k, 0.95, w > 1.4 ? 2 : 1);
  round("SENSIM · SINE · SENSV · AETAS · SENESCIT ·", 0, 0, 227, Math.PI * 0.965, 25, I, 1, 0.0755, true); round("VMBRA · SVMVS · TEMPVS · FVGIT ·", 0, 0, 227, Math.PI * 1.06, 25, I, 1, 0.0905);
  for (let i = 0; i <= 48; i++) { const a = A(i / 48), h = i % 4 === 0, m = i % 2 === 0; line(seg([Math.cos(a) * (h ? 76 : m ? 146 : 158), Math.sin(a) * (h ? 76 : m ? 146 : 158)], [Math.cos(a) * 165, Math.sin(a) * 165]), h ? 2.1 : 1.1, h ? B : I, 0.95, 1); } for (const r of [104, 134]) line(ring(0, 0, r, Math.PI * 0.05, Math.PI * 0.95), 0.9, I, 0.6, 1);
  for (let i = 0; i < 30; i++) { const a = Math.PI * 1.04 + (i / 29) * Math.PI * 0.92, v = [[0, 171], [0.043, 186.5], [0, 202], [-0.043, 186.5]].map(([o, r]) => [Math.cos(a + o) * r, Math.sin(a + o) * r]); if (i % 2) fill(v, B, 0.85); line(seg(...v, v[0]), 1, I, 0.8, 1); if (i % 2 === 0) fill(ring(Math.cos(a) * 186.5, Math.sin(a) * 186.5, 2.2), I, 0.9); }
  ["VI", "VII", "VIII", "IX", "X", "XI", "XII", "I", "II", "III", "IV", "V", "VI"].forEach((n, i) => { const a = A(i / 12); g.save(); g.translate(Math.cos(a) * 187, Math.sin(a) * 187); g.rotate(a - TAU / 4); g.font = "700 22px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = I; g.fillText(n, 0, 0); g.restore(); });
  // a sun in the middle, its rays in turns straight and waved
  for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, b = i % 2 ? 50 : 62, w = i % 2 ? 0.05 : 0, at = (u, r) => [Math.cos(a + u) * r, Math.sin(a + u) * r], p = i % 2 ? thru([at(-0.1, 32), at(-0.06 + w, 38), at(-0.03 - w, 44), at(0, b), at(0.03 - w, 44), at(0.06 + w, 38), at(0.1, 32)]) : [at(-0.1, 32), at(0, b), at(0.1, 32)]; fill(p, B, 0.95); } line(ring(0, 0, 31), 1.6, I, 0.95);
}
const CRACKS = [[[1.02, 256], [1.06, 236], [1.0, 214], [1.07, 190], [1.02, 170], [1.1, 148], [1.06, 131]], [[1.0, 214], [0.93, 203], [0.92, 191]], [[3.66, 256], [3.6, 232], [3.68, 210], [3.63, 196]], [[5.5, 257], [5.56, 238], [5.5, 222], [5.58, 204], [5.53, 181], [5.61, 164]], [[5.58, 204], [5.66, 196]]];
const LICHEN = [[2.6, 246, 15, 0], [2.74, 238, 9, 1], [2.5, 251, 8, 2], [2.66, 251, 9, 1], [3.95, 244, 13, 1], [4.07, 249, 9, 0], [3.86, 250, 8, 2], [5.93, 247, 16, 0], [6.06, 240, 10, 1], [5.83, 251, 11, 2], [6.13, 250, 9, 0], [0.64, 248, 10, 1], [0.7, 251, 7, 0], [1.72, 251, 7, 0], [1.78, 251, 6, 2], [5.16, 132, 9, 1], [5.25, 124, 5, 0], [4.7, 250, 9, 2]];
let carved; function* carve_() {
  if (carved?.px === PX) return carved; const n = Math.round(PX * 0.737), k = n / 516, sheet = (draw) => on(readable(n), k, () => { g.translate(258, 258); draw(); });
  const stone_ = sheet(() => { fill(ring(0, 0, 257), C.dial.stone); g.save(); path(ring(0, 0, 256)); g.clip(); g.lineCap = "round"; seed(64); fill(ring(0, 0, 166), C.dial.field); fill([...ring(0, 0, 206), ...ring(0, 0, 166, TAU, 0)], C.dial.band, 0.9); fill(ring(0, 0, 66), C.dial.middle);
      // the chisel went round with the circles; in the field it went as it liked
      for (let i = 0; i < 6200; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 255, x = Math.cos(a) * r, y = Math.sin(a) * r, v = tile(x / 1.4 + 40, y / 1.4), pale = rnd() < 0.5 + v * 1.1, free = r < 164, q = free ? tile(x / 3 + 90, y / 3 + 20) * 9 + off(0.5) : a + TAU / 4 + off(0.3); stroke(x, y, q, (free ? 4 : 5) + rnd() * (free ? 11 : 15), 0.5 + rnd() * 0.9, pale ? C.dial.chisel : C.dial.chiselled, pale ? 0.07 + rnd() * 0.15 : 0.1 + rnd() * 0.2, off(0.3)); } g.restore(); });
  yield; const ink = sheet(cut), cracks = sheet(() => { seed(91); g.lineCap = g.lineJoin = "round"; CRACKS.forEach((p, e) => { const q = broken(p.map(([a, r]) => [Math.cos(a) * r, Math.sin(a) * r]), 6); for (let i = 1; i < q.length; i++) { g.strokeStyle = "#fff"; g.globalAlpha = 1; g.lineWidth = (e % 2 && e < 4 ? 0.7 : 1) * mix(2.6, 0.7, i / q.length) * (0.7 + rnd() * 0.6); g.beginPath(); g.moveTo(...q[i - 1]); g.lineTo(...q[i]); g.stroke(); } }); for (let i = 0; i < 420; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 250; fill(ring(Math.cos(a) * r, Math.sin(a) * r, 0.4 + rnd() * rnd() * rnd() * 3.2, 0, TAU, 0.4 + rnd() * rnd() * 1.9), "#fff", 0.35 + rnd() * 0.4); } });
  yield; const deep = on(readable(n), 1, () => { g.filter = `blur(${k * 0.55}px)`; g.drawImage(ink, 0, 0); g.filter = "none"; }), base = pixels(stone_), I = pixels(ink), D = pixels(deep), R = pixels(cracks), m = n * n, H = new Float32Array(m), tone = new Uint8ClampedArray(m * 4), G = new Uint8ClampedArray(m * 4), AO = new Float32Array(m), BX = new Float32Array(m), BY = new Float32Array(m), worn = new Float32Array(Math.ceil(TAU * 40) + 2);
  const Q = C.dial.chipped, Y_ = C.dial.leaf;
  // the edge is worn round, and bitten where something struck it
  for (let i = 0; i < worn.length; i++) { const a = i / 40 - Math.PI; worn[i] = 250.5 - Math.max(0, soft(tile(a * 13 + 200, 7), 0.1, 0.3) * 9 + tile(a * 60 + 20, 90) * 3); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (!i && j % 16 === 15) yield; const e = j * n + i, x = (i + 0.5) / k - 258, y = (j + 0.5) / k - 258, r = Math.sqrt(x * x + y * y); if (r > 257) continue; const q = e * 4, fine = tile(x * 1.1, y * 1.1), wide = tile(x * 0.16 + 30, y * 0.16), d = D[q + 3] / 255, w = R[q + 3] / 255, on_ = I[q + 3] / 255; let edge = 0; if (r > 236) { const v = (Math.atan2(y, x) + Math.PI) * 40, u = Math.floor(v); edge = Math.max(0, r - mix(worn[u], worn[u + 1], v - u)); }
    const gilt = r > 71 && r < 167, band = r > 165 && r < 207 ? soft(r, 165, 167) * soft(r, 207, 205) : 0; H[e] = 0.9 * fine + 2.6 * wide - 1.9 * d - 3 * w - edge * (0.9 + edge * 0.05) - (r > 236 ? soft(r, 236, 250) * 0.8 : 0) - band * 0.9 + (r < 67 ? -0.7 : 0); AO[e] = 1 - clamp(d * 0.34 + w * 0.5 - fine * 0.25);
    let R_ = base[q], G_ = base[q + 1], B_ = base[q + 2], paint = 0, rub = 0; if (edge > 0.4) { const u = clamp(edge * 0.28) * (0.5 + fine); R_ += (Q[0] - R_) * u; G_ += (Q[1] - G_) * u; B_ += (Q[2] - B_) * u; } if (on_ || gilt) rub = tile(x * 0.42 + 60, y * 0.42 + 11); if (on_) { const v = 1 - on_ * 0.25; paint = on_ * clamp(soft(rub + fine * 0.5 + 0.24, -0.02, 0.2) * 1.05 - clamp(edge * 0.4)); R_ = R_ * v + (I[q] - R_ * v) * paint; G_ = G_ * v + (I[q + 1] - G_ * v) * paint; B_ = B_ * v + (I[q + 2] - B_ * v) * paint; } const u = 1 - w * 0.72, metal = I[q] - I[q + 2] > 90 ? paint : 0; tone[q] = R_ *= u; tone[q + 1] = G_ *= u; tone[q + 2] = B_ *= u; tone[q + 3] = metal * 255;
    // the same with leaf gold laid over the hours, thin, rubbed through in places
    if (gilt) { const leafed = clamp(soft(rub * 0.55 + wide * 0.4 + fine * 1.3 + tile(x * 2.1 + 30, y * 2.1) * 0.9 + 0.3, -0.04, 0.3) * 0.88) * (1 - w) * soft(r, 72, 74) * soft(r, 166, 164.5), v = leafed * (1 - paint * 0.6), l = 0.82 + fine * 0.6; G[q] = R_ + (Y_[0] * l - R_) * v; G[q + 1] = G_ + (Y_[1] * l - G_) * v; G[q + 2] = B_ + (Y_[2] * l - B_) * v; G[q + 3] = Math.max(leafed * 0.8, metal) * 255; } }
  // lichen: crusts that grew outwards and into each other, grey, yellow and green, hollow where they are old
  for (const [a, far, s, o] of LICHEN) { const X = Math.cos(a) * far, Y = Math.sin(a) * far, O = C.dial.lichen[o], lo = (v) => clamp(Math.floor((v + 258) * k), 0, n - 1); for (let j = lo(Y - s * 2); j <= lo(Y + s * 2); j++) for (let i = lo(X - s * 2); i <= lo(X + s * 2); i++) { const e = j * n + i, q = e * 4, x = (i + 0.5) / k - 258, y = (j + 0.5) / k - 258; if (!tone[q] || x * x + y * y > 63500) continue; const fine = tile(x * 2.3 + s * 5, y * 2.3), lobe = tile(x * 0.55 + s * 11, y * 0.55), f = Math.hypot(x - X, y - Y) / s + lobe * 3.3 + fine * 1.2; if (f > 1) continue; const cov = clamp((1 - f) * 9) * soft(fine + lobe * 0.6 + clamp(f) * 0.24, -0.1, 0.12) * 0.86, v = 0.74 + clamp(f) * 0.26 + fine * 0.9; for (let h = 0; h < 3; h++) { tone[q + h] += (O[h] * v - tone[q + h]) * cov; } tone[q + 3] *= 1 - cov; H[e] += cov * (0.55 + fine * 2.4); } }
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const e = j * n + i; BX[e] = ((H[e + 1] - H[e - 1]) * k) / 2; BY[e] = ((H[e + n] - H[e - n]) * k) / 2; }
  return (carved = { px: PX, n, C: tone, G, AO, BX, BY });
}
/** The rim: a round moulding with eggs and darts, and a band above and below. Worn, and broken off in places. */
let moulding; function* rim_() {
  if (moulding?.at === PX) return moulding; const K = PX / 700, x0 = 84, y0 = 518, w = Math.round(508 * K), h = Math.round(148 * K), out = [], P = 29.3, high = RIM / UP;
  const relief = (u, v) => { const wear = clamp(0.95 + tile(u * 0.3 + 11, v * 0.5) * 1.9, 0.18, 1), rough = tile(u * 1.7, v * 1.7 + 50) * 1.1 + tile(u * 0.4, v * 0.4 + 90) * 2; let z = rough; if (v < 5.2) z += 4.4 - (v < 1.6 ? (1.6 - v) * (1.6 - v) * 1.1 : 0); else if (v > 35.6) z += 4.6 - Math.pow((v - 38.4) / 3, 2) * 1.6; else { const y = (v - 20.4) / 15.2, du = ((u % P) + P) % P - P / 2, dv = v - 17.5; z += 1.6 * Math.sqrt(Math.max(0, 1 - y * y)); const e = Math.hypot(du / (7.6 * (1 - dv * 0.016)), dv / 12.6), s = Math.hypot(du / (11.4 * (1 - dv * 0.012)), dv / 16.4), dd = P / 2 - Math.abs(du), head = v > 24 ? 1.1 + Math.max(0, 31 - v) * 0.42 : 1.2; z += wear * (e < 1 ? 5.4 * Math.sqrt(1 - e * e) + 0.6 : 0) + wear * 2.6 * Math.exp(-Math.pow((s - 1) / 0.1, 2)) + wear * (dd < head && v < 32 ? 3 * (1 - dd / head) : 0); } return z; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (!i && j % 6 === 5) yield; const X = x0 + (i + 0.5) / K - DIAL[0], Y = y0 + (j + 0.5) / K - DIAL[1]; if (Math.abs(X) > 251.6) continue; const a = Math.acos(X / 251.6), top = Math.sin(a) * 251.6 * SQ, v = (Y - top) / UP; if (v < -3 || v > high + 1) continue; const u = a * 252, e = 0.55, z = relief(u, v), zu = (relief(u + e, v) - relief(u - e, v)) / (2 * e), zv = (relief(u, v + e) - relief(u, v - e)) / (2 * e), l = 1 / Math.sqrt(1 + zu * zu + zv * zv), o = [Math.cos(a), Math.sin(a)], f = tile(u * 0.8 + 9, v * 0.8 + 70), g1 = tile(u * 0.12 + 50, v * 0.1), deep = clamp(0.38 + z * 0.13, 0.3, 1.12), damp = soft(g1, 0.05, 0.25) * 0.3; let col = C.dial.rim.map((q) => q * (0.94 + f * 0.9) * (1 - damp)); const li = soft(tile(u * 0.35 + 120, v * 0.45) + f * 0.5, 0.2, 0.3) * soft(z, 1, 4); col = lerp3(col, C.dial.rimLichen, li * 0.7); out.push((j * w + i) * 4, (o[0] + zu * o[1]) * l, (o[1] - zu * o[0]) * l, zv * l, deep, col[0], col[1], col[2], clamp((high - v) * UP * K + 0.5), a); }
  return (moulding = { at: PX, x0, y0, w, h, px: new Float32Array(out) });
}
/** The dial in the light of an hour: its side, its face, and once more its face with the hours in gold. */
function* dialStone(S, t) {
  const { L, sun, sky, P } = lampOf(S, t), K = PX / 700, R = yield* rim_(), img = new ImageData(R.w, R.h), d = img.data, p = R.px;
  for (let i = 0; i < p.length; i += 10) { const nx = p[i + 1], ny = p[i + 2], nz = p[i + 3], ao = p[i + 4], lam = Math.max(0, nx * L[0] + ny * L[1] + nz * Math.max(L[2], 0.12)) * 1.15, amb = (0.72 + 0.66 * nz + 0.24 * ny) * ao, turf = Math.max(0, -nz) * 0.1 + 0.05, k = p[i]; d[k] = p[i + 5] * (sun[0] * (lam * ao + turf * 0.9) + sky[0] * amb); d[k + 1] = p[i + 6] * (sun[1] * (lam * ao + turf) + sky[1] * amb); d[k + 2] = p[i + 7] * (sun[2] * (lam * ao + turf * 0.5) + sky[2] * amb); d[k + 3] = p[i + 8] * 255; }
  const side = sheetOf(R.w, R.h), [X0, Y0] = CROP.dial; side.getContext("2d").putImageData(img, 0, 0); yield; const M = yield* carve_();
  let leaf_; const dial = yield* onto(sheetOf(...sized(CROP.dial)), K, function* () { g.translate(-X0, -Y0); g.drawImage(side, R.x0, R.y0, R.w / K, R.h / K);
  // the pencil goes over it, with what it finds there
  seed(24); g.lineCap = "round"; for (let i = 0; i < 900; i++) { const a = rnd() * Math.PI, v = rnd() * RIM, x = DIAL[0] + Math.cos(a) * 251, y = DIAL[1] + Math.sin(a) * 102 + v, k = (clamp(Math.round((y - R.y0) * K), 0, R.h - 1) * R.w + clamp(Math.round((x - R.x0) * K), 0, R.w - 1)) * 4; if (!d[k + 3]) continue; const up = rnd() < 0.55, C = [d[k], d[k + 1], d[k + 2]], l = 2.5 + rnd() * 6, across = rnd() < 0.35; stroke(x, clamp(y, DIAL[1] + Math.sin(a) * 102 + l * 0.5, DIAL[1] + Math.sin(a) * 102 + RIM - l * 0.5), across ? Math.atan2(Math.cos(a) * 102, -Math.sin(a) * 251) : 1.57 + off(0.25), l, 0.4 + rnd() * 0.6, rgbs(up ? C.map((q) => q * 1.25 + 8) : C.map((q) => q * 0.6)), 0.3 + rnd() * 0.3, off(0.3)); } g.globalAlpha = 1;
  yield; const n = M.n, one = new ImageData(n, n), two = new ImageData(n, n), A = one.data, B = two.data, flat = Math.max(0.31, L[2]), low = Math.max(L[2], 0.16), Hv = norm([L[0], L[1] + UP, low + SQ]), gain = mix(1.5, 1, clamp((L[2] - 0.1) * 3));
  for (let e = 0, q = 0; e < n * n; e++, q += 4) { if (e % (n * 24) === 0) yield; if (!M.C[q] && !M.C[q + 1]) continue; const bx = M.BX[e], by = M.BY[e], l = 1 / Math.sqrt(1 + bx * bx + by * by), lam = Math.max(0, (-bx * L[0] - by * L[1] + low) * l), s = Math.max(0.03, flat + (lam - low) * gain) * 1.25, ao = M.AO[e], sp = Math.pow(Math.max(0, (-bx * Hv[0] - by * Hv[1] + Hv[2]) * l), 14), r = sun[0] * s + sky[0] * 1.05 * ao, v = sun[1] * s + sky[1] * 1.05 * ao, b = sun[2] * s + sky[2] * 1.05 * ao, m = (M.C[q + 3] / 255) * sp; A[q] = M.C[q] * r * 0.95 + m * sun[0] * 88; A[q + 1] = M.C[q + 1] * v * 0.95 + m * sun[1] * 74; A[q + 2] = M.C[q + 2] * b * 0.95 + m * sun[2] * 46; A[q + 3] = 255; if (M.G[q]) { const u = (M.G[q + 3] / 255) * sp; B[q] = M.G[q] * r * 0.97 + u * sun[0] * 70; B[q + 1] = M.G[q + 1] * v * 0.97 + u * sun[1] * 58; B[q + 2] = M.G[q + 2] * b * 0.97 + u * sun[2] * 34; B[q + 3] = 255; } }
  const face = sheetOf(n), gilt = sheetOf(n); face.getContext("2d").putImageData(one, 0, 0); gilt.getContext("2d").putImageData(two, 0, 0); const lay = (c) => { g.save(); g.imageSmoothingQuality = "high"; g.translate(...DIAL); g.scale(1, SQ); g.beginPath(); g.arc(0, 0, 252.4, 0, TAU); g.clip(); g.drawImage(c, -258, -258, 516, 516); g.restore(); }; lay(face);
  // light on the worn edge, and the lead that holds the blade
  seed(25);
  for (const [r, al, w] of [[251.6, 0.7, 1.1], [249.4, 0.25, 0.7]]) { const q = ring(...DIAL, r, 0, TAU, r * SQ); for (let i = 1; i < q.length; i++) { if (tile(i * 3.1, r) < -0.1) continue; const a = (i / q.length) * TAU, k = 0.45 + 0.55 * clamp(0.35 + (Math.cos(a) * L[0] + Math.sin(a) * L[1]) * 0.8); g.strokeStyle = rgbs(lerp3(P.edge, C.dial.edge, 0.3)); g.globalAlpha = al * k * (0.6 + rnd() * 0.4); g.lineWidth = w * (0.6 + rnd() * 0.7); g.beginPath(); g.moveTo(...q[i - 1]); g.lineTo(...q[i]); g.stroke(); } } g.globalAlpha = 1;
  g.save(); g.translate(...DIAL); g.scale(1, SQ); g.rotate(TURN); g.lineCap = "round"; const lead = [0, 1, 2].map((j) => C.dial.lead[j] * (sun[j] * flat + sky[j])); for (const [o, w, c, al] of [[0, 15, "#0b0a09", 0.5], [0, 12, rgbs(lead), 1], [-2.6, 3.4, rgbs(lead.map((v) => v * 1.5)), 0.7], [3.4, 2.4, rgbs(lead.map((v) => v * 0.5)), 0.7]]) { g.globalAlpha = al; g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(-5, o); g.lineTo(104, o); g.stroke(); } g.restore(); g.globalAlpha = 1;
  const [x0, y0] = CROP.gilt; leaf_ = on(sheetOf(...sized(CROP.gilt)), K, () => { g.translate(-x0, -y0); lay(gilt); }); });
  return { dial, gilt: leaf_ };
}
/** What the blade keeps the sun off: its stencil thrown along the light, with the light that comes through it. */
let thrown; function shadow(S, t) {
  const { L, sun, sky } = lampOf(S, t), q = hourAngle(t), far = 1 / Math.tan(S.height(t)), { soft: m } = stencil, K = PX / 700, [x0, y0, w, h] = CROP.gilt; if (thrown?.width !== Math.round(w * K)) thrown = sheetOf(Math.round(w * K), Math.round(h * K)); const s = Math.max(0.31, L[2]) * 1.25, c = [0, 1, 2].map((j) => clamp((sky[j] * 0.95) / (sun[j] * s + sky[j] * 1.05) + 0.02, 0.3, 0.72) * 255);
  on(thrown, K, () => { g.clearRect(0, 0, w, h); g.translate(DIAL[0] - x0, DIAL[1] - y0); g.scale(1, SQ); g.beginPath(); g.arc(0, 0, 250, 0, TAU); g.clip(); g.imageSmoothingQuality = "high"; for (const o of [-2, -0.7, 0.7, 2]) { g.save(); g.transform(BLADE[0], BLADE[1], -Math.cos(q) * far, -Math.sin(q) * far, -BLADE[1] * o, BLADE[0] * o); g.drawImage(m, -10, -148, GW / GS, GH / GS); g.restore(); }
    g.globalCompositeOperation = "source-in"; const f = g.createRadialGradient(0, 0, 60, 0, 0, 250); f.addColorStop(0, rgbs(c, 0.98)); f.addColorStop(0.6, rgbs(c, 0.9)); f.addColorStop(1, rgbs(c, 0.66)); g.fillStyle = f; g.fillRect(-260, -260, 520, 520); g.globalCompositeOperation = "source-over"; });
  g.save(); g.globalCompositeOperation = "multiply"; g.drawImage(thrown, x0, y0, w, h); g.restore();
}
/** Grass that the wind goes over in waves. */
function blades(S, P, T, list, hand = null) { const ink = S.tint.map((c) => rgbs([1, 3, 5].map((i, j) => parseInt(c.slice(i, i + 2), 16) * (P.sky[j] * 0.95 + P.sun[j] * 0.42)))); for (const [x, y, h, lean, c, w] of list) { const gust = fbm(x * 0.006 - T * 0.34, y * 0.01 + T * 0.05, 2), push = hand && hand.k > 0.01 ? (() => { const dx = x - hand.x, dy = y - h * 0.6 - hand.y, d = Math.hypot(dx, dy); return d > 90 ? 0 : hand.k * Math.exp(-d * d / 1500) * ((dx < 0 ? -1 : 1) * 0.95 + hand.vx * 0.05); })() : 0, b = clamp(lean + gust * 1.15 + Math.sin(T * 2.3 + x * 0.13) * 0.045 + push, -1.15, 1.15) * h; g.strokeStyle = ink[c % 4]; g.globalAlpha = 0.9; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + b * 0.25, y - h * 0.62, x + b, y - h * (1 - Math.abs(b / h) * 0.25)); g.stroke(); if (c > 3) { const X = x + b, Y = y - h * (1 - Math.abs(b / h) * 0.25), r = c === 4 ? 2.5 : 1.9, q = [[226, 146, 166], [244, 242, 230], [234, 196, 84]][c - 4]; g.fillStyle = rgbs(q.map((v, j) => v * (P.sky[j] * 0.95 + P.sun[j] * 0.42))); g.globalAlpha = 0.96; g.beginPath(); g.ellipse(X, Y, r, r * 0.74, b / h * 0.5, 0, TAU); g.fill(); g.fillStyle = rgbs((c === 5 ? [224, 176, 70] : q).map((v, j) => v * (c === 5 ? 1 : 0.68) * (P.sky[j] * 0.95 + P.sun[j] * 0.42))); g.beginPath(); g.ellipse(X + 0.3, Y + 0.3, r * 0.42, r * 0.3, 0, 0, TAU); g.fill(); } if (S.ears && c === 0) { g.lineWidth = w * 1.9; g.globalAlpha = 0.75; g.beginPath(); g.moveTo(x + b * 0.82, y - h * 0.87); g.lineTo(x + b, y - h * (1 - Math.abs(b / h) * 0.25)); g.stroke(); } } g.globalAlpha = 1; }
const tufts = (S, n, where, hmin, hmax) => { seed(S.seed + 9); const out = []; for (let i = 0; i < n; i++) { const [x, y] = where(); const m = 5 + Math.floor(rnd() * 8), h = mix(hmin, hmax, rnd() * rnd()); for (let j = 0; j < m; j++) out.push([x + off(5), y + off(2), h * (0.55 + rnd() * 0.6), S.wind + off(0.38), Math.floor(rnd() * 4), 0.7 + rnd() * 0.9]); } return out.sort((a, b) => a[1] - b[1]); };
/** The edges of the foot, where grass hides the join between stone and soil. */
const byFoot = (S) => () => { const e = S.foot[rnd() < 0.5 ? 0 : S.foot.length - 1], i = Math.floor(rnd() * (e.length - 1)), u = rnd(); return [mix(e[i][0], e[i + 1][0], u), mix(e[i][1], e[i + 1][1], u) + rnd() * rnd() * 110 + 4]; };

// ---- 1. a broken coast under a sky that lets little through
/** Rocks the tide goes over. */
const SKERRIES = [[-29, 205, 7, 5.5], [-38, 214, 4.5, 2.6], [-92, 430, 13, 9], [-66, 455, 7, 4], [-8.5, 152, 2.4, 2.2], [-12.5, 160, 1.5, 1.1], [-5, 169, 3.4, 3.4]];
const WRAPS = [...SKERRIES.filter(([, , R]) => R > 3), [1, 113, 9]];
/** The land across the cove, seen from above its brow: a face that drops straight, a ledge or two in it, its corners where the joints run. */
const cove = (x, z) => { const bend = Math.abs((((x + 1.5) / 7.4) % 2 + 2) % 2 - 1), zf = 45.5 + bend * 4.6 + fbm(x / 3.1, 2, 3) * 3.4, d = Math.min(z - zf, (-14.8 + fbm(z / 3, 6, 2) * 1.6 - x) * 1.7, 60 + fbm(x / 6, 9, 2) * 6 - z), top = -5.5 - (z - 46) * 0.1 - soft(-x, 24, 36) * 1.3 + fbm(x / 5.5, z / 9, 3) * 1.7; if (d >= 0) return top - Math.max(0, 0.5 - d) * 0.9; const e = -d, a = 2.3 + noise(x / 6 + 3, 4) * 3.2, w = Math.max(0, noise(x / 5 + 11, 7) * 4.2 - 1.5), first = a / 4.2, n = fbm(x / 1.5, z / 1.5, 2); return top - 0.45 - (e < first ? e * 4.2 : e < first + w ? a + (e - first) * 0.35 : a + w * 0.35 + (e - first - w) * 4.4) + n * 0.5; };
const COAST = { eye: 268, far: 6000, haze: 1500, thick: 0.95, seed: 61, wind: 0.3, sea: -34, drift: 0.05, rock: [126, 120, 110], lichen: [190, 168, 84], soil: [92, 92, 62], tint: ["#a9a473", "#6f7b4c", "#8a8f5c", "#4d5b3c"],
  foot: [[[-6, 598], [40, 604], [90, 640], [130, 672], [190, 708]], [[520, 708], [580, 664], [630, 622], [670, 610], [706, 596]]], height: (t) => (mix(36, 5, t * t) * Math.PI) / 180,
  light(t) { const k = soft(t, 0.45, 1); return { sun: lerp3([1.25, 1.17, 1.02], [1.5, 0.86, 0.44], k), sky: lerp3([0.44, 0.5, 0.55], [0.3, 0.32, 0.43], k), haze: lerp3([142, 156, 160], [96, 88, 104], k), glow: lerp3([226, 220, 196], [236, 150, 84], k), edge: lerp3([236, 232, 214], [248, 206, 160], k), cloud: lerp3([92, 106, 116], [52, 54, 74], k) }; },
  /** how far into the land a place is; the shore goes in and out at every size */
  inland(x, z) { const w = fbm(x / 420 + 4.2, z / 420 + 1.1, 3) * 620 + fbm(x / 95, z / 95 + 8, 4) * 130 + fbm(x / 22, z / 22, 3) * 20; return x - 34 - z * 0.035 + w * clamp(z / 260, 0, 1); },
  at(x, z, rough) { const q = this.inland(x, z), n = rough ? 3 : z > 480 ? 4 : 6; let h = this.sea; if (z > 145 && z < 475 && x < 2) for (const [X, Z, R, H] of SKERRIES) { if (Math.abs(z - Z) > R * 1.3) continue; const d = Math.hypot((x - X) * 0.8, z - Z) / R; if (d < 1.25) h = Math.max(h, this.sea + (1 - d * d * 0.9 + fbm(x / 4.5, z / 4.5, rough ? 2 : 4) * 0.9) * H); } if (z > 606 && z < 634 && x > -23 && x < 30) h = Math.max(h, this.sea + (19 + x * 0.2 + fbm(x / 7, 3, 3) * 9) * clamp((x + 23 + fbm(z / 5, 2, 2) * 3) / 2.4) * clamp((13 - Math.abs(z - 620)) / 4) + fbm(x / 3, z / 3, 2) * 1.5);
    if (q > -70) { const step = 0.5 + 0.5 * noise(x / 60 + 9, z / 60), cliff = 30 + 26 * noise(x / 330, z / 330 + 4) + q * 0.05; const u = clamp((q + 4) / (7 + 16 * step)), a = Math.pow(u, 0.62), ledge = a * 5 + fbm(x / 30, z / 30, 2) * 1.2, shelf = (Math.floor(ledge) + Math.pow(ledge - Math.floor(ledge), 3)) / 5; h = this.sea + cliff * mix(a, shelf, 0.55) * (u > 0 ? 1 : 0) + (u > 0 ? fbm(x / 14, z / 14, n) * 9 * (1 - u * 0.66) : 0) + ridge(x / 170, z / 170, n) * 15 * u;
      if (q < 6) { const s = noise(x / 19 + 30, z / 19) - 0.66 - clamp(-q / 70) * 0.13; if (x < -4 && z < 84) h = Math.max(h, cove(x, z)); else if (s > 0 && !(z > 92 && z < 134 && x > 27 && x < 48)) { let H = this.sea + Math.min(1, s * 11) * (9 + 30 * noise(x / 60, z / 60)) + fbm(x / 5, z / 5, 3) * 6;
        // where a piece has come away a step is left, with turf on it where it is wide; and one tooth stands almost free
        if (z > 96 && z < 122 && x > 6.2 + fbm(z / 4, 3, 2) * 2) H = Math.min(H, this.sea + 17.5 - (x - 6) * 0.5 + fbm(x / 2.5, z / 2.5, 2) * 1.6); if (z < 90 && s < 0.1 + 0.13 * noise(x / 4.3 + 3, z / 4.3) && noise(x / 8 + 4, z / 8 + 2) > 0.52) H = Math.min(H, this.sea + 13 + 15 * noise(x / 13 + 7, z / 13) + fbm(x / 2.5, z / 2.5, 2) * 1.6); if (z > 48 && z < 84 && x < 20 && x > 8) H -= 4.6 * clamp(1.2 - Math.abs(x - 14.2 - (z - 60) * 0.06 + fbm(z / 3, x / 3, 2) * 1.2) / 1.15); h = Math.max(h, H); } } }
    const r = Math.hypot(x * 1.15, z), k = soft(r, 9, 40); return k >= 1 ? Math.max(this.sea, h) : mix(-2.15 - r * 0.07 + fbm(x / 3, z / 3, 4) * 0.8, Math.max(this.sea, h), Math.pow(k, 1.5)); },
  /** how much light comes through the clouds in each direction, for the water under them */
  gaps(t) { const k = Math.round(t * 200); let o = this.open.find((q) => q.k === k); if (!o) { o = { k, at: [] }; this.open = [o, ...this.open.slice(0, 2)]; for (let i = 0; i <= 40; i++) { const u = (i * 17.5 - 350) / F; let s = 0; for (const e of [0.1, 0.17, 0.25, 0.34, 0.45]) { const v = norm([u, e, 1]), q = 1 / (v[1] + 0.13), x = v[0] * q * 1.5 + t * 1.1, y = q * 1.9; s += 1 - soft(fbm(x + fbm(x, y, 2) * 1.4, y, 4), -0.2, 0.06); } o.at.push(s / 5); } } return o.at; }, open: [],
  /** the swell comes in from far out, and turns round whatever stands in it */
  phase(x, z) { let p = z; for (const [X, Z, R] of WRAPS) { if (Math.abs(z - Z) > R * 5 || Math.abs(x - X) > R * 5) continue; const d = Math.hypot(x - X, z - Z); p = mix(p, Z + d, soft(d, R * 5, R * 1.3)); } return p * 0.16 + fbm(x / 60, z / 60, 2) * 9 + x * 0.03; },
  sky(c, r, t, { P, to, near, haze, v }) { const q = 1 / (v[1] + 0.13), x = v[0] * q * 1.5 + t * 1.1, y = q * 1.9, a = fbm(x + fbm(x, y, 2) * 1.4, y, 6), b = fbm(x + 0.1, y - 0.24, 4), cover = soft(a, -0.2, 0.06), edge = clamp((b - a) * 3.4 + 0.42), low = soft(r, 120, 262), body = lerp3(P.cloud, lerp3(P.haze, P.glow, clamp(near * 1.5)), clamp(edge * 0.62 + near * 0.28)), gap = lerp3(lerp3([128, 150, 160], P.haze, 0.3), P.glow, clamp(near * 1.9)); let C = lerp3(gap, body, cover * 0.94); C = lerp3(C, haze, low * 0.72); const disc = clamp((to - 0.99905) * 9000) * (1 - cover * 0.97) * 0.9; return lerp3(C, [255, 246, 218], clamp(disc)); },
  stuff(x, y, z, n, t, sea, { to, foam = 0 }) { if (sea) { const crest = Math.sin(this.phase(x, z)) * 0.5 + 0.5, sw = crest * crest * 0.75 + crest * 0.25, warp = fbm(x / 7, z / 11, 2) * 1.6, cell = 1 - Math.abs(2 * noise(x / 2.7 + warp, z / 4.6 + warp) - 1), fine = 1 - Math.abs(2 * noise(x / 1.2 - warp, z / 2.3) - 1), net = Math.max(soft(cell, 0.7, 0.96), soft(fine, 0.78, 0.98) * 0.6), f = soft(foam, 0.68, 1) * (0.45 + 0.5 * net) + foam * (0.1 + 0.85 * net) * soft(foam, 0.05, 0.4) + soft(fbm(x / 26 + 5, z / 9, 4), 0.16, 0.32) * (0.06 + 0.2 * net);
      // under a gap in the clouds the water shines, in pools that the swell breaks up
      const o = this.gaps(t), u = clamp((x / z) * F + 350, 0, 699.9) / 17.5, j = Math.floor(u), pool = mix(o[j], o[j + 1], u - j) * soft(fbm(x / (30 + z * 0.16) + t * 3, z / (26 + z * 0.3), 3), -0.1, 0.2) * soft(z, 110, 420) * (0.55 + 0.45 * crest), a = lerp3([38, 61, 69], [84, 109, 108], sw * 0.5 + fbm(x / 130, z / 40, 3) * 0.5 + 0.06); return lerp3(lerp3(lerp3(a, [156, 178, 176], clamp(pool) * 0.62), [190, 196, 184], Math.pow(to, 14) * 0.85), [216, 222, 212], clamp(f)); }
    // the cliffs are laid down in beds, tilted a little, some hard and some soft, and split from top to bottom
    const tilt = y + x * 0.07 + fbm(x / 40, z / 40, 3) * 7, thin = z < 160 ? 0.84 + 0.34 * hash(Math.floor(tilt / 0.58 + noise(x / 3, 8) * 0.8), 11) : 1, bed = Math.floor(tilt / 2.6), in_ = tilt / 2.6 - bed, hard = hash(bed, 7), face = 1 - soft(n[1], 0.5, 0.8), joint = Math.abs(fbm((x + z * 0.8) / 7.5 + hard * 0.3, y / 60, 3)), split = (1 - soft(joint, 0.004, 0.03)) * (0.4 + 0.6 * hash(bed, 31)), rel = mix(0.8, 1.32, hard) * (1 - 0.5 * soft(in_, 0.16, 0) * face) * (1 + 0.35 * soft(in_, 0.8, 1) * face) * (1 - 0.55 * split * face), bare = lerp3([112, 104, 95], [158, 140, 116], clamp(hard * 0.5 + noise(x / 4, y / 2) * 0.5)).map((v) => v * mix(1, rel, clamp(1.2 - z / 1800)) * thin), stain = soft(fbm((x + z) / 9, y / 30, 3), 0.08, 0.24) * 0.4, wet = soft(y, this.sea + 7, this.sea + 1.5), g1 = lerp3([92, 98, 58], [134, 122, 76], clamp(fbm(x / 18, z / 18, 4) * 2.4 + 0.5)), k = soft(n[1], 0.66, 0.88) * soft(y, this.sea + 12, this.sea + 24); return lerp3(lerp3(lerp3(bare, [176, 156, 92], stain * face * 0.5), [42, 44, 46], wet * 0.75), g1, k); },
  /** the arch off the headland: where it is open, the sea behind it is seen */
  pierce({ D, Y, NX, NY, NZ, M }) { const arch = (c) => 283.5 + Math.pow(Math.abs(c - 343.5) / 7.5, 2.6) * 15 + fbm(c / 2.4, 5, 2) * 2.4; for (let c = 334; c < 353; c++) for (let r = Math.ceil(arch(c)); r < 300; r++) { const i = r * N + c, j = r * N + 312; if (!M[j] || D[i] < 500) continue; D[i] = D[j]; Y[i] = Y[j]; NX[i] = NZ[i] = 0; NY[i] = 1; M[i] = 1; } },
  /** the meadow before the brow: tufts of every length, flowers in companies, and a way that feet have made to the stone */
  things(t, { G, P, at }) { seed(97); g.lineCap = "round"; const near = (x, y) => { const i = clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699); return G.D[i] > 0 && G.D[i] < 30 && G.D[clamp(Math.round(y) - 4, 0, 699) * N + clamp(Math.round(x), 0, 699)] < 30 && !!G.D[clamp(Math.round(y) - 4, 0, 699) * N + clamp(Math.round(x), 0, 699)]; }, L_ = P.sky.map((v, j) => v * 0.9 + P.sun[j] * 0.46), lit = (c, k = 1) => rgbs(c.map((v, j) => v * L_[j] * k));
    const way = thru([[706, 530], [668, 506], [628, 492], [596, 481], [566, 470]]); for (let i = 0; i < 620; i++) { const k = rnd(), j = clamp(Math.floor(k * way.length), 1, way.length - 1), [x, y] = way[j], a = Math.atan2(y - way[j - 1][1], x - way[j - 1][0]), w = mix(13, 5, k), o = off(1) * Math.abs(off(1)) * w, X = x + off(3), Y = y + o * 0.8; if (!near(X, Y)) continue; const bare = Math.abs(o) < w * 0.42 && rnd() < 0.62 && tile(X * 0.9, Y * 2) > -0.1; stroke(X, Y, a + off(0.25), 4 + rnd() * 9, 0.6 + rnd() * 0.9, bare ? lit([146, 130, 90], 0.75 + rnd() * 0.4) : rgbs(at(X, Y).map(((k_) => (v) => v * k_ + 4)(rnd() < 0.5 ? 1.22 : 0.72))), bare ? 0.3 : 0.55, off(0.2)); }
    for (let i = 0; i < 620; i++) { const x = rnd() * 700, y = 412 + Math.sqrt(i / 620) * 190; if (!near(x, y) || tile(x * 0.5 + 70, y * 1.1) < -0.05) continue; const C = at(x, y), big = mix(3.4, 19, clamp((y - 415) / 150)) * (0.4 + rnd() * rnd() * 1.1), n = 8 + Math.floor(rnd() * 8); g.fillStyle = rgbs(C.map((v) => v * 0.6)); g.globalAlpha = 0.3; g.beginPath(); g.ellipse(x, y, big * 0.55, big * 0.14, 0, 0, TAU); g.fill(); for (let j = 0; j < n; j++) { const h = big * (0.5 + rnd() * 0.6), o = h * (0.28 + off(0.55)), X = x + off(big * 0.3); g.strokeStyle = rgbs(C.map((v) => v * (j < n * 0.3 ? 0.68 : j < n * 0.6 ? 1.02 : 1.34) + 3)); g.globalAlpha = 0.72; g.lineWidth = 0.45 + big * 0.03; g.beginPath(); g.moveTo(X, y); g.quadraticCurveTo(X + o * 0.25, y - h * 0.6, X + o, y - h); g.stroke(); } }
    for (let i = 0; i < 620; i++) { const x = rnd() * 700, y = 416 + rnd() * 180, v = tile(x * 0.36 + 10, y * 0.9 + 33); if (!near(x, y) || v < 0.09) continue; const r = mix(0.5, 1.5, clamp((y - 418) / 140)) * (0.7 + rnd() * 0.5), kind = tile(x * 0.16 + 150, y * 0.3) > 0.02 ? 0 : rnd() < 0.62 ? 1 : 2, c = [[232, 152, 172], [246, 244, 232], [236, 200, 84]][kind]; g.strokeStyle = rgbs(at(x, y).map((q) => q * 0.55)); g.globalAlpha = 0.6; g.lineWidth = 0.45; g.beginPath(); g.moveTo(x, y + r * 2.6); g.lineTo(x + 0.2, y); g.stroke(); fill(ring(x, y, r, 0, TAU, r * 0.72), lit(c, 0.94), 0.95); if (r > 0.9) { fill(ring(x + r * 0.15, y + r * 0.2, r * 0.36, 0, TAU, r * 0.28), kind === 1 ? lit([226, 178, 70]) : lit(c, 0.66), 0.9); } } g.globalAlpha = 1; },
  /** lines in the faces: the beds, the splits between them, and grass that hangs over the brow */
  *carve(t, { G, P, at }) { seed(71); g.lineCap = g.lineJoin = "round"; const rock = (i) => G.D[i] && !G.M[i] && G.NY[i] < 0.66 && G.D[i] > 30 && G.D[i] < 1100;
    for (let s = 0; s < 1500; s++) { if (s % 100 === 99) yield; let x = rnd() * 700, y = 190 + rnd() * 250, i = Math.round(y) * N + Math.min(699, Math.round(x)); if (!rock(i)) continue; const z = G.D[i], p = [[x, y]], big = clamp(260 / z, 0.3, 1.6), n = 3 + rnd() * 9 * big; for (let k = 0; k < n; k++) { const a = bedding(G, x, y); x += Math.cos(a) * 4; y += Math.sin(a) * 4 + off(0.5); const j = clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699); if (!rock(j) || !same(G, i, x, y)) break; p.push([x, y]); } if (p.length < 3) continue; const C = at(...p[1]), dark = rnd() < 0.62; g.strokeStyle = rgbs(dark ? C.map((v) => v * 0.42) : lerp3(C, P.edge, 0.42)); g.globalAlpha = (dark ? 0.7 : 0.42) * Math.exp(-z / 1300); g.lineWidth = (0.5 + rnd() * 0.8) * clamp(big, 0.6, 1.3); g.beginPath(); p.forEach(([a, b], k) => (k ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); }
    for (let s = 0; s < 300; s++) { if (s % 50 === 49) yield; let x = rnd() * 700, y = 190 + rnd() * 220, i = Math.round(y) * N + Math.min(699, Math.round(x)); if (!rock(i)) continue; const z = G.D[i], p = [[x, y]], big = clamp(260 / z, 0.3, 1.8); let lean = off(0.22); for (let k = 0; k < 4 + rnd() * 16 * big; k++) { if (rnd() < 0.16) { lean = off(0.3); x += off(2.2) * big; } x += lean * 3; y += 2.2 + rnd() * 3; const j = clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699); if (!rock(j) || !same(G, i, x, y)) break; p.push([x, y]); } if (p.length < 4) continue; const C = at(...p[2]); for (const [o, c, al, w] of [[0, C.map((v) => v * 0.34), 0.62, 0.9], [1.1, lerp3(C, P.edge, 0.4), 0.35, 0.6]]) { g.strokeStyle = rgbs(c); g.globalAlpha = al * Math.exp(-z / 1300); g.lineWidth = w * (0.6 + rnd() * 0.5) * clamp(big, 0.6, 1.3); g.beginPath(); p.forEach(([a, b], k) => (k ? g.lineTo(a + o, b) : g.moveTo(a + o, b))); g.stroke(); } }
    // the near faces once more, finer
    yield; for (let r = 290; r < 450; r += 3) for (let c = 0; c < 700; c += 4.5) { if (c === 0 && r % 5 === 0) yield; const x = c + off(2.2), y = r + off(1.5), i = clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699); if (!rock(i) || G.D[i] > 130 || rnd() < 0.3) continue; const C = at(x, y), up = rnd() < 0.5, l = 3 + rnd() * 9, a = rnd() < 0.78 ? bedding(G, x, y) + off(0.1) : 1.57 + off(0.3); if (!same(G, i, x - Math.cos(a) * l * 0.5, y - Math.sin(a) * l * 0.5) || !same(G, i, x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5)) continue; stroke(x, y, a, l, 0.35 + rnd() * 0.5, rgbs(up ? C.map((v) => v * 1.3 + 12) : C.map((v) => v * 0.55)), 0.35 + rnd() * 0.35, off(0.15)); }
    // turf: it ends at the brow in a fringe that hangs over, with its shadow on the rock
    for (let x = 0; x < 700; x += 1.5) for (let r = 250, was = 0; r < 440; r++) { const i = r * N + Math.min(699, Math.round(x)), z = G.D[i], now = z > 30 && z < 232 && !G.M[i] ? (G.NY[i] > 0.7 ? 1 : G.NY[i] < 0.56 ? 2 : was) : 0; if (was === 1 && now === 2 && G.Y[i] > this.sea + 16 && !G.M[i - 3 * N] && G.D[i - 3 * N] && G.NY[i - 2 * N] > 0.56) { const big = clamp(170 / z, 0.5, 3) * clamp(0.75 + tile(x * 2.1, r * 0.4) * 2.2, 0.25, 1.5), C = at(x, r - 2), D_ = at(x, r + 2); g.strokeStyle = rgbs(D_.map((v) => v * 0.45)); g.globalAlpha = 0.45; g.lineWidth = 1.1; g.beginPath(); g.moveTo(x - 1, r + big * 0.9); g.lineTo(x + 1.4, r + big * 0.9 + off(0.5)); g.stroke(); for (let j = 0; j < 3; j++) { const l = big * (0.5 + rnd() * 1.3), o = big * (0.35 + off(0.7)); g.strokeStyle = rgbs(C.map((v) => v * (0.62 + j * 0.34) + j * 4)); g.globalAlpha = 0.8; g.lineWidth = 0.45 + rnd() * 0.45; g.beginPath(); g.moveTo(x + off(1), r - big * 0.5); g.quadraticCurveTo(x + o * 0.3, r - big * 0.1, x + o, r + l); g.stroke(); } } was = now; }
    yield; for (const p of outlines(this)) for (const [x, y, z] of p) { if (z < 45 || z > 420) continue; const i = clamp(Math.round(y) + 2, 0, 699) * N + clamp(Math.round(x), 0, 699); if (G.NY[i] < 0.7 || G.M[i]) continue; const C = at(x, y + 3), thick = tile(x * 1.9, z) + 0.12; if (thick < 0) continue; for (let j = 0; j < 3; j++) { const h = clamp(300 / z, 0.9, 4.6) * (0.5 + rnd() * 0.7) * (0.7 + thick * 1.6), o = h * (0.35 + off(0.5)), X = x + off(1.2); g.strokeStyle = rgbs(j ? C.map((v) => v * 1.18 + 8) : C.map((v) => v * 0.62)); g.globalAlpha = 0.7; g.lineWidth = 0.55; g.beginPath(); g.moveTo(X, y + 1.5); g.quadraticCurveTo(X + o * 0.3, y - h * 0.5, X + o, y - h); g.stroke(); } }
    // what the birds leave on the ledges, and pinks where the turf is thin
    const P_ = P.sky.map((v, j) => v * 0.95 + P.sun[j] * 0.3); for (const [X, Y, w, n] of [[350, 320, 5, 7], [371, 319, 5, 8], [453, 296, 7, 9], [466, 312, 5, 5], [508, 297, 9, 7], [262, 350, 6, 9], [276, 353, 5, 6], [168, 356, 8, 7], [60, 352, 9, 5], [222, 301, 5, 4]]) for (let k = 0; k < n; k++) { const x = X + off(w), i0 = clamp(Math.round(x), 0, 699); let y = Y + off(3); for (let t_ = 0; t_ < 14 && !(G.NY[Math.round(y) * N + i0] < 0.66 && !G.M[Math.round(y) * N + i0]); t_++) y++; if (G.M[Math.round(y) * N + i0]) continue; const C = at(x, y + 2), l = clamp(300 / G.D[Math.round(y) * N + i0], 1.5, 6), pale = rgbs(lerp3(C, C.map((v) => v * 2.1 + 40), 0.8)); for (let t_ = 0; t_ < 3; t_++) { g.strokeStyle = pale; g.globalAlpha = 0.25 + rnd() * 0.4; g.lineWidth = 0.35 + rnd() * 0.6; const u = x + off(1.3), v = y + rnd() * 1.5; g.beginPath(); g.moveTo(u, v); g.quadraticCurveTo(u + off(0.5), v + l * 0.4, u + off(0.7), v + l * (0.2 + rnd() * rnd() * 1.3)); g.stroke(); } }
    for (const [X, Y, w, h, n] of [[578, 306, 15, 7, 26], [596, 312, 8, 5, 14], [70, 342, 26, 3, 26], [120, 338, 14, 2, 12], [392, 296, 12, 2, 9], [30, 398, 18, 7, 16], [205, 372, 8, 3, 8]]) for (let k = 0; k < n; k++) { const x = X + off(w), y = Y + off(h), i = clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699); if (!G.D[i] || G.M[i] || G.NY[i] < 0.6) continue; const r = clamp(55 / G.D[i], 0.35, 1.05) * (0.7 + rnd() * 0.5); fill(ring(x, y, r, 0, TAU, r * 0.8), rgbs(mul([222, 140, 158], P_.map((v) => v * (0.85 + rnd() * 0.4)))), 0.9); }
    // a cave the sea has made, at the foot of the far cliff
    { const C = at(606, 328), arc = (o) => thru([[606 + o * 1.5, 347], [608 + o * 1.4, 341.5], [611.5 + o, 336.5 + o * 0.6], [615 + o * 0.5, 331.5 + o], [619 + o * 0.2, 330 + o * 1.1], [622.5, 332.8 + o], [627 - o, 334 + o], [629.5 - o * 1.3, 339], [632 - o * 1.5, 347]]); g.save(); g.beginPath(); g.rect(600, 320, 40, 25.6); g.clip(); for (const [o, k, al] of [[0, 0.72, 0.6], [1.3, 0.58, 0.7], [2.6, 0.46, 0.75], [4, 0.36, 0.7]]) fill(arc(o), rgbs(C.map((v) => v * k)), al); path(arc(0)); g.clip(); for (let k = 0; k < 46; k++) { const y = 330 + rnd() * 16; stroke(607 + rnd() * 24, y, rnd() < 0.55 ? -0.25 + off(0.15) : 1.4 + off(0.3), 2 + rnd() * 5, 0.4 + rnd() * 0.4, rgbs(C.map(((k_) => (v) => v * k_)(rnd() < 0.4 ? 0.95 : 0.3))), 0.45); } g.restore();
      // a slab that came down from its roof
      const m = broken([[624, 346.5], [625.5, 340.5], [629, 338.5], [634, 343], [635.5, 346.5]], 1.4); fill(m, rgbs(C.map((v) => v * 0.8))); g.lineWidth = 0.6; g.strokeStyle = rgbs(lerp3(C, P.edge, 0.35)); g.globalAlpha = 0.5; g.beginPath(); m.slice(0, -2).forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
    g.globalAlpha = 1; },
  /** the swell: where water shows, a stroke that rises and goes with it */
live(t, T, P) { const G = this.ground; if (!this.swell) { seed(5); this.swell = []; this.surf = []; const wet = (x, y) => G.M[clamp(Math.round(y), 0, 699) * N + clamp(Math.round(x), 0, 699)], ph = (x, y) => { const z = (-this.sea * F) / Math.max(0.5, y - this.eye); return this.phase(((x - 350) / F) * z, z); };
      for (let i = 0; i < 30000; i++) { const far = i < 12000, x = rnd() * 700, y = 269 + Math.pow(rnd(), 1.25) * 190, j = Math.round(y) * N + Math.min(699, Math.round(x)); if (!G.M[j]) continue; const z = G.D[j], X = ((x - 350) / F) * z, foam = G.foam[j], r = rnd(); if (far ? this.swell.length > 1500 : foam < 0.1 || this.surf.length > 1500) continue;
        // along a crest: how steep it runs here on the picture
        const dx = (ph(x + 2, y) - ph(x - 2, y)) / 4, dy = ph(x, y + 0.5) - ph(x, y - 0.5), lean = z > 700 ? 0 : clamp(-dx / (Math.abs(dy) < 0.004 ? 0.004 * (Math.sign(dy) || 1) : dy), -0.17, 0.17); let l = far ? 6 + (r * r * 1500) / (z + 22) : 2.2 + r * rnd() * clamp(2600 / z, 2, 15); while (l > 2 && !(wet(x - l * 0.55, y - lean * l * 0.55) && wet(x + l * 0.55, y + lean * l * 0.55) && wet(x, y - 1.5))) l *= 0.6; if (l <= 2) continue; (far ? this.swell : this.surf).push([x, y, z, X, l, r, ph(x, y), lean, foam]); } }
    const L = sunDir(this, t), o = this.gaps(t), pale = rgbs(lerp3(P.edge, P.glow, 0.5)), deep = rgbs([20, 36, 44]), white = rgbs(lerp3([236, 240, 230], P.glow, 0.22));
    // strokes of nearly the same weight go down together
    const lots = (this.lots ??= { pale: Array.from({ length: 30 }, () => []), deep: Array.from({ length: 30 }, () => []), white: Array.from({ length: 30 }, () => []) }), put = (k, a, w, ...p) => { if (a < 0.03) return; lots[k][clamp(Math.round(a * 9), 1, 10) * 3 - 3 + clamp(Math.round((w - 0.5) / 0.6), 0, 2)].push(p); };
    for (const [x, y, z, , l, r, ph, lean] of this.swell) { const a = ph + T * 0.62, s = Math.sin(a), up = Math.pow(s * 0.5 + 0.5, 2.5), az = (x - 350) / F, away = Math.exp(-Math.pow((az - L[0] / Math.max(0.15, L[2])) * 2.1, 2)), low = s < -0.55 && z < 420, lit = o[Math.min(40, Math.round(x / 17.5))], yy = y + Math.cos(a) * Math.min(2.6, 130 / z), d = lean * l * 0.5; put(low ? "deep" : "pale", low ? (-s - 0.55) * 0.7 : 0.05 + up * (0.14 + 0.5 * away + 0.34 * lit * soft(z, 120, 400)), 0.6 + Math.min(1.3, 50 / z), x - l / 2, yy - d, x + (r - 0.5) * l * 0.5, yy + (r - 0.62) * Math.min(3.4, 190 / z), x + l / 2, yy + d + (((r * 7) % 1) - 0.5) * 1.2); }
    // it runs up to the rock, breaks, and draws back in lace
    for (const [x, y, z, , l, r, ph, lean, foam] of this.surf) { const s = T * 0.55 + ph * 0.5 + r * 0.9, front = 0.28 + 0.78 * (Math.sin(s) * 0.5 + 0.5), A = 0.85 * Math.exp(-Math.pow((foam - front) / 0.2, 2)) + foam * 0.16; if (A < 0.06) continue; const yy = y - Math.max(0, Math.sin(s)) * foam * Math.min(2.4, 220 / z) * r, d = lean * l * 0.5; put("white", A * (0.62 + ((r * 13) % 1) * 0.38), 0.4 + Math.min(1, 100 / z) * ((r * 5) % 1) * 0.85, x - l / 2, yy - d + 0.4, x + (r - 0.5) * l * 0.5, yy - (((r * 3) % 1) - 0.42) * Math.min(2.4, l * 0.26), x + l / 2, yy + d + (((r * 9) % 1) - 0.5) * 1.2); }
    for (const [k, c] of [["deep", deep], ["pale", pale], ["white", white]]) { g.strokeStyle = c; lots[k].forEach((q, i) => { if (!q.length) return; g.globalAlpha = Math.min(0.95, (Math.floor(i / 3) + 1) / 9); g.lineWidth = 0.6 + (i % 3) * 0.55; g.beginPath(); for (const [a, b, u, v, m, n] of q) { g.moveTo(a, b); g.quadraticCurveTo(u, v, m, n); } g.stroke(); q.length = 0; }); }
    // spray, when a wave meets the rocks out there
    g.strokeStyle = white; for (const [X, Z, R] of SKERRIES) { if (R < 4.2) continue; const k = F / Z, x = 350 + X * k, y = this.eye - this.sea * k; for (let e = 0; e < 2; e++) { const c = T / 6.4 + X * 0.13 + e * 0.5, n = Math.floor(c), u = (c - n) * 3.2; if (u > 1 || hash(n, e + 3) < 0.35) continue; seed(n * 7 + e); const at = x + off(R * k * 0.55), wide = R * k * 0.34; for (let i = 0; i < 34; i++) { const side = off(1), vx = side * 0.34 + 0.18, h = (0.3 + rnd() * rnd()) * (1 - side * side * 0.7) * R * k * 1.25, v = clamp((u - rnd() * 0.32) / 0.68), px = at + side * wide * (0.6 + rnd() * 0.8) + vx * v * R * k, py = y - R * k * 0.3 - off(R * k * 0.1) - h * 4 * v * (1 - v) * 0.8, al = (v <= 0 ? 0 : 0.75) * (1 - v) * (0.35 + rnd() * 0.65); if (al < 0.03) { rnd(); continue; } g.globalAlpha = al; g.lineWidth = 0.35 + rnd() * 0.7; g.beginPath(); g.moveTo(px, py); g.lineTo(px - vx * 1.8, py + (1 - 2 * v) * 1.5 + 0.2); g.stroke(); } } }
    g.globalAlpha = 1; } };
/** A herring gull, in profile when it sits; in the air its wings bend at the wrist. */
function gull(b, T, P) {
  const day = P.sky.map((v, j) => v * 0.72 + P.sun[j] * 0.46), grey = (day[0] + day[1] + day[2]) / 3, lit = (c, k = 1) => rgbs(c.map((v, j) => v * k * mix(day[j], grey, 0.55))), white = lit([250, 250, 242]), shade = lit([176, 184, 190]), mantle = lit([138, 148, 158]), ink = "#23282d"; g.save(); g.translate(b.x, b.y); g.lineCap = g.lineJoin = "round"; const shape = (c, a, ...q) => { g.fillStyle = c; g.globalAlpha = a; g.beginPath(); g.moveTo(...q[0]); for (let i = 1; i < q.length; i++) q[i].length === 2 ? g.lineTo(...q[i]) : g.quadraticCurveTo(...q[i]); g.closePath(); g.fill(); };
  if (b.sit) { const d = b.i % 3 === 1 ? -1 : 1, s = b.s * 0.98, nod = Math.sin(T * 0.7 + b.i * 2.3) > 0.9 ? 0.5 : 0; g.scale(d * s, s); g.globalAlpha = 0.9; g.strokeStyle = lit([196, 140, 120]); g.lineWidth = 0.35; g.beginPath(); g.moveTo(0.2, -0.9); g.lineTo(0.2, 0.9); g.moveTo(0.9, -0.9); g.lineTo(0.9, 0.9); g.stroke();
    shape(white, 1, [-3.6, -1.5], [-1.4, 0.1, 1.1, -0.5], [3.1, -1.2, 2.9, -3.1], [3, -4.3, 2.2, -4.5], [1.2, -4.5, 1.1, -3.5], [0.4, -2.9, -1, -2.6], [-3, -2, -4.2, -1.7]); shape(shade, 0.55, [-2.6, -1.1], [-0.6, 0, 1.3, -0.6], [0.2, -0.9, -2.6, -1.1]); shape(mantle, 1, [0.9, -3.1], [1.3, -1.6, -1, -1.2], [-3, -1.1, -4.6, -1.5], [-2, -2.5, 0.9, -3.1]); g.strokeStyle = ink; g.globalAlpha = 0.9; g.lineWidth = 0.55; g.beginPath(); g.moveTo(-2.9, -1.35); g.lineTo(-5.1, -1.35); g.stroke(); g.fillStyle = ink; g.fillRect(2.05, -4 + nod * 0.3, 0.32, 0.32); g.strokeStyle = lit([236, 176, 70]); g.lineWidth = 0.5; g.beginPath(); g.moveTo(2.9, -3.75 + nod * 0.4); g.lineTo(4, -3.55 + nod); g.stroke(); g.restore(); return; }
  const climb = !b.far && b.up > 5, beat = Math.sin(T * (climb ? 13 : 6.2) + b.i) * (climb || Math.sin(T * 0.45 + b.i * 2) > 0.45 ? 1 : 0.1), d = b.vx < -0.005 ? -1 : 1, s = b.s * (b.far ? 1 : 1.12), L = 8.4; g.rotate(clamp(b.vx * 0.9, -0.2, 0.2) + Math.sin(T * 0.3 + b.i) * 0.07); g.scale(d * s, s); const al = b.far ? 0.85 : 1, u = 0.3 + beat * 0.85, v = Math.cos(T * (climb ? 13 : 6.2) + b.i) * (Math.abs(beat) > 0.15 ? 0.25 : 0);
  // the far wing, the body, the near wing
  const wing = (e, c, dark) => { const wx = e * L * 0.46, wy = -L * (0.16 + u * 0.3), tx = e * L * (1.12 - Math.abs(u) * 0.14), ty = -L * (u * 0.62 - v), back = 1.5; shape(c, al, [e * 0.5, -0.5], [wx * 0.5, wy * 0.9 - 0.5, wx, wy - 0.25], [(wx + tx) / 2, (wy + ty) / 2 - 0.9, tx, ty], [mix(wx, tx, 0.62), mix(wy, ty, 0.5) + 1, wx * 0.96, wy + back], [wx * 0.5, wy * 0.5 + back * 0.9, e * 0.4, 0.75]); shape(dark, al * 0.95, [mix(wx, tx, 0.62), mix(wy, ty, 0.62) - 0.5], [(mix(wx, tx, 0.62) + tx) / 2, mix(wy, ty, 0.8) - 0.55, tx, ty], [mix(wx, tx, 0.82), mix(wy, ty, 0.78) + 0.5, mix(wx, tx, 0.66), mix(wy, ty, 0.6) + 0.55]); };
  wing(-1, shade, ink); shape(white, al, [-3.5, 0.35], [-3.3, -0.35, -1.6, -0.5], [0.8, -1.15, 2.6, -0.85], [3.5, -0.75, 3.6, -0.25], [2.4, 0.75, 0.2, 0.85], [-2, 0.75, -3.5, 0.35]); g.strokeStyle = lit([236, 176, 70]); g.globalAlpha = al; g.lineWidth = 0.45; g.beginPath(); g.moveTo(3.5, -0.4); g.lineTo(4.4, -0.2); g.stroke(); wing(1, white, ink); g.restore();
}
/** Birds on the cliffs and over the water. One that is come near to goes up, goes round, and sits again. */
function gulls(S, w, t, T, dt, hand) {
  const { D, M } = S.ground; if (!w.birds) { const brow = (x) => { for (let r = 150; r < 430; r++) { const i = r * N + x; if (D[i] && !M[i] && D[i] < 700 && D[i] > 30) return r; } return 0; }; w.birds = [[152, 1], [163, 1], [112, 0.95], [372, 0.9], [452, 1], [498, 0.95], [508, 0.95]].map(([x, s], i) => ({ home: [x, brow(x) - 1.5], x, y: brow(x) - 1.5, s, up: 0, a: i * 1.7, i, vx: 0, sit: true })).filter((b) => b.home[1] > 100); for (const [x, y, s, i] of [[250, 236, 0.62, 21], [292, 250, 0.5, 22], [560, 176, 0.72, 23]]) w.birds.push({ far: true, home: [x, y], x, y, s, a: i, i, vx: 1, sit: false }); }
  for (const b of w.birds) { const close = hand && hand.k > 0.3 && Math.hypot(hand.x - b.x, hand.y - b.y) < (b.sit ? 62 : 34);
    if (b.far) { const r = 34 + (b.i % 3) * 12, q = T * (0.1 + (b.i % 3) * 0.02) + b.i, e = Math.sin(T * 0.05 + b.i) * 24; const nx = b.home[0] + Math.cos(q) * r + e, ny = b.home[1] + Math.sin(q) * r * 0.24; b.vx = nx - b.x; b.x = nx; b.y = ny; }
    else { if (close) { b.up = 9 + (b.i * 2.3) % 5; b.sit = false; b.turn ??= T; } if (!b.sit) { b.up -= dt; const go = T - b.turn, rise = b.up > 0 ? soft(go, 0, 3) : 0, q = go * (0.55 + (b.i % 3) * 0.07) + b.i, tx = b.home[0] + Math.sin(q) * (52 + b.i * 5) * rise, ty = b.home[1] - rise * (46 + (b.i % 4) * 13) - Math.cos(q) * 12 * rise, k = 1 - Math.exp(-dt * 1.5); const ox = b.x; b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; b.vx = b.x - ox; if (b.up < 0 && Math.hypot(b.x - b.home[0], b.y - b.home[1]) < 1.2) { b.sit = true; b.turn = undefined; [b.x, b.y] = b.home; } } }
    gull(b, T, S.light(t)); }
  g.globalAlpha = 1;
}
/** Grass at the foot of the rock, some of it in the cracks, and flowers between it. */
function foreground(S) { const at = byFoot(S), out = tufts(S, 165, at, 9, 50); for (const e of S.foot) for (let i = 1; i < e.length; i++) for (let k = 0; k < 9; k++) { const u = rnd(), x = mix(e[i - 1][0], e[i][0], u), y = mix(e[i - 1][1], e[i][1], u) + off(5); for (let j = 0; j < 6; j++) out.push([x + off(4), y + 3 + off(2), 5 + rnd() * 15, S.wind + off(0.5), Math.floor(rnd() * 4), 0.6 + rnd() * 0.7]); } for (let i = 0; i < 34; i++) { const [x, y] = at(), c = 4 + (i < 15 ? 0 : i < 26 ? 1 : 2), X = x + off(6); out.push([X, y + 6, 11 + rnd() * 17, S.wind * 0.8 + off(0.25), c, 0.8]); } return out.sort((a, b) => a[1] - b[1]); }
/** Grass along the brow of the meadow and against the back of the rock, smaller as it is farther. */
function brow(S) {
  const { D } = S.ground, out = []; seed(83); const put = (x, y, h, n) => { for (let j = 0; j < n; j++) out.push([x + off(4), y + off(1.5), h * (0.5 + rnd() * 0.7), S.wind + off(0.4), Math.floor(rnd() * 4), 0.55 + rnd() * 0.5]); };
  for (let x = 0; x < 700; x += 5) { let r = 380; while (r < 470 && !(D[r * N + x] && D[r * N + x] < 34)) r++; if (r < 470 && fbm(x / 40, 3, 3) > -0.1) put(x + off(3), r + 3 + rnd() * 5, 5 + rnd() * 8, 4); }
  for (let i = 0; i < 120; i++) { const u = rnd(), L = rnd() < 0.5, x = L ? mix(-4, 142, u) : mix(560, 704, u), y = L ? mix(566, 470, u) : mix(474, 590, u); put(x, y + 5 + off(4) - rnd() * 5, 11 + rnd() * 17, 6); }
  return out.sort((a, b) => a[1] - b[1]);
}
/** What you point at, followed with a little delay. */
function follow(h, dt) { const k = 1 - Math.exp(-dt * 7), s = 1 - Math.exp(-dt * 3); if (h.on) { h.x += (h.tx - h.x) * k; h.y += (h.ty - h.y) * k; } h.k += ((h.on ? 1 : 0) - h.k) * s; h.px += ((h.on ? h.tx / 350 - 1 : 0) - h.px) * s; h.py += ((h.on ? h.ty / 350 - 1 : 0) - h.py) * s; h.vx *= Math.exp(-dt * 5); }

// ---- the plates: sky, land, rock and dial as they stand at every twentieth of the time. Between two of them the one goes over into the other
const STEP = 0.05, LAST = Math.round(1 / STEP);
/** The rock and the dial of a plate. Gives way now and then, so that no picture waits for it. */
function* front_(S, t) { const rock = yield* front(S, t), { dial, gilt } = yield* dialStone(S, t); yield; return { rock, dial, gilt, blade: yield* blade(S, t) }; }
/** All the layers of plate `i`; `quick` has those in front already, where it was made before. */
function* make(S, i, quick) {
  const t = i * STEP; if (!S.ground) { yield* measure(S); yield* follow_(S); }
  const back = yield* plate(S, t); yield; return { i, px: PX, back, ...(quick ? { rock: quick.rock, dial: quick.dial, gilt: quick.gilt, blade: quick.blade } : yield* front_(S, t)) };
}
function* make_(S, i) { const back = sketch(S, i * STEP); yield; return { i, px: PX, quick: true, back, ...(yield* front_(S, i * STEP)) }; }
/** Goes on with a piece of work, which has its own sheet in hand and its own dice. */
function step(job) { const was = g, d = dice; if (job.g) { g = job.g; dice = job.dice; } const n = job.go.next(); job.g = g; job.dice = dice; g = was; dice = d; return n; }
/** The meadow's shape: it moves a little more than the sea when you look around. */
function cutOut({ D }) { const y0 = 389, h = 222, c = sheetOf(N, h), x = c.getContext("2d"), m = x.createImageData(N, h); for (let i = 0; i < N * h; i++) { const z = D[i + y0 * N]; m.data[i * 4 + 3] = z && z < 34 ? 255 : 0; } x.putImageData(m, 0, 0); return c; }

/** Opens the drawing (../scene.ts). */
export function open(canvas, { calm, size }) {
  const S = COAST, X = canvas.getContext("2d"), hand = { x: 350, y: 300, k: 0, on: false, px: 0, py: 0, vx: 0, until: Infinity }, birds = {};
  let px = 0, asked = 0, t = 0, T = 4, last = NaN, drawn = -1e9, stale = true, plates = [], job = null, shown = null, ghost = null, cut = null, turn = 0, rays = null, blank = true;
  const made = { stone: null, stoneKey: "", meadow: null, meadowKey: "" }, held = { water: {}, brow: {}, grass: {} };
  const resize = (n) => { n = clamp(Math.round(n), 64, 2048); if (n === px) return; canvas.width = canvas.height = px = n; asked = performance.now(); stale = blank = true; };
  /** So many dots for the plates: twice as many as a small picture has, so that the letters and the strokes are made smaller and not thinner; above 1600 they are only made larger. */
  const fine = () => Math.min(Math.max(px, Math.min(2 * px, 800)), 1600);
  const full = (i) => plates.find((p) => p.i === i && !p.quick && p.px === PX);
  /** The two plates the time is between, and how far; or what there is that comes nearest. */
  const between = () => { const at = t / STEP, i = Math.min(Math.floor(at + 1e-6), LAST - 1), a = full(i), b = full(i + 1), m = clamp(at - i); if (a && b) return m > 0.9999 ? [b, b, 0] : [a, b, m]; const q = [...plates].sort((u, v) => Math.abs(u.i - at) - Math.abs(v.i - at) || (u.quick ? 1 : 0) - (v.quick ? 1 : 0))[0]; return [q, q, 0]; };
  /** What is to be made next: something quick when nothing is near, then the two plates of this time, and the one that comes after them. */
  const next = () => {
    const at = t / STEP, i = Math.min(Math.floor(at + 1e-6), LAST - 1), near = Math.round(at), have = (k) => plates.find((p) => p.i === k && p.px === PX);
    if (!plates.some((p) => p.px === PX && Math.abs(p.i - at) < 1.6)) return { i: near, go: make_(S, near) };
    for (const k of [near, near === i ? i + 1 : i, ...(at - i > 0.5 && i + 2 <= LAST ? [i + 2] : [])]) if (!full(k)) return { i: k, go: make(S, k, have(k)), later: k === i + 2 };
    return null;
  };
  const keep = (p) => { const at = t / STEP, i = Math.min(Math.floor(at + 1e-6), LAST - 1); plates = plates.filter((q) => q.i !== p.i || q.px !== p.px); plates.push(p); if (full(i) && full(i + 1)) plates = plates.filter((q) => !q.quick && q.px === PX && q.i >= i && q.i <= i + 2); else if (plates.length > 4) plates.sort((a, b) => Math.abs(a.i - at) - Math.abs(b.i - at)).length = 4; };
  const work = (ms) => {
    const until = performance.now() + ms, i = Math.min(Math.floor(t / STEP + 1e-6), LAST - 1);
    // what nobody waits for any more is left, but not the ground, which every plate needs
    if (job && S.ground && (job.i < i || job.i > i + 2)) job = null;
    do { if (!(job ??= next())) return; const n = step(job); if (n.done) { keep(n.value); job = null; } } while (performance.now() < until);
  };
  const whole = ([, , w, h], c) => (c?.width === sized([0, 0, w, h])[0] ? c : sheetOf(...sized([0, 0, w, h])));
  const two = (n, [a, b, m], x, y, w, h) => { g.globalAlpha = 1; g.drawImage(a[n], x, y, w, h); if (m > 0.004) { g.globalAlpha = m; g.drawImage(b[n], x, y, w, h); g.globalAlpha = 1; } };
  /** The rock with its dial: the hours gone in gold, the shadow over them, and the blade. */
  const stand = (m, key) => {
    if (made.stoneKey === key) return; made.stoneKey = key;
    made.stone = on(whole(CROP.rock, made.stone), PX / 700, () => { const [, y0, w, h] = CROP.rock; g.clearRect(0, 0, w, h); g.translate(0, -y0); two("rock", m, ...CROP.rock); two("dial", m, ...CROP.dial); if (t > 0.002) { g.save(); g.beginPath(); g.moveTo(...DIAL); g.ellipse(...DIAL, 168, 168 * SQ, 0, hourAngle(0), hourAngle(t), true); g.closePath(); g.clip(); two("gilt", m, ...CROP.gilt); g.restore(); } shadow(S, t); two("blade", m, ...CROP.blade); });
  };
  const mow = (m, key) => {
    if (made.meadowKey === key || !S.ground) return; made.meadowKey = key; cut ??= cutOut(S.ground);
    made.meadow = on(whole(CROP.meadow, made.meadow), PX / 700, () => { const [, y0, w, h] = CROP.meadow; g.clearRect(0, 0, w, h); g.save(); g.translate(0, -y0); two("back", m, ...CROP.back); g.restore(); g.globalCompositeOperation = "destination-in"; g.drawImage(cut, 0, 389 - y0); g.globalCompositeOperation = "source-over"; });
  };
  /** At rest the water and the grass are drawn on sheets of their own, each at every second picture. */
  const hold = (h, [, y0, , high], quiet, now, draw) => {
    if (!quiet) { h.c = null; return draw(); } const m = g.getTransform(), top = Math.floor(y0 * m.a + m.f); if (!h.c) { h.c = sheetOf(px, Math.ceil(high * m.a)); now = true; }
    if (now) on(h.c, 1, () => { g.clearRect(0, 0, px, h.c.height); g.setTransform(m.a, 0, 0, m.a, m.e, m.f - top); g.lineCap = "round"; draw(); }); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(h.c, 0, top); g.restore();
  };
  /** The clouds open where you point: a place of light in them, and another on the water or the land under it. */
  const opening = (P) => {
    const h = hand, x = h.x, sky = soft(h.y, 300, 210), from = sunOn(S, sunDir(S, t)), fall = clamp((x - from[0]) / Math.max(60, h.y - from[1]), -0.9, 0.9), c = P.glow.map(Math.round).join(","), far = soft(h.y, 440, 400); g.save(); g.globalCompositeOperation = "soft-light"; if (sky > 0.01) { glow(x, h.y, 150, "255,244,214", 0.95 * h.k * sky); glow(x - 20, h.y + 8, 80, "255,240,205", 0.7 * h.k * sky); } const gy = mix(h.y, 335, sky); g.save(); g.translate(x + fall * (gy - h.y) * sky, gy); g.scale(1, 0.3); glow(0, 0, 190, "255,238,198", 0.95 * h.k * far); glow(0, 0, 110, "255,238,198", 0.7 * h.k * far); g.restore(); g.restore();
    // what comes through falls away from the sun, soft, and not all of it alike
    if (sky > 0.05) { const B = (rays ??= sheetOf(140)), dx = fall; on(B, 0.2, () => { g.clearRect(0, 0, 700, 700); g.filter = "blur(1.6px)"; for (let i = 0; i < 6; i++) { const o = [-46, -27, -8, 9, 30, 52][i] + Math.sin(T * 0.11 + i * 2.1) * 5, wide = [9, 5, 12, 6, 10, 5][i], a = [0.5, 0.35, 0.95, 0.5, 0.8, 0.4][i] * (0.7 + 0.3 * Math.sin(T * 0.37 + i * 1.7)), y0 = h.y + 4 + Math.abs(o) * 0.25, y1 = 372, at = (q, y) => x + q + (dx + q * 0.0022) * (y - h.y); g.fillStyle = grad(0, y0, 0, y1, [0, `rgba(${c},0)`], [0.22, `rgba(${c},${a})`], [0.7, `rgba(${c},${a * 0.45})`], [1, `rgba(${c},0)`]); g.beginPath(); g.moveTo(at(o - wide * 0.5, y0), y0); g.lineTo(at(o + wide * 0.5, y0), y0); g.lineTo(at(o + wide * 1.25, y1), y1); g.lineTo(at(o - wide * 1.25, y1), y1); g.fill(); } g.filter = "none"; }); g.save(); g.globalCompositeOperation = "screen"; g.globalAlpha = 0.62 * h.k * sky; g.imageSmoothingQuality = "high"; g.drawImage(B, 0, 0, 700, 700); g.restore(); } g.globalAlpha = 1;
  };
  const picture = (m, dt, quiet) => {
    const h = hand, P = S.light(t), K = px / 700, lx = calm ? 0 : h.px, ly = calm ? 0 : h.py, Z = calm ? 1 : 1.022, set = (k) => g.setTransform(K * Z, 0, 0, K * Z, 350 * K * (1 - Z) + lx * k * K, 350 * K * (1 - Z) + ly * k * 0.45 * K), key = `${t} ${m[0].i}${m[0].quick} ${m[1].i}${m[1].quick} ${m[0].px}`, bent = calm ? null : h;
    stand(m, key); mow(m, key); g = X; g.imageSmoothingQuality = px < PX ? "high" : "low"; set(-6); two("back", m, ...CROP.back); g.lineCap = "round"; if (S.ground) hold(held.water, [0, 262, 700, 205], quiet, turn % 2 === 0, () => S.live(t, T, P));
    if (h.k > 0.01 && !calm) opening(P); if (S.ground) { gulls(S, birds, t, T, calm ? 0 : dt, bent); set(-3.4); g.globalAlpha = 1; g.drawImage(made.meadow, ...CROP.meadow); S.brow ??= brow(S); hold(held.brow, [0, 380, 700, 230], quiet, turn % 2, () => blades(S, P, T, S.brow, bent)); }
    set(1.6); g.globalAlpha = 1; g.drawImage(made.stone, ...CROP.rock); S.grass ??= foreground(S); g.lineCap = "round"; hold(held.grass, [0, 510, 700, 190], quiet, turn % 2, () => blades(S, P, T, S.grass, bent));
  };
  resize(size); fit(fine());
  return {
    to(p) { p = clamp(p); if (p !== t) { t = p; stale = true; } },
    size: resize,
    /** About twenty pictures a second while it is only the sea and the wind that move, more while you point at it or a new light comes in. */
    unfinished: () => PX !== fine() || !!job || !!next() || !!ghost,
    frame(now) {
      const h = hand, d = clamp(now - last || 0, 0, 100) / 1000; if (now > h.until) { h.on = false; h.until = Infinity; }
      const waits = PX !== fine(); if (waits && performance.now() - asked > 250) { fit(fine()); job = null; stale = true; }
      const pending = !!job || !!next(), aloft = birds.birds?.some((b) => b.home && !b.far && !b.sit), still = !stale && !ghost && !h.on && h.k < 0.01 && Math.abs(h.px) + Math.abs(h.py) < 0.02 && !aloft;
      if (calm && still && !pending) { last = now; return waits; }
      if (!plates.length) { const first = { go: make_(S, Math.round(t / STEP)) }; for (;;) { const n = step(first); if (n.done) { plates.push(n.value); break; } } }
      else if (pending) work(job?.later ? 7 : 20);
      if (still && now - drawn < 38) return true; last = now; if (!calm) { T += d; follow(h, d); }
      const m = between(), was = shown; shown = { a: m[0], b: m[1] };
      // a light that was not there yet comes in softly over the one that stood in for it
      if (was && !calm && !blank && (was.a !== m[0] || was.b !== m[1]) && (was.a === was.b || (was.b !== m[0] && was.a !== m[1]))) { const c = sheetOf(px); c.getContext("2d").drawImage(canvas, 0, 0); ghost = { c, a: 1 }; }
      turn++; picture(m, d, still && !calm); if (ghost) { ghost.a -= d / 0.5; if (ghost.a <= 0) ghost = null; else { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = soft(ghost.a, 0, 1); g.drawImage(ghost.c, 0, 0, px, px); g.globalAlpha = 1; } }
      stale = blank = false; drawn = now; return !calm || waits || !!job || !!next();
    },
    touch(e) {
      const h = hand; if (e.do === "move" || e.do === "down") { h.until = Infinity; h.vx = clamp(h.vx * 0.6 + (h.on ? e.x - h.tx : 0) * 0.4, -20, 20); h.tx = e.x; h.ty = e.y; if (!h.on && h.k < 0.05) { h.x = e.x; h.y = e.y; } h.on = true; }
      // a finger's touch lasts a little longer than the finger
      else if (e.kind !== "mouse") h.until = performance.now() + 1200; else if (e.do === "leave") h.on = false; return "";
    },
    close() { plates = []; job = shown = ghost = cut = rays = thrown = stencil = bronze = carved = moulding = null; Object.assign(made, { stone: null, meadow: null, stoneKey: "", meadowKey: "" }); for (const k in held) held[k].c = null; S.ground = S.lines = null; },
  };
}
