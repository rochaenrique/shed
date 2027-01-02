/**
 * The moon over the lake. Its lit part is what is left; a traveller in a boat has a night of their own. Drawn in code: no picture, no library.
 * The parts, from the back: the sky (`skyAt`), the moon (`engrave`, in `tones`), the clouds (`clouds`), the shore and the lake (`lakeBed`), the light on
 * the water (`inWater`, `ember`, `crests`), the boat (`boat`, on a sheet of its own in `aboard`), the mist and the reeds.
 */

/** Every colour a style may want to change. "#rrggbb", "r,g,b" where it is drawn with an alpha, or [r, g, b] where pixels are made of it. */
const C = {
  pencil: "#e9e4d6",
  // dark to light; what a sea and the earth's own faint light add to the light end
  moon: { dark: [11, 16, 25], light: [222, 216, 198], sea: [-15, -9, 5], earth: [-92, -40, 20], disc: "#0b1019", glow: "168,192,222", edge: "rgba(214,228,240,1)", edgeEnds: "rgba(190,210,230,0)" },
  sky: { paper: "#0a0f17", high: "#070b14", middle: "#111d2c", low: "#22323f", way: "126,146,196", way2: "176,150,170" },
  cloud: { dark: [10, 15, 23], thin: [36, 47, 58], rim: [214, 225, 234] },
  shore: { trees: "#070c12", trees2: "#0a121a", lit: "#8fb0c8", stroke: "#8fb8d8" },
  // ivory: the lit moon in the water, blue: its dark part, ember: the lantern, frost: the rest
  water: { far: "#1b2934", middle: "#0f1922", near: "#070b10", ivory: "228,222,204", blue: "138,172,204", ember: "255,188,104", frost: "178,204,224", crest: "#bcd2e4", warmCrest: "#ffc27a", mist: "158,182,202" },
  // wood: every edge of it, cold: what the moon touches, warm: what the lantern does
  boat: { wood: "#c8b48e", cold: "#9db6cc", warm: "#e7ab5c", hull: "#0b0907", hullFar: "#070605", inside: "#15100b", lantern: "#8a5a22", wick: "#fff0c0", lamp: "255,186,92", flame: "255,226,160", lampInMist: "255,196,110" },
};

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
function paper(tint) { g.fillStyle = tint; g.fillRect(0, 0, 700, 700); seed(7); for (let i = 0; i < 2600; i++) { g.globalAlpha = rnd() * 0.06; g.fillStyle = rnd() < 0.5 ? "#fff" : "#000"; g.fillRect(rnd() * 700, rnd() * 700, 1 + rnd() * 1.6, 1 + rnd() * 1.6); } g.globalAlpha = 1; }
/** A limb: a skeleton of points with a width at each, as an outline. */
function limb(pts, w) {
  const mid = thru(pts), n = mid.length, L = [], R = [];
  mid.forEach(([x, y], i) => { const a = mid[Math.max(0, i - 1)], b = mid[Math.min(n - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / (n - 1) * (w.length - 1), k = Math.min(w.length - 2, Math.floor(t)), e = t - k, r = mix(w[k], w[k + 1], e * e * (3 - 2 * e)); L.push([x - (b[1] - a[1]) / m * r, y + (b[0] - a[0]) / m * r]); R.push([x + (b[1] - a[1]) / m * r, y - (b[0] - a[0]) / m * r]); });
  return [...L, ...R.reverse()];
}

// ---- sharp on a fine screen: so many dots to a unit of the picture. What doesn't change is drawn once, with a margin of 50 all around for when you look aside
let RES = 1000 / 700, shrink = "low"; // shrink: how well a sheet is made smaller, which shows in a small picture
const sheetOf = (w, h) => new OffscreenCanvas(Math.ceil(w), Math.ceil(h));
const on = (c, draw) => { const was = g; g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.imageSmoothingQuality = shrink; g.clearRect(0, 0, c.width, c.height); draw(c); g = was; return c; };
/** A layer that stands still, from `top` to `low`. */
const layer = (top, low, draw) => on(sheetOf(800 * RES, (low - top) * RES), () => { g.scale(RES, RES); g.translate(50, -top); draw(); });
/** Where the lake's layer begins, on a whole number of dots. */
const SHORE = () => Math.floor(320 * RES) / RES - 50;
const lay = (c, top) => g.drawImage(c, -50, top, c.width / RES, c.height / RES);
// ---- at rest the slow things are drawn on sheets of their own and not anew for every picture, each in its turn
const HELD = { clouds: {}, pool: {} }; let quiet = false, turn = 0;
function held(h, [x, y, wide, high], now, draw) {
  if (!quiet) return draw(); const X = Math.floor(x * RES), Y = Math.floor(y * RES), m = g.getTransform(), k = m.a; if (!h.c) { h.c = sheetOf(wide * RES, high * RES); now = true; } else now ||= h.stale;
  if (now) { h.stale = false; on(h.c, () => { g.setTransform(RES, 0, 0, RES, (m.e / k) * RES - X, (m.f / k) * RES - Y); draw(); }); }
  g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1; g.drawImage(h.c, X / RES, Y / RES, h.c.width / RES, h.c.height / RES); g.restore();
}
const grad = (x0, y0, x1, y1, ...stops) => { const s = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([k, c]) => s.addColorStop(k, c)); return s; };
const glow = (x, y, r, c, a = 1) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${c},${a})`); s.addColorStop(0.35, `rgba(${c},${a * 0.35})`); s.addColorStop(1, `rgba(${c},0)`); g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
const soft = (v, a, b) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const seg = (...p) => p.flatMap((q, i) => { if (!i) return [q]; const o = p[i - 1], n = Math.max(2, Math.ceil(Math.hypot(q[0] - o[0], q[1] - o[1]) / 9)); return Array.from({ length: n }, (_, j) => [mix(o[0], q[0], (j + 1) / n), mix(o[1], q[1], (j + 1) / n)]); });

// ---- one table of chance for everything that is torn, worn or mottled
const LAT = Float32Array.from({ length: 65536 }, (_, n) => { let h = Math.imul(n & 255, 374761393) + Math.imul(n >> 8, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; });
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), p = (j & 255) << 8, q = ((j + 1) & 255) << 8, m = i & 255, n = (i + 1) & 255, s = LAT[p | m], t = LAT[q | m], e = s + (LAT[p | n] - s) * a; return e + (t + (LAT[q | n] - t) * a - e) * b; }
const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.27 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.15 + noise(x * 9, y * 9 + 5) * 0.08;
const unit = (x, y, z) => { const m = Math.hypot(x, y, z) || 1; return [x / m, y / m, z / m]; };

/** The moon as it hangs there: its ground, and the plate cut of it for one moment, `at`. */
const moon = { ground: null, plate: null, at: -1 };

// ---- the moon: real ground on a ball (seas, craters with their own shadows, mountains, rays), cut in lines as an old plate
// the seas where they are, and how dark: Imbrium, its bay, Serenitatis, Tranquillitatis, Crisium, Fecunditatis, Nectaris, Procellarum (3), Cognitum, Humorum, Nubium, Frigoris (3), Vaporum, the two bays in the middle, Plato, Grimaldi, and the straits between them
const SEAS = [[-0.25, -0.52, 0.3, 0.28, 0.88], [-0.4, -0.7, 0.09, 0.07, 0.8], [0.28, -0.45, 0.185, 0.175, 0.86], [0.49, -0.13, 0.25, 0.175, 1], [0.815, -0.29, 0.085, 0.13, 1], [0.755, 0.13, 0.11, 0.2, 0.84], [0.53, 0.28, 0.095, 0.095, 0.8], [-0.74, -0.27, 0.16, 0.36, 0.78], [-0.6, 0.02, 0.2, 0.2, 0.72], [-0.5, -0.25, 0.14, 0.14, 0.5], [-0.39, 0.18, 0.13, 0.09, 0.66], [-0.57, 0.41, 0.12, 0.12, 0.98], [-0.25, 0.35, 0.21, 0.17, 0.78], [-0.2, -0.85, 0.24, 0.045, 0.62], [0.12, -0.84, 0.22, 0.045, 0.66], [0.33, -0.76, 0.1, 0.05, 0.5], [0.06, -0.24, 0.09, 0.075, 0.66], [0.02, -0.03, 0.09, 0.05, 0.5], [-0.14, -0.18, 0.09, 0.06, 0.64], [-0.1, -0.785, 0.035, 0.02, 1], [-0.92, 0.09, 0.03, 0.07, 1], [0.38, -0.3, 0.075, 0.07, 0.92], [0.33, -0.1, 0.08, 0.07, 0.8], [0.67, 0.0, 0.08, 0.07, 0.86], [0.56, 0.12, 0.05, 0.1, 0.72], [-0.52, -0.42, 0.11, 0.1, 0.62], [-0.46, 0.08, 0.08, 0.07, 0.56], [-0.3, 0.24, 0.08, 0.06, 0.6], [-0.43, 0.33, 0.06, 0.05, 0.5]];
// craters that have a name: where, how large, how fresh, how flat inside
const NAMED = [[-0.14, 0.68, 0.045, 1, 0], [-0.337, -0.167, 0.046, 1, 0], [-0.61, -0.14, 0.024, 1, 0], [-0.675, -0.4, 0.021, 1, 0], [-0.128, 0.848, 0.078, 0.3, 1], [-0.03, 0.16, 0.058, 0.3, 1], [-0.055, 0.235, 0.043, 0.5, 0.6], [-0.03, 0.312, 0.036, 0.7, 0.3], [-0.1, -0.785, 0.036, 0.3, 1], [-0.06, -0.495, 0.032, 0.4, 1], [0.435, 0.2, 0.038, 0.9, 0], [0.4, 0.262, 0.037, 0.4, 0.5], [0.375, 0.335, 0.038, 0.2, 0.9], [0.86, 0.155, 0.045, 0.7, 0], [0.78, 0.425, 0.058, 0.6, 0.3], [-0.58, 0.7, 0.07, 0.2, 1], [-0.25, 0.765, 0.05, 0.3, 0.8], [-0.05, 0.765, 0.05, 0.2, 0.8], [0.075, 0.66, 0.045, 0.3, 0.7], [0.19, 0.67, 0.042, 0.3, 0.7], [0.02, 0.55, 0.046, 0.2, 0.8], [0.2, -0.7, 0.026, 0.9, 0], [0.19, -0.775, 0.031, 0.8, 0.2], [0.42, -0.53, 0.032, 0.4, 0.7], [0.5, -0.735, 0.03, 0.6, 0.4], [0.7, -0.275, 0.013, 1, 0], [0.15, -0.25, 0.016, 1, 0], [-0.2, 0.52, 0.036, 0.4, 0.5], [0.3, 0.47, 0.04, 0.2, 0.7], [-0.42, 0.55, 0.034, 0.3, 0.6]];
/** What a young crater threw out: thin bright rays of very different lengths, torn, in a table by direction and distance. */
function splash([cu, cv, r], many, reach, s) {
  const c = [cu, cv, Math.sqrt(1 - cu * cu - cv * cv)], e = unit(c[2], 0, -c[0]), f = [c[1] * e[2] - c[2] * e[1], c[2] * e[0] - c[0] * e[2], c[0] * e[1] - c[1] * e[0]], Q = 900, D = 120, R = new Float32Array(Q * D); seed(s);
  for (let k = 0, q = rnd() * TAU; k < many; k++) { q += (TAU / many) * (0.35 + rnd() * 1.3); const l = reach * (0.22 + 0.78 * Math.pow(rnd(), 1.5)), a = 0.45 + rnd() * 0.55, w0 = r * (0.16 + rnd() * 0.3), bend = off(0.05); for (let d = 1; d < D; d++) { const x = (d / D) * reach; if (x > l) break; const w = w0 * (1 + x * 1.5), half = Math.min(1.2, (w * 2.4) / Math.sin(Math.max(0.02, x))), n = Math.ceil((half / TAU) * Q), mid = ((q + bend * x) / TAU) * Q, p = a * Math.pow(1 - x / l, 0.7) * clamp(0.3 + 1.5 * (noise(x * 17 + k * 9, k * 5.3) - 0.22)); for (let i = -n; i <= n; i++) { const g1 = ((i / Q) * TAU * Math.sin(x)) / w, at = (((Math.round(mid) + i) % Q) + Q) % Q; R[d * Q + at] = Math.max(R[d * Q + at], p * Math.exp(-g1 * g1)); } } }
  const least = Math.cos(reach * 0.985); return (u, v, z) => { const dot = u * c[0] + v * c[1] + z * c[2]; if (dot < least) return 0; const d = Math.acos(dot > 1 ? 1 : dot); const q = Math.atan2(u * f[0] + v * f[1] + z * f[2], u * e[0] + v * e[1] + z * e[2]), i = Math.floor(((q + TAU) % TAU) / TAU * Q) % Q, near = d / r; return R[Math.floor((d / reach) * D) * Q + i] * (0.55 + 0.45 * soft(near, 1, 3)) + Math.exp(-near * near * 0.2) * 0.42 - Math.exp(-((near - 1.5) ** 2) * 9) * 0.16; };
}
function* moonGround(N, wide = 1) {
  const n2 = N * N, Z = new Float32Array(n2), H = new Float32Array(n2), A = new Float32Array(n2), S = new Float32Array(n2), F = new Float32Array(n2), X = new Float32Array(n2), Y = new Float32Array(n2), W = new Float32Array(n2), E = new Float32Array(n2), U = (x) => ((x + 0.5) / N) * 2 - 1;
  const seas = Float64Array.from(SEAS.flatMap(([p, q, w, h, dark]) => [p, q, 1 / w, 1 / h, dark, 0.13 / Math.min(w, h, 0.22)])), tycho = splash(NAMED[0], 21, 1.75, 5), cop = splash(NAMED[1], 15, 0.5, 11), kep = splash(NAMED[2], 11, 0.32, 3), ari = splash(NAMED[3], 9, 0.26, 8), pro = splash(NAMED[25], 7, 0.22, 4);
  for (let y = 0; y < N; y++) { if (y % 16 === 15) yield; for (let x = 0; x < N; x++) {
    const u = U(x), v = U(y), r2 = u * u + v * v, i = y * N + x; if (r2 > 1) continue; const z = (Z[i] = Math.sqrt(1 - r2));
    // the shores are torn, in some places sharp and in others lost
    const gu = u * 0.86 + v * 0.5, gv = v * 0.86 - u * 0.5, a = u + (noise(gu * 3.1 + 20, gv * 3.1 + 20) - 0.5) * 0.17, b = v + (noise(gu * 3.1 + 60, gv * 3.1 + 31) - 0.5) * 0.17, torn = fbm(gu * 7 + 50, gv * 7 + 4) - 0.5 + (fbm(gu * 27 + 9, gv * 27) - 0.5) * 0.55, wide = 0.16 + 0.5 * noise(gu * 4 + 5, gv * 4 + 88) ** 1.5; let s = 0;
    for (let k = 0; k < seas.length; k += 6) { const m = (a - seas[k]) * seas[k + 2], n = (b - seas[k + 1]) * seas[k + 3], d2 = m * m + n * n; if (d2 > 4) continue; const e = 1 - Math.sqrt(d2) + torn * seas[k + 5]; if (e > -0.06) s = Math.max(s, seas[k + 4] * (0.3 * soft(e, -0.06, 0.06) + 0.7 * soft(e, -0.06, wide + 0.14))); }
    S[i] = s; const sky = tycho(u, v, z) * 0.95 + cop(u, v, z) * 0.62 + kep(u, v, z) * 0.5 + ari(u, v, z) * 0.55 + pro(u, v, z) * 0.45, fine = fbm(u * 16 + 3, v * 16 + 9) - 0.5;
    A[i] = mix(0.84 + (fbm(gu * 5 + 31, gv * 5 + 8) - 0.5) * 0.34 + fine * 0.24, 0.4 + (fbm(gu * 4.4 + 70, gv * 5.2 + 12) - 0.5) * 0.62 + fine * 0.2, s) + clamp(sky, -0.2, 1) * mix(0.34, 0.56, s);
    H[i] = (fbm(u * 15 + 40, v * 15 + 2) - 0.5) * 0.015 * (1 - s * 0.93) - s * 0.006 + 0.0022 * s * Math.pow(1 - Math.abs(fbm(gu * 5 + 11, gv * 3.4 + 40) - 0.5) * 2.4, 7);
    // the Apennines, the Caucasus and the Alps stand around the sea of rains
    const ax = (u + 0.25) / 0.35, ay = (v + 0.52) / 0.33, rad = Math.hypot(ax, ay), dir = Math.atan2(ay, ax), arc = soft(dir, -1.35, -0.9) * (1 - soft(dir, 1.25, 1.7)); if (arc > 0 && rad > 0.8 && rad < 1.5) { const front = 1.06 + (fbm(gu * 9 + 2, gv * 9 + 30) - 0.5) * 0.36; H[i] += arc * 0.02 * soft(noise(dir * 2.6 + 3, 6), 0.3, 0.62) * Math.exp(-(((rad - front) / (rad < front ? 0.06 : 0.15)) ** 2)) * clamp(1.9 * fbm(gu * 24, gv * 24) - 0.35, 0, 1.3); }
  } }
  // craters: some with names, many small ones, close together where the ground is old, hardly any in the seas
  seed(19); const holes = NAMED.map((h) => [...h]); for (let i = 0; i < 2600; i++) { const q = rnd() * TAU, r = Math.sqrt(rnd()) * 0.985, u = Math.cos(q) * r, v = Math.sin(q) * r, old = S[clamp(Math.round(((v + 1) / 2) * N), 0, N - 1) * N + clamp(Math.round(((u + 1) / 2) * N), 0, N - 1)], keep = rnd(), size = 0.0062 * Math.pow(1 - rnd() * 0.985, -0.55); if (keep > mix(0.35 + 0.65 * soft(v, -0.3, 0.6), 0.07, soft(old, 0.1, 0.5))) continue; holes.push([u, v, Math.min(size, old > 0.3 ? 0.012 : 0.05), Math.pow(rnd(), 1.6), rnd() * rnd()]); }
  holes.sort((a, b) => b[2] - a[2]);
  for (let k = 0; k < holes.length; k++) { const [a, b, r, fresh, level] = holes[k]; if (k < 40 || k % 24 === 0) yield; if (r * N < 3.2) continue; const c = Math.sqrt(Math.max(0, 1 - a * a - b * b)), m = r * 1.95, deep = r * mix(0.13, 0.33, fresh) * (r > 0.03 ? 0.72 : 1), big = soft(r, 0.016, 0.032), x0 = Math.max(1, Math.floor(((a - m + 1) / 2) * N)), x1 = Math.min(N - 2, ((a + m + 1) / 2) * N), y0 = Math.max(1, Math.floor(((b - m + 1) / 2) * N)), y1 = Math.min(N - 2, ((b + m + 1) / 2) * N);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * N + x, z = Z[i]; if (!z) continue; const u = U(x) - a, v = U(y) - b, w = z - c, d0 = Math.sqrt(u * u + v * v + w * w) / r; if (d0 > 1.9) continue; const d = d0 * (1 + 0.16 * (noise((u / r) * 1.7 + k * 3.1, (v / r) * 1.7 + k) - 0.5) + (r > 0.02 ? 0.1 * (noise((u / r) * 5 + k, (v / r) * 5) - 0.5) : 0));
      if (d < 1) { const bowl = d * d * (0.4 + 0.6 * d), pan = soft(d, 0.5 + 0.12 * level, 0.98) + 0.07 * Math.sin(d * 34) * soft(d, 0.55, 0.7) * (1 - level); H[i] = mix(H[i], H[i] * 0.35, (1 - d) * 0.8 * fresh) - deep * (1 - mix(bowl, pan, big)) * (1 - 0.45 * level) + deep * 0.3 * d ** 8 + (big && level < 0.5 && d < 0.2 ? deep * 0.55 * (1 - d / 0.2) * big : 0); if (fresh > 0.8) A[i] += 0.1 * (1 - S[i] * 0.3) * soft(d, 0.2, 0.9); else if (level > 0.7 && big) A[i] -= 0.07 * (1 - d); }
      else H[i] += deep * 0.3 * Math.exp(-(d - 1) / 0.24) * (0.75 + 0.5 * noise((u / r) * 4, (v / r) * 4 + k)); } }
  // each point: how its ground leans, which of the plate's lines runs over it, and how it stands in the earth's own faint light
  for (let y = 1; y < N - 1; y++) { if (y % 16 === 15) yield; for (let x = 1; x < N - 1; x++) { const i = y * N + x, z = Z[i]; if (!z) continue; const u = U(x), v = U(y), rim = soft(z, 0.02, 0.2), a = clamp((H[i + 1] - H[i - 1]) * N * 0.25 * rim, -1.4, 1.4), b = clamp((H[i + N] - H[i - N]) * N * 0.25 * rim, -1.4, 1.4), k = u * a + v * b; X[i] = a - u * k; Y[i] = b - v * k; W[i] = -z * k; const f = (v * 260 + u * u * 16 + Math.sin(u * 5 + v * 3) * 1.6 + H[i] * 90) / (3.7 * wide); F[i] = Math.abs(f - Math.floor(f) - 0.5) * 2 + (noise(x * 0.35, y * 0.9) - 0.5) * 0.22; E[i] = clamp(A[i] * 0.55 + 0.2) * (0.1 + 0.9 * Math.pow(z, 0.9)) * clamp(0.82 + 0.3 * u - 0.24 * v) * clamp(1 + (X[i] * 0.55 + Y[i] * 0.35) * 0.9, 0.5, 1.5); } }
  return { N, wide, Z, A, S, F, X, Y, W, E };
}
const BRIGHT = Float32Array.from({ length: 1025 }, (_, i) => Math.pow(clamp((i / 1024) * 1.5 + 0.015), 0.72)), THICK = Float32Array.from({ length: 1301 }, (_, i) => Math.pow(i / 1000, 0.8) * 1.12);
/** The moon on a canvas of its own. `light`: where the sun stands (0 in front of it, π behind); `earth`: how much of the dark part is seen; `open`: how long you looked, which brings out a thin edge. */
function* engrave(ground, light, { earth = 0.07, open = 1, lines = 0.62 } = {}) {
  const { Z, A, S, F, X, Y, W, E } = ground, { dark: T0, light: T1, sea: T2, earth: T3 } = C.moon, N = ground.N, img = new ImageData(N, N), d = img.data, a = Math.sin(light) * 0.97, b = -Math.sin(light) * 0.24, c = Math.cos(light), calmer = open ** -0.7;
  for (let y = 1; y < N - 1; y++) { const v = ((y + 0.5) / N) * 2 - 1, half = Math.sqrt(Math.max(0, 1 - v * v)) * N * 0.5, from = Math.max(1, Math.floor(N / 2 - half)), to = Math.min(N - 2, Math.ceil(N / 2 + half)), lv = v * b;
    for (let x = from, i = y * N + from; x <= to; x++, i++) { const z = Z[i], k = i * 4, u = ((x + 0.5) / N) * 2 - 1, sun = u * a + lv + z * c, lean = (X[i] * a + Y[i] * b + W[i] * c) * (1 + 1.2 / (1 + sun * sun * 30)) * calmer; let l = (sun - lean) * open, m = 0, glow = 0, e = earth * E[i];
      if (l > 0 && sun > -0.12) { const t = sun > 0.06 ? 1 : (sun + 0.12) / 0.18; l = A[i] * BRIGHT[l >= 1 ? 1024 : (l * 1024) | 0] * (0.8 + 0.2 * z) * t * t * (3 - 2 * t); } else l = 0;
      if (l > e) { const s = l > 1.3 ? 1.3 : l, cut = (THICK[(s * 1000) | 0] - F[i]) * 3.4 + 0.5; m = s * (1 - lines) + (cut < 0 ? 0 : cut > 1 ? 1 : cut) * (0.35 + 0.65 * s) * lines; if (m > 1) m = 1; } else { const cut = (e * 2.6 + 0.25 - F[i]) * 1.6 + 0.5; m = e * (0.62 + 0.5 * (cut < 0 ? 0 : cut > 1 ? 1 : cut)); }
      glow = e > l ? 1 - l / e : 0; const s = S[i]; d[k] = T0[0] + m * (T1[0] + T2[0] * s + T3[0] * glow - T0[0]); d[k + 1] = T0[1] + m * (T1[1] + T2[1] * s + T3[1] * glow - T0[1]); d[k + 2] = T0[2] + m * (T1[2] + T2[2] * s + T3[2] * glow - T0[2]); const edge = z * z * N * 0.25; d[k + 3] = edge >= 1.2 ? 255 : edge * 212; } if (y % 108 === 107) yield; }
  return img;
}

const stars = (n, s, top = 700, a = 1) => { seed(s); for (let i = 0; i < n; i++) { const v = rnd(); g.globalAlpha = a * (0.15 + rnd() * 0.65); g.fillStyle = v < 0.2 ? "#ffdcb0" : v < 0.5 ? "#bcd3f5" : "#fff"; g.beginPath(); g.arc(rnd() * 700, rnd() * top, 0.4 + Math.pow(rnd(), 4) * 1.7, 0, TAU); g.fill(); } g.globalAlpha = 1; };

/** Work that gives way now and then, done to its end. */
const finish = (w) => { for (;;) { const n = w.next(); if (n.done) return n.value; } };

// ---- the far shore: trees of several kinds and ages, with the moon on the side that looks at it
/** A spruce: boughs that hang. Young ones are close and neat, old ones have gaps and a worn top. */
function spruce(x, y, h, c, old, lit = 0.2) {
  const n = Math.round(6 + h / 7), tilt = off(h * 0.03), sun = x < 350 ? 1 : -1, tips = [], half = (q) => { const p = []; for (let i = 1; i <= n; i++) { const u = i / n, lost = rnd() < old * 0.3, w = h * (0.02 + (0.19 - 0.05 * old) * Math.pow(u, 0.85)) * (0.7 + rnd() * 0.55) * (lost ? 0.35 : 1), yy = y - h * (1 - u * 0.95), cx = x + tilt * (1 - u); p.push([cx + q * w * 0.55, yy - h * 0.012], [cx + q * w, yy + w * 0.3 + rnd() * 1.5], [cx + q * w * 0.62, yy + w * 0.2], [cx + q * w * (0.16 + rnd() * 0.16), yy + h * 0.005]); if (q === sun) tips.push([cx + q * w * 0.25, yy - w * 0.02, cx + q * w * 0.94, yy + w * 0.27]); } return p; };
  fill([[x + tilt, y - h * (1 + 0.03 * rnd())], ...half(1), [x + 1, y + 2], [x - 1, y + 2], ...half(-1).reverse()], c); g.strokeStyle = C.shore.lit; g.lineCap = "round"; for (const [a, b, e, f] of tips) { if (rnd() < 0.3) continue; g.globalAlpha = lit * (0.4 + rnd() * 0.8); g.lineWidth = 0.4 + rnd() * 0.5; g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo(mix(a, e, 0.6), b - 0.3, e, f); g.stroke(); } g.globalAlpha = 1;
}
/** A clump of leaves, torn at the edge. */
const clump = (x, y, r, flat, c) => fill(thru(Array.from({ length: 11 }, (_, i) => { const q = (i / 11) * TAU, m = r * (0.72 + rnd() * 0.5); return [x + Math.cos(q) * m, y + Math.sin(q) * m * flat]; }), true), c);
const arcLit = (x, y, r, flat, a) => { const s = x < 350 ? -0.9 : Math.PI + 0.9; line(ring(x, y, r, s - 0.9, s + 0.7, r * flat), 0.6, C.shore.lit, a, 1); };
/** Needles in a flat tuft: small clumps close together, and a few that stick out. */
const tuft = (x, y, r, c, lit) => { for (let i = 0; i < 6; i++) { const u = (i / 5) * 2 - 1; clump(x + u * r * 0.85 + off(r * 0.1), y + off(r * 0.12) + u * u * r * 0.16, r * (0.42 - 0.16 * Math.abs(u)) * (0.8 + rnd() * 0.5), 0.62, c); } g.lineCap = "round"; for (let i = 0; i < 13; i++) { const u = rnd() * 2 - 1, a = x + u * r, b = y - r * 0.1 + u * u * r * 0.16, k = rnd() < 0.3; g.strokeStyle = k ? C.shore.lit : c; g.globalAlpha = k ? lit * 1.5 : 1; g.lineWidth = 0.5 + rnd() * 0.3; g.beginPath(); g.moveTo(a, b); g.lineTo(a + u * r * 0.2 + off(0.6), b - r * (0.24 + rnd() * 0.16)); g.stroke(); } g.globalAlpha = 1; };
/** An old pine: a bare trunk that leans, and a crown in flat clumps. */
function pine(x, y, h, c, lit = 0.2) { const b = off(h * 0.14), at = (u) => [x + b * u * u, y - h * u]; fill(limb([[x, y + 2], at(0.4), at(0.75), at(0.97)], [h * 0.02, h * 0.014, h * 0.01, 0.4]), c); for (let i = 0; i < 6; i++) { const u = 0.56 + i * 0.085, [px, py] = at(u), q = i % 2 ? 1 : -1, d = h * (0.17 - i * 0.022) * (0.5 + rnd() * 0.7), r = h * (0.115 - i * 0.009) * (0.8 + rnd() * 0.4); line(seg([px, py + 2], [px + q * d, py - r * 0.1]), 0.8, c, 1, 1); tuft(px + q * d, py - r * 0.25, r, c, lit); } }
/** A birch or an alder by the water: thin stems and a loose round crown. */
function leafy(x, y, h, c, lit = 0.2) { const b = off(h * 0.1); for (const q of [-0.1, 0.08]) fill(limb([[x + q * 12, y + 2], [x + q * h * 0.5, y - h * 0.4], [x + b + q * h, y - h * 0.8]], [h * 0.016 + 0.4, 0.8, 0.3]), c); for (let i = 0; i < 46; i++) { const q = rnd() * TAU, m = Math.sqrt(rnd()), px = x + b * 0.7 + Math.cos(q) * m * h * 0.25, py = y - h * 0.64 + Math.sin(q) * m * h * 0.34 + Math.abs(Math.cos(q)) * m * h * 0.06; clump(px, py, h * (0.025 + rnd() * 0.05), 0.8, c); if (rnd() < 0.3 && m > 0.5) arcLit(px, py, h * 0.03, 0.8, lit * 0.9); } }
/** A tree that died standing. */
function snag(x, y, h, c) { const b = off(h * 0.1); fill(limb([[x, y + 2], [x + b * 0.5, y - h * 0.5], [x + b, y - h]], [h * 0.022, h * 0.014, 0.5]), c); for (let i = 0; i < 7; i++) { const u = 0.4 + rnd() * 0.5, q = i % 2 ? 1 : -1, l = h * (0.06 + rnd() * 0.13) * (1.3 - u), px = x + b * u, py = y - h * u; line(thru([[px, py], [px + q * l * 0.6, py - l * 0.1], [px + q * l, py - l * (0.5 * rnd() + 0.2)]]), 0.8, c, 1, 1); } }
/** The back of a hill: the soft shape it has, with rock and woods on it. */
const ridge = (pts, s, rough) => thru(pts).map(([x, y]) => [x, y + (noise(x * 0.02 + s, s) - 0.5) * 15 * rough + (noise(x * 0.07 + s, s * 2) - 0.5) * 6 * rough + (noise(x * 0.31, s + 7) - 0.5) * 2.2 * rough]);
const under = (p, low) => [...p, [p.at(-1)[0], low], [p[0][0], low]];
/** Strokes that run down a slope, in tufts, with bare places between them. */
function slope(p, s, { long = 22, a = 0.14, c = C.shore.stroke, n = 150, low = 450 } = {}) { seed(s); g.save(); path(under(p, low)); g.clip(); g.strokeStyle = c; g.lineCap = "round"; for (let i = 0; i < n; i++) { const k = Math.floor(rnd() * (p.length - 6)) + 2, [x0, y0] = p[k], fall = clamp((p[k + 3][1] - p[k - 2][1]) / (Math.abs(p[k + 3][0] - p[k - 2][0]) + 1), -1.2, 1.2), m = Math.floor(rnd() * 3.4) + 1, d = Math.pow(rnd(), 1.4) * 34; if (noise(x0 * 0.03 + s, d * 0.05) < 0.36) continue; for (let j = 0; j < m; j++) { const x = x0 + j * (2.1 + rnd() * 1.4), y = y0 + 1.5 + d + j * fall * 2, l = long * (0.35 + rnd() * 0.8); g.globalAlpha = a * (0.45 + rnd() * 0.8); g.lineWidth = 0.5 + rnd() * 0.55; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l * (0.25 + fall * 0.5), y + l * 0.28 + fall * 3, x + l * (0.7 + fall * 0.4) * (fall < -0.1 ? -1 : 1), y + l * (0.55 + Math.abs(fall) * 0.3)); g.stroke(); } } g.restore(); g.globalAlpha = 1; }
/** Woods on a far ridge: only their tips. */
function tips(p, s, c, h, lit) { seed(s); for (let i = 1; i < p.length - 1; i++) for (let j = 0; j < 2; j++) { const [x, y] = p[i], t = noise(x * 0.018 + s, 4) * 1.5 - 0.35; if (rnd() > t + 0.25) continue; const a = x + off(3), l = h * (0.5 + rnd() * 0.9) * clamp(t + 0.3, 0.35, 1); fill([[a, y - l], [a + l * 0.2, y - l * 0.35], [a + l * 0.3, y + 2], [a - l * 0.3, y + 2], [a - l * 0.18, y - l * 0.4]], c); if (lit && rnd() < 0.5) { const q = x < 350 ? 1 : -1; g.globalAlpha = lit * rnd(); g.strokeStyle = C.shore.lit; g.lineWidth = 0.5; g.beginPath(); g.moveTo(a, y - l); g.lineTo(a + q * l * 0.26, y); g.stroke(); g.globalAlpha = 1; } } }
/** Everything on the far side of the lake, as one thing, so that the lake can hold it upside down. */
function farShore() {
  const wash = (y0, y1, a) => { g.fillStyle = grad(0, y0, 0, y1, [0, "rgba(64,90,112,0)"], [1, `rgba(64,90,112,${a})`]); g.fillRect(-50, y0, 800, y1 - y0); };
  seed(70); const far = ridge([[-60, 396], [20, 388], [110, 402], [196, 380], [262, 393], [330, 402], [404, 391], [470, 402], [548, 388], [626, 368], [690, 384], [760, 372]], 3, 1); fill(under(far, 460), "#1b2b3a"); slope(far, 31, { long: 12, a: 0.085, n: 150 }); seed(5); line(far, 0.8, C.shore.lit, 0.22, 1); wash(376, 440, 0.34);
  const hill = ridge([[-60, 404], [0, 418], [90, 394], [190, 413], [300, 402], [420, 418], [540, 388], [640, 406], [700, 392], [760, 402]], 9, 0.8); tips(hill, 12, "#101c27", 7, 0.3); fill(under(hill, 460), "#101c27"); slope(hill, 32, { long: 12, a: 0.075, n: 240 }); wash(402, 452, 0.26);
  // the near shore: a low bank, higher at the sides, and its trees
  seed(12); const bank = [-60, 0, 46, 96, 150, 214, 300, 390, 470, 540, 604, 654, 704, 760].map((x, i) => [x, [440, 442, 444, 447, 448.5, 450, 451, 451, 450, 448, 446, 443, 441, 440][i] + off(1)]), on2 = (x) => mix(440, 451, soft(1 - Math.abs(x - 350) / 400, 0, 0.75));
  const trees = []; for (let i = 0; i < 150; i++) { const x = -48 + rnd() * 796, e = Math.abs(x - 350) / 350; if (rnd() < 0.1 + e * 0.95) trees.push([x, (15 + rnd() * 20 + Math.min(1.1, e * e) * 92 * (0.55 + rnd() * 0.5)) * (rnd() < 0.24 ? 0.5 : 1), rnd(), rnd()]); }
  for (let i = 0; i < 22; i++) { const q = i % 2 ? 1 : -1, d = 300 + rnd() * 100; trees.push([350 + q * d, 56 + rnd() * 30 + (d - 300) * 0.5, 0, rnd()]); }
  trees.sort((a, b) => b[1] - a[1]); for (const [x, h, k, o] of trees) { const c = o < 0.5 ? C.shore.trees : C.shore.trees2, y = on2(x) + 2; if (k < 0.66 || h > 74) spruce(x, y, h, c, h < 24 ? 0.1 : o, 0.26); else if (k < 0.78) pine(x, y, h * 0.94, c, 0.2); else if (k < 0.94) leafy(x, y, h * 0.66, c, 0.2); else snag(x, y, h * 0.7, c); }
  seed(77); const turf = thru(bank); fill(under(turf, 455), "#070c11"); g.lineCap = "round"; for (let i = 0; i < 420; i++) { const x = -50 + rnd() * 800, t = noise(x * 0.05, 3); if (rnd() > t * 1.3) continue; const y = on2(x) + 1.5 + rnd() * 2, l = 1.5 + rnd() * 5 * t, lit = rnd() < 0.18; g.strokeStyle = lit ? C.shore.lit : "#070c11"; g.globalAlpha = lit ? 0.15 : 1; g.lineWidth = 0.5 + rnd() * 0.5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + off(1), y - l * 0.6, x + off(3), y - l); g.stroke(); } g.globalAlpha = 1;
}
/** The lake with the shore in it, and the shore's edge: stones, pale shingle, a spit of land on both sides. */
function lakeBed() {
  const far = on(sheetOf(800 * RES, 200 * RES), () => { g.scale(RES, RES); g.translate(50, -270); farShore(); });
  g.fillStyle = grad(0, 450, 0, 700, [0, C.water.far], [0.3, C.water.middle], [1, C.water.near]); g.fillRect(-50, 450, 800, 300);
  // upside down, torn into lines that lie further apart the nearer they are
  seed(15); g.save(); g.scale(1, -1); for (let y = 452, d = 0; y < 560; ) { const h = 0.9 + (y - 452) * 0.022; d = (y - 452) / 0.92; g.globalAlpha = 0.62 * (1 - (y - 452) / 108); g.drawImage(far, 0, clamp(184 - d - h / 0.92, 0, 190) * RES, 800 * RES, Math.max(0.5, h / 0.92) * RES, -50 + off(0.6 + (y - 452) * 0.05), -y - h, 800, h); y += h * (1.04 + rnd() * 0.25); } g.restore(); g.globalAlpha = 1;
  g.drawImage(far, -50, 270, 800, 200); seed(16);
  for (const [a, b] of [[-60, 168], [540, 760]]) { const spit = thru(a < 0 ? [[a, 446], [20, 449], [84, 450.5], [132, 452], [b, 453.4], [126, 455.4], [60, 457.5], [a, 460]] : [[b, 445], [690, 448], [628, 450.5], [576, 452], [a, 453.2], [590, 455], [652, 457.4], [b, 461]]); fill(spit, "#080d12"); }
  g.strokeStyle = "#a9c0d0"; g.lineCap = "round"; for (let i = 0; i < 120; i++) { const side = rnd() < 0.5 ? -1 : 1, u = Math.pow(rnd(), 0.7), x = 350 + side * (185 + u * 215), y = mix(453.6, 459.5, u) + off(0.9), l = 3 + rnd() * 13; g.globalAlpha = 0.1 + rnd() * 0.24; g.lineWidth = 0.4 + rnd() * 0.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + off(0.3)); g.stroke(); }
  for (const [x, r] of [[30, 5], [39, 3], [92, 3.6], [141, 2.4], [150, 3.4], [563, 2.6], [574, 4], [633, 3], [668, 5.5], [678, 3.4], [712, 5], [-22, 5]]) { const y = mix(453, 459, clamp(Math.abs(x - 350) / 350 * 1.6 - 0.8)), p = thru([[x - r, y + 0.5], [x - r * 0.7, y - r * 0.55], [x + off(1), y - r * 0.85], [x + r * 0.75, y - r * 0.45], [x + r, y + 0.5]]); fill(p, "#0c141b"); const q = x < 350 ? 0.45 : 0; line(p.slice(Math.floor(p.length * q), Math.floor(p.length * (q + 0.4))), 0.6, C.shore.lit, 0.28, 1); g.globalAlpha = 0.5; fill(p.map(([a, b]) => [a, 2 * y + 1 - b * 1 + 0.4]), "#070b10", 0.5); }
}


// ---- where he is. Not a clock: a wandering that was thought out once, so the slider can go both ways. [progress, x, y (further down is nearer), which way the bow points, what he does, how much of him is seen]
const WAY = [
  [0.00, 452, 548, -1, "sit", 1], [0.05, 444, 550, -1, "sit", 1], [0.13, 268, 574, -1, "row", 1], [0.155, 252, 573, -1, "sit", 1], [0.245, 268, 569, -1, "fish", 1], [0.26, 272, 568, 1, "sit", 1], [0.315, 398, 536, 1, "row", 1], [0.385, 420, 531, 1, "look", 1],
  [0.47, 590, 588, 1, "row", 1], [0.545, 600, 590, 1, "sit", 1], [0.56, 596, 587, -1, "sit", 1], [0.625, 452, 524, -1, "row", 1], [0.675, 352, 486, -1, "row", 0], [0.765, 170, 484, 1, "row", 0], [0.81, 212, 508, 1, "row", 1], [0.835, 224, 514, 1, "sit", 1], [0.925, 214, 522, 1, "fish", 1], [0.94, 212, 524, -1, "sit", 1], [0.965, 166, 548, -1, "row", 1], [1.00, 158, 552, -1, "look", 1]];
function him(t) {
  const i = clamp(WAY.findIndex((p) => p[0] >= t), 1, WAY.length - 1), a = WAY[i - 1], b = WAY[i], u = clamp((t - a[0]) / (b[0] - a[0])), e = u * u * (3 - 2 * u);
  return { x: mix(a[1], b[1], e) + Math.sin(t * 61) * 4, y: mix(a[2], b[2], e) + Math.sin(t * 47 + 1) * 2, bow: b[3], act: b[4], seen: mix(a[5], b[5], e) };
}
const { wood: WOOD, cold: COLD, warm: WARM } = C.boat;
const shape = (p, c, edge = WOOD, a = 0.6, w = 1) => { fill(p, c); line([...p, p[0]], w, edge, a, 1); };

// ---- what the pointer does. None of it touches the progress, and all of it settles again
const EYE = { x: 0, y: 0, tx: 0, ty: 0 };
/** How far a layer moves when you look around: far things hardly, near ones more. */
const near = (d, draw) => { g.save(); g.translate(-EYE.x * d, -EYE.y * d * 0.4); draw(); g.restore(); };
const depth = (y) => mix(13, 28, clamp((y - 452) / 250)), slide = (y) => -EYE.x * depth(y), lift = (y) => -EYE.y * depth(y) * 0.4;

/** The water as a sheet of heights that swing: a cell is 4 wide and 2.5 deep, and far away the waves are slower and flatter. */
const GX = 200, GY = 100, HI = new Float32Array(GX * GY), VE = new Float32Array(GX * GY); let stir = 0;
function dip(x, y, r, f) {
  const cx = (x + 50) / 4, cy = (y - 456) / 2.5, k = 0.5 + 0.5 * clamp(cy / GY), rx = r * k, ry = r * k * 0.62; if (cy < 1 || cy > GY + 2) return; stir = Math.max(stir, Math.abs(f));
  for (let j = Math.max(1, Math.floor(cy - ry * 2.5)); j < Math.min(GY - 1, cy + ry * 2.5); j++) for (let i = Math.max(1, Math.floor(cx - rx * 2.5)); i < Math.min(GX - 1, cx + rx * 2.5); i++) VE[j * GX + i] += f * Math.exp(-(((i - cx) / rx) ** 2) - ((j - cy) / ry) ** 2);
}
function swing() {
  let most = 0;
  for (let j = 1; j < GY - 1; j++) { const c = 0.3 + 0.7 * (j / GY), ax = 0.21 * c, ay = 0.085 * c, side = Math.min(1, j / 6, (GY - 1 - j) / 6); for (let i = 1, n = j * GX + 1; i < GX - 1; i++, n++) { const h = HI[n]; VE[n] = (VE[n] + ax * (HI[n - 1] + HI[n + 1] - 2 * h) + ay * (HI[n - GX] + HI[n + GX] - 2 * h)) * (0.964 + 0.022 * Math.sqrt(j / GY) - 0.1 * (1 - Math.min(side, i / 6, (GX - 1 - i) / 6) > 0 ? 1 - Math.min(side, i / 6, (GX - 1 - i) / 6) : 0)); } }
  for (let n = GX; n < GX * (GY - 1); n++) { HI[n] = (HI[n] + VE[n]) * 0.9985; const a = HI[n] < 0 ? -HI[n] : HI[n]; if (a > most) most = a; }
  if ((stir = most) < 0.012) { stir = 0; HI.fill(0); VE.fill(0); }
}
/** Height and slopes at a point on the picture. */
function wave(x, y) { if (!stir) return [0, 0, 0]; const i = Math.round((x + 50) / 4), j = Math.round((y - 456) / 2.5); if (i < 1 || j < 1 || i > GX - 2 || j > GY - 2) return [0, 0, 0]; const n = j * GX + i; return [HI[n], HI[n + 1] - HI[n - 1], HI[n + GX] - HI[n - GX]]; }

const BOAT = { dx: 0, dy: 0, vx: 0, vy: 0, held: null, idle: 9, roll: 0, vroll: 0, heave: 0, th: null, vth: 0, row: 0, fish: 0, look: 0, hold: 0, x: 350, y: 550, s: 1, seen: 0, away: 0 };
const SKYWIND = [0, 1, 2, 3, 4, 5].map(() => ({ ox: 0, v: 0, y: new Float32Array(10), vy: new Float32Array(10), busy: false })); let gust = 0;
const BEND = Array.from({ length: 9 }, () => ({ a: 0, v: 0 }));
const HAND = { x: 350, y: 300, px: 350, py: 300, at: 0, here: false, down: false };
const toward = (v, to, dt, secs) => { const k = dt / secs; return v < to ? Math.min(to, v + k) : Math.max(to, v - k); };

/** One moment of everything that isn't the time. `far`: the slider jumped, so he is simply there. */
function live(dt, t, w, far) {
  const k = 1 - Math.exp(-dt * 4); EYE.x += (EYE.tx - EYE.x) * k; EYE.y += (EYE.ty - EYE.y) * k; gust *= Math.exp(-dt * 0.9);
  if (stir) swing();
  const B = him(t), b = BOAT, home = far ? (b.dx = b.dy = b.vx = b.vy = 0) : Math.hypot(b.dx, b.dy), [h, sx, sy] = wave(b.x, b.y + 4);
  if (b.held) { const fx = b.held.x - b.x, fy = b.held.y - b.y; b.vx += (fx * 26 - b.vx * 7) * dt; b.vy += (fy * 26 - b.vy * 7) * dt; b.idle = 0; }
  else { const drag = b.idle > 2.2 ? 1 : Math.exp(-dt * 0.75); b.vx *= drag; b.vy *= drag; b.vx -= sx * 26 * dt; b.vy -= sy * 10 * dt; b.idle += dt; if (b.idle > 2.2) { const e = soft(b.idle, 2.2, 4.5), sp = Math.min(home * 0.55, 46) * e, u = home || 1; b.vx += (-b.dx / u * sp - b.vx) * Math.min(1, dt * 1.3 * e); b.vy += (-b.dy / u * sp - b.vy) * Math.min(1, dt * 1.3 * e); } }
  b.dx += b.vx * dt; b.dy += b.vy * dt; if (!b.held && b.idle > 6 && home < 0.4) b.dx = b.dy = b.vx = b.vy = 0;
  // the shore and the reeds stop it
  const nx = clamp(B.x + b.dx, 62, 640), ny = clamp(B.y + b.dy, 484, 622); if (nx !== B.x + b.dx) { b.dx = nx - B.x; b.vx *= -0.3; } if (ny !== B.y + b.dy) { b.dy = ny - B.y; b.vy *= -0.3; }
  b.x = nx; b.y = ny; b.away = Math.hypot(nx - clamp(B.x, 62, 640), ny - clamp(B.y, 484, 622)); b.s = mix(0.56, 1.24, clamp((ny - 482) / 110)); b.seen = mix(B.seen, 1, Math.min(1, soft(home, 30, 110)) * soft(ny, 484, 500));
  const sp = Math.hypot(b.vx, b.vy); if (sp > 24 && b.idle < 2.2) dip(b.x + Math.sign(b.vx) * 34 * b.s, b.y + 5, 3.4, (0.35 + 0.65 * Math.sin(w * 9)) * clamp(sp / 1100, 0, 0.17)), dip(b.x - Math.sign(b.vx) * 38 * b.s, b.y + 6, 3, Math.sin(w * 7 + 2) * clamp(sp / 1300, 0, 0.13));
  // it rocks: waves lift one end, a push leans it
  b.vroll += (-b.roll * 22 - b.vroll * 1.7 + sx * 7 + b.vx * 0.006) * dt; b.roll = clamp(b.roll + b.vroll * dt, -0.26, 0.26); b.heave += (h * 5 * b.s - b.heave) * Math.min(1, dt * 9);
  // what he does passes into the next thing; out of his way he holds on first, then rows back
  const scared = b.held || Math.abs(b.roll) > 0.1 || (sp > 60 && b.idle < 2.2), back = !scared && home > 12 && b.idle > 2.2, act = scared ? "hold" : back ? "row" : home > 12 ? "look" : B.act, step = far ? 0.001 : act === "hold" ? 0.45 : 1.5; for (const a of ["row", "fish", "look", "hold"]) b[a] = toward(b[a], a === act ? 1 : 0, dt, step);
  const bow = back && Math.abs(b.dx) > 16 ? -Math.sign(b.dx) : b.held || home > 12 ? (b.th < Math.PI / 2 ? 1 : -1) : B.bow, goal = bow > 0 ? 0 : Math.PI; if (b.th === null || far) { b.th = goal; b.vth = 0; } b.vth += ((goal - b.th) * 1 - b.vth * 1.7) * dt; b.th = clamp(b.th + b.vth * dt, 0, Math.PI);
  for (const c of SKYWIND) { c.ox += c.v * dt; c.v = c.v * Math.exp(-dt * 0.7) - c.ox * 0.03 * dt; c.busy = false; for (let i = 0; i < 10; i++) { const l = c.y[Math.max(0, i - 1)], r = c.y[Math.min(9, i + 1)]; c.vy[i] += ((l + r - 2 * c.y[i]) * 9 - c.y[i] * 1.6 - c.vy[i] * 1.5) * dt; } for (let i = 0; i < 10; i++) { c.y[i] = clamp(c.y[i] + c.vy[i] * dt, -46, 46); if (Math.abs(c.y[i]) > 0.25) c.busy = true; } }
  REEDAT.forEach(([x], i) => { const r = BEND[i], X = x - EYE.x * 40, d = X - HAND.x, f = HAND.here && HAND.y > 470 ? Math.exp(-((d / 52) ** 2)) * (d < 0 ? -1 : 1) * 0.3 * soft(HAND.y, 470, 560) : 0; const bx = X - (b.x - EYE.x * 24), by = b.seen > 0.3 && b.y > 540 ? Math.exp(-((bx / (58 * b.s)) ** 2)) * (bx < 0 ? -1 : 1) * 0.13 * soft(b.y, 540, 600) : 0, push = stir ? wave(x, 600 + i * 3)[1] + wave(x, 655)[1] + wave(x + 14, 686)[1] : 0; r.v += ((f + by + gust * 0.0006 - r.a) * 34 - r.v * 4.2 - clamp(push * 26, -9, 9)) * dt; r.a = clamp(r.a + r.v * dt, -0.6, 0.6); });
  return B;
}
/** Is something still moving that someone started? */
const astir = () => stir > 0 || !!BOAT.held || BOAT.away > 0.5 || Math.abs(BOAT.vroll) > 0.02 || SKYWIND.some((c) => c.busy || Math.abs(c.v) > 1) || Math.hypot(EYE.tx - EYE.x, EYE.ty - EYE.y) > 0.01 || BEND.some((r) => Math.abs(r.v) > 0.02);

// ---- the boat, as a hull with a width, so that it can turn: along it, half its width, the height of its rim and of its keel
const RIBS = (() => { const k = [[-54, 8, 14.8, 11], [-50, 9.4, 13.2, -1], [-34, 11.6, 10, -6.4], [-12, 12.5, 8.2, -8], [16, 11.6, 9, -7.6], [40, 9.2, 12.2, -4.6], [55, 4.4, 16.4, 4], [64, 0.3, 20, 19]], at = (i) => k[clamp(i, 0, k.length - 1)], o = []; for (let i = 0; i < k.length - 1; i++) for (let j = 0; j < 4; j++) { const u = j / 4, [z, a, b, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; o.push(a.map((_, n) => 0.5 * (2 * a[n] + (b[n] - z[n]) * u + (2 * z[n] - 5 * a[n] + 4 * b[n] - e[n]) * u * u + (3 * a[n] - z[n] - 3 * b[n] + e[n]) * u * u * u))); } o.push(k[k.length - 1]); return o; })();
let actor = null;
/** The boat and the man, the water at 0, the bow to the right when `th` is 0, to you at a quarter turn. `w`: seconds of its own. */
function boat(b, w, left) {
  const { th, row, fish, look, hold } = b, c = Math.cos(th), sn = Math.sin(th), P3 = (x, y, z) => [x * c - y * sn, -z + (x * sn + y * c) * 0.22], flip = c < 0 ? -1 : 1, q = flip;
  // strokes come in fours, then he lets it glide
  const beat = (w / 2.7) % 6, pull = beat < 4 ? beat % 1 : 0, go = beat < 4 ? row : 0, drive = pull < 0.45, s = drive ? pull / 0.45 : 1 - (pull - 0.45) / 0.55, arc = go * (s * s * (3 - 2 * s)), breath = Math.sin(w * 1.1), bite = fish > 0.95 ? Math.max(0, Math.sin(w * 0.37) - 0.93) * 14 : 0;
  const rim = (k) => RIBS.map(([x, y, z]) => P3(x, y * k, z)), keel = (k) => RIBS.map(([x, y, , z]) => P3(x, y * k * 0.3, z)), [R1, R2, K1, K2] = [rim(1), rim(-1), keel(1), keel(-1)];
  // how he sits: each thing he does has its own share, so he passes from one to the next
  const rest = Math.max(0, 1 - row - fish - look - hold), all = rest + row + fish + look + hold, of = (a, r, f, l, o) => (a * rest + r * row + f * fish + l * look + o * hold) / all;
  const lean = of(-0.16, mix(-0.34, 0.3, arc), -0.1, 0.5, -0.36 - b.roll * flip * 1.8), len = of(24, 24, 24, 24, 20.5) + breath * 0.3, sl = Math.sin(lean), cl = Math.cos(lean), HX = 12, HZ = 9, nod = of(-0.16 + breath * 0.02, mix(-0.1, 0.06, arc), -0.12, 0.66, 0.16) + lean * 0.35;
  const neck = [HX + sl * len, HZ + cl * len], skull = [neck[0] - 1 + sl * 5, neck[1] + 5 - 1.5 * (hold / all)];
  // his hands: [along, across, up]. When it rocks, one holds the rim and the other his hat
  const handOf = (y) => { const onHat = soft(-y * c, -0.3, 0.3), a = [[-5, 3, 15], [mix(-13, 2, arc), 5, mix(17, 20, arc)], [-5, 1.6, 22 + bite * 1.2], [20, 8, 12.5], [mix(1, skull[0] - 9.4, onHat), mix(12.4, 2, onHat), mix(9.6, skull[1] + 3.2, onHat)]], m = [rest, row, fish, look, hold]; return [0, 1, 2].map((k) => a.reduce((t, p, i) => t + p[k] * m[i], 0) / all * (k === 1 ? y : 1)).concat(onHat * hold / all); }, hands = { 1: handOf(1), [-1]: handOf(-1) };
  // inside: its ribs, the benches
  seed(3); shape([...R1, ...[...R2].reverse()], C.boat.inside, WOOD, 0.5); for (const x of [-34, -20, 24, 38]) line(seg(P3(x, -9, 10), P3(x, 9, 9)), 0.8, WOOD, 0.35, 1); const bench = [P3(7, -11, 9), P3(7, 11, 9), P3(16, 11, 9), P3(16, -11, 9)]; fill(bench, "#2a2117"); line(seg(bench[0], bench[1]), 0.8, WOOD, 0.5, 1);
  const oar = (y, seen) => { const lock = P3(-8, 12.4 * y, 8.6), dipz = mix(-4, drive ? -5 : mix(-5, 5, Math.sin(Math.PI * (1 - s))), go), bl = P3(mix(26, mix(20, -38, arc), row), y * mix(34, 42, row), dipz), d = [bl[0] - lock[0], bl[1] - lock[1]], m = Math.hypot(...d) || 1, grip = P3(hands[y][0], y * 5, hands[y][2]), out = [lock[0] - (d[0] / m) * 13, lock[1] - (d[1] / m) * 13], inn = [mix(out[0], grip[0], row), mix(out[1], grip[1], row)], n = [-d[1] / m, d[0] / m], e = [d[0] / m, d[1] / m]; fill(limb([inn, lock, bl], [0.7, 0.95, 0.85]), "#5d4c35", seen); line(seg(inn, lock, bl), 0.8 * seen + 0.2, WOOD, 0.95 * seen, 1); shape([[bl[0] - e[0] * 9 + n[0], bl[1] - e[1] * 9 + n[1]], [bl[0] + n[0] * 2.5, bl[1] + n[1] * 2.5], [bl[0] + e[0] * 4, bl[1] + e[1] * 4], [bl[0] - n[0] * 2.5, bl[1] - n[1] * 2.5]], "#3a2e20", WOOD, 0.8 * seen); fill(ring(...lock, 1.5), WOOD); return bl; };
  seed(8); oar(-q, 0.75);
  // ---- him, as a body with a depth and a width: he turns with the boat, and there is one of him at every moment
  const arm = (y) => { const [hx, hy, hz, hat] = hands[y], S = [neck[0] + 1.2, y * 7.4, neck[1] - 4.6], d = [hx - S[0], hy - S[1], hz - S[2]], m = Math.hypot(...d) || 1, k = Math.sqrt(Math.max(0, 108 - (m * m) / 4)) * mix(1, 0.55, look / all), B = [mix(0.5, -0.8, hat), y * 0.5, mix(-0.75, -0.35, hat)], on1 = (B[0] * d[0] + B[1] * d[1] + B[2] * d[2]) / (m * m), N = unit(B[0] - d[0] * on1, B[1] - d[1] * on1, B[2] - d[2] * on1), E = [0, 1, 2].map((i) => S[i] + d[i] / 2 + N[i] * k), [a, e, h] = [S, E, hands[y]].map((p) => P3(p[0], p[1], p[2])), nearer = y * c > 0; shape(limb([a, e, h], [3.7, 3.1, 1.9]), nearer ? "#101820" : "#0b1016", COLD, (nearer ? 0.3 : 0.24) + 0.2 * left, 0.8); fill(ring(h[0], h[1], 2), nearer ? "#9a7452" : "#7d5d42"); };
  const rows = [[-0.1, -7, 8, 9], [0.12, -7.3, 9.5, 9.6], [0.38, -7.5, 9.3, 9.9], [0.6, -7.3, 8.8, 10], [0.78, -6.6, 7.6, 9.6], [0.93, -4.8, 5.8, 7.2], [1.05, -2.8, 2.6, 3.7]], skin = ([v, f, k, wd], p) => { const a = (f + k) / 2 + ((k - f) / 2) * Math.cos(p); return P3(HX + sl * len * v + cl * a, wd * Math.sin(p), HZ + cl * len * v - sl * a); }, edgeOf = ([, f, k, wd]) => Math.atan2(-wd * sn, ((k - f) / 2) * cl * c), faces = ([, f, k, wd], p) => (((k - f) / 2) * Math.cos(p) * sn + wd * Math.sin(p) * c) / 9;
  const float = []; let tip;
  const man = () => {
    seed(4); arm(-q); for (const y of [-q, q]) shape(limb([[HX + 1, y * 4, HZ], [-1, y * 5, 18], [-7, y * 4, 7]].map((p) => P3(...p)), [5, 4, 2.6]), "#0c1218", COLD, 0.22);
    // while he sits with his back to you the near arm goes in front of him little by little
    const front = soft(Math.abs(c), 0.25, 0.6), keep = g.globalAlpha; if (front < 1) { seed(4); arm(q); }
    const coat = thru([...rows.map((r) => skin(r, edgeOf(r))), ...rows.map((r) => skin(r, edgeOf(r) + Math.PI)).reverse()], true); fill(coat, "#0d141b"); g.save(); path(coat); g.clip(); g.lineCap = "round";
    for (let i = 0; i < 20; i++) { const p = (i / 20) * TAU, f = faces(rows[2], p); if (f < 0.04) continue; g.strokeStyle = COLD; g.lineWidth = 0.7; g.globalAlpha = (0.13 + 0.16 * left) * clamp(f * 2.4) * (0.7 + 0.5 * LAT[i * 31]); g.beginPath(); rows.forEach((r, k) => { const [x, y] = skin(r, p + off(0.03)); k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); } g.restore(); g.globalAlpha = keep;
    // the lantern stands behind his back, the moon behind everything
    for (const p of [-0.55, 0, 0.55]) { const e = edgeOf(rows[2]), at2 = p === 0 && Math.abs(c) > 0.75 ? (c > 0 ? e : e + Math.PI) : p, f = faces(rows[2], at2); if (f > -0.08) line(thru(rows.slice(1, 6).map((r) => skin(r, at2))), p ? 0.8 : 1.2, WARM, p ? 0.34 * clamp(1 - f) : 0.4 + 0.35 * Math.abs(c), 1); }
    line(thru(rows.slice(2).map((r) => skin(r, edgeOf(r) + (c > 0 ? Math.PI : 0)))), 1, COLD, 0.2 + 0.5 * left, 1); line(coat.slice(0, 3), 0.6, COLD, 0.2, 1);
    // head: the face looks away from the bow, so it goes behind the head while he turns his back
    const [X, Y] = P3(skull[0], 0, skull[1]); g.save(); g.translate(X, Y); g.rotate(nod * c); const F = (p) => p.map(([x, y]) => [x * c, y]); seed(5);
    fill(thru(F([[-4, -5], [-5, -1], [-6.7, 0.9], [-5, 2], [-5.2, 5], [-1, 6], [2, 3], [2, -4]]), true), "#5a4331"); fill(thru(F([[-5.2, 1.6], [-6.4, 6], [-4.4, 10], [-0.4, 9], [2.4, 4.6], [1.6, 1.2]]), true), "#8a9093"); if (Math.abs(c) > 0.4) for (const [x0, y0, x1, y1] of [[-4.4, 3, -4.6, 8.4], [-2.8, 3.4, -2.6, 8.8], [-1, 3.2, -0.8, 7.8]]) line(seg([x0 * c, y0], [x1 * c, y1]), 0.5, "#4c5458", 0.5, 1); line(F([[-4.5, -2], [-5, -0.8], [-6.6, 0.9], [-5, 1.9]]), 0.9, COLD, (0.35 + 0.4 * left) * Math.abs(c), 1);
    const back = thru([[1.2 * c - 4.3, -4], [1.4 * c - 4.5, 0], [1.6 * c - 3, 3.6], [1.8 * c, 5], [1.6 * c + 3, 3.6], [1.4 * c + 4.5 - 1.2 * Math.abs(c), 0], [1.2 * c + 4.3 - Math.abs(c), -4]], true); fill(back.map(([x, y]) => [Math.abs(c) > 0.3 && x * flip < -2.6 ? -2.6 * flip : x, y]), "#2c2119"); line(thru([[3.8 * c, -2], [3.4 * c, 2], [2.2 * c, 4]]), 1, WARM, 0.65, 1);
    // the hat is round, so it is the same from every side: a brim seen a little from above, a crown with a dent, a band
    shape(thru([[-10.6, -2.8], [-7, -1.5], [0, -0.9], [7, -1.5], [10.4, -2.8], [6, -4.5], [0, -5], [-6, -4.5]], true), "#070a0e", COLD, 0.32 + 0.35 * left, 0.9); shape(thru([[-5.2, -3], [-4.9, -7], [-4, -10.6], [-1.6, -11.9], [0.4, -11], [2.4, -11.8], [4.3, -10.2], [5, -7], [5.3, -3], [0, -2]], true), "#0b1016", COLD, 0.25 + 0.35 * left, 0.9); line(thru([[-5.1, -4.6], [0, -3.5], [5.2, -4.6]]), 1.3, WARM, 0.4, 1); line(thru([[4.9 * flip, -9], [5.3 * flip, -4.8], [10 * flip, -2.7]]), 1, WARM, 0.25 + 0.45 * Math.abs(c), 1); g.restore();
    // the rod lies along the boat until he takes it up; then the float flies out
    seed(6); const r = soft(fish, 0.1, 0.8), R = (x, z) => P3(x, 1.5, z), h = hands[1]; tip = R(mix(-50, -58, r), mix(15, 58 - bite * 9 - breath * 0.7, r)); line(thru([R(mix(8, 1, r), mix(10, 19, r)), R(mix(-20, h[0], r), mix(12.5, h[2], r)), R(mix(-34, -30, r), mix(13.4, 41 - bite * 2, r)), tip]), mix(0.9, 1.3, r), WOOD, mix(0.55, 0.9, r), 1);
    const cast = soft(fish, 0.72, 1); if (cast > 0) { const end = R(-72, -12 - bite * 2.5), fl = [mix(tip[0], end[0], cast), mix(tip[1], end[1], cast * cast)], sag = R(-66, 24), l = thru([tip, [mix(tip[0], sag[0], cast), mix(tip[1], sag[1], cast)], fl]); g.globalAlpha = 0.5 * cast; g.strokeStyle = COLD; g.lineWidth = 0.7; g.beginPath(); l.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); g.globalAlpha = 1; fill(ring(fl[0], fl[1] - 1, 1.9), "#d0603f"); float.push(...fl); }
    if (front > 0) { if (front < 1) { on((actor ??= sheetOf(200 * CREW, 150 * CREW)), () => { g.setTransform(CREW, 0, 0, CREW, 100 * CREW, 100 * CREW); seed(4); arm(q); }); g.globalAlpha = front; g.drawImage(actor, -100, -100, 200, 150); g.globalAlpha = keep; } else { seed(4); arm(q); } }
  };
  man();
  // the post at the bow, and the lantern that hangs from it
  const sway = Math.sin(w * 1.3) * 0.13 + b.vroll * 0.25, hook = P3(57, 0, 55), lamp = [hook[0] + Math.sin(sway) * 9, hook[1] + 5 + Math.cos(sway) * 9]; seed(9); line(thru([P3(45, 0, 12), P3(44, 0, 34), P3(46, 0, 52), P3(51, 0, 57), P3(57, 0, 55)]), 1.6, WOOD, 0.85, 1);
  // its sides, those that look at you: planks, a worn rim
  seed(7); for (const [R, K, y] of [[R2, K2, -1], [R1, K1, 1]]) { const seen = []; for (let i = 0; i < R.length - 1; i++) { const A = R[i], Z = R[i + 1], C = K[i + 1]; if (((Z[0] - A[0]) * (C[1] - A[1]) - (Z[1] - A[1]) * (C[0] - A[0])) * y > 0) seen.push(i); } if (seen.length < 2) continue; const a = seen[0], z = seen.at(-1) + 2, r = R.slice(a, z), k = K.slice(a, z), body = [...r, ...[...k].reverse()]; fill(body, y === q ? C.boat.hull : C.boat.hullFar); hatch(body, { ang: 0.06 * flip, gap: 2.6, c: WOOD, a: y === q ? 0.3 : 0.18 }); for (const [u, al] of [[0.3, 0.45], [0.62, 0.35]]) line(r.map((p, i) => [mix(p[0], k[i][0], u), mix(p[1], k[i][1], u)]), 0.9, WOOD, al, 1); line(k, 1, WOOD, 0.45, 1); line(r, 2, WOOD, 0.9, 1); line(r.slice(-10).map(([x, v]) => [x, v + 1.4]), 1.5, WARM, 0.75, 1); }
  seed(18); const blade = oar(q, 1);
  const lit = 0.86 + 0.08 * Math.sin(w * 7.3) + 0.06 * Math.sin(w * 11.9 + 1) - Math.min(0.25, Math.abs(gust) * 0.0008) * (0.5 + 0.5 * Math.sin(w * 23)); line(seg(hook, [lamp[0], lamp[1] - 6]), 0.8, WOOD, 0.8, 1); shape(seg([lamp[0] - 3, lamp[1] - 5], [lamp[0] + 3, lamp[1] - 5], [lamp[0] + 3.8, lamp[1] + 5], [lamp[0] - 3.8, lamp[1] + 5], [lamp[0] - 3, lamp[1] - 5]), C.boat.lantern, WOOD, 0.9); fill(thru([[lamp[0], lamp[1] - 4], [lamp[0] + 2, lamp[1] + 1], [lamp[0], lamp[1] + 4], [lamp[0] - 2, lamp[1] + 1]], true), C.boat.wick, lit);
  return { lamp, lit, blade: row > 0.6 && go && drive ? blade : null, float: fish > 0.97 ? float : null, bite };
}

// ---- clouds. Thin night clouds: a soft body, torn edges, cut in lines like the moon. Each is woven from chance, and woven anew every twelve seconds, one passing into the next
const CLOUD = [ // width, height, where its middle stands, where it begins, how fast it goes, its threads (along, across), how full, how much it billows, how it leans
  [470, 70, 88, 384, 2.2, 0.0085, 0.085, 0.5, 0.1, -0.05], [230, 62, 152, 22, 1.5, 0.02, 0.075, 0.5, 0.75, 0.04], [520, 84, 214, -640, 2.9, 0.007, 0.06, 0.56, 0.25, 0.03],
  [400, 58, 306, 96, 1.9, 0.011, 0.1, 0.47, 0.15, 0.035], [300, 66, 338, 520, 1.2, 0.018, 0.062, 0.48, 0.6, -0.03], [360, 50, 362, -150, 1, 0.012, 0.085, 0.45, 0.35, 0]];
let KNIT = 1.7; // dots to a unit of a cloud
const SPUN = 12, SKEINS = CLOUD.map(() => ({ a: null, b: null, n: NaN, work: null }));
/** One cloud at one moment, on two sheets: its dark body, and the light that comes through where it is thin. Gives way now and then, so that a picture never waits for it. */
function* weave(b, n, into) {
  const [W, H, , , , fx, fy, full, puff, lean] = CLOUD[b], s = b * 17.3 + 4, t = n * 0.16, D = new Float32Array((W + 2) * (H + 2));
  for (let y = 0; y <= H; y++) { const v = (y / H) * 2 - 1; for (let x = 0; x <= W; x++) { const a = x / W, q = Math.abs(2 * a - 1), c = (noise(a * 2.6 + s, t * 0.5) - 0.5) * 0.9, wide = (0.2 + 0.75 * noise(a * 3.7 + s * 2, 9 + t * 0.4)) * (1 - q * q * 0.75), e = (v - c * 0.8) / wide, env = Math.max(-1, 1 - Math.abs(e) ** 1.6) - q ** 5, hem = soft(1 - Math.abs(v), 0.02, 0.3) * soft(1 - q, 0.01, 0.34); if (env <= -1.2 || !hem) continue;
    const yy = y + (x - W / 2) * lean + (noise(x * 0.013 + s, t) - 0.5) * 26, th = fbm(x * fx + s + t * 0.22, yy * fy + s * 3), small = fbm(x * 0.03 + t * 0.5 + s, yy * 0.2 + s), lump = fbm(x * 0.026 + s * 5 + t * 0.3, yy * 0.05 - t * 0.2); D[y * (W + 2) + x] = clamp(env * 0.5 + (mix(th, lump, puff) - 0.5) * 3.6 + (small - 0.5) * 1.5 - (full - 0.38) * 1.6, 0, 1.3) * hem * soft(env, -1.2, 0.2); } if (y % 12 === 11) yield; }
  const w = Math.floor(W * KNIT), h = Math.floor(H * KNIT), body = into?.body ?? sheetOf(w, h), rim = into?.rim ?? sheetOf(w, h), { dark: C0, thin: C1, rim: C2 } = C.cloud, B = new ImageData(w, h), R = new ImageData(w, h), p = B.data, r = R.data;
  for (let y = 0; y < h; y++) { const yy = y / KNIT, j = Math.floor(yy), fv = yy - j; for (let x = 0; x < w; x++) { const xx = x / KNIT, i = Math.floor(xx), fu = xx - i, m = j * (W + 2) + i, top = D[m] + (D[m + 1] - D[m]) * fu, d = top + (D[m + W + 2] + (D[m + W + 3] - D[m + W + 2]) * fu - top) * fv; if (d < 0.012) continue; const k = (y * w + x) * 4, thin = Math.exp(-d * 5.4);
    // the light that passes: most where there is a little cloud, none through the thick of it
    const glowing = d * 5.4 * 2.72 * thin, f = (yy + (x - w / 2) * 0.02 + 7 * noise(xx * 0.018 + s, yy * 0.03) + d * 9) / 3.1, cut = clamp((glowing * 1.05 - Math.abs(f - Math.floor(f) - 0.5) * 2) * 2.4 + 0.4), torn = Math.exp(-(((d - 0.085) / 0.035) ** 2)) * soft(noise(xx * 0.05 + s, yy * 0.24), 0.42, 0.66), g1 = clamp(glowing * 0.3 + cut * glowing * 0.5 + torn * 0.5);
    p[k] = C0[0] + thin * C1[0]; p[k + 1] = C0[1] + thin * C1[1]; p[k + 2] = C0[2] + thin * C1[2]; p[k + 3] = 255 * clamp((1 - Math.exp(-d * 3.2)) * 0.88 + torn * 0.12); r[k] = C2[0]; r[k + 1] = C2[1]; r[k + 2] = C2[2]; r[k + 3] = 255 * g1; } if (y % 10 === 9) yield; }
  body.getContext("2d").putImageData(B, 0, 0); rim.getContext("2d").putImageData(R, 0, 0); return { body, rim };
}
/** The two states a cloud is between, and how far it is from the one to the other. The very first picture has only the one; the other comes in softly when it is ready. */
function skein(b, w) {
  const k = SKEINS[b], u = w / SPUN + b / 6, n = Math.floor(u);
  if (k.n !== n) { if (k.n === n - 1) { const old = k.a; settle(k); k.a = k.b; k.b = k.work.done ?? finish(k.work.go); k.spare = old; k.work = { go: weave(b, n + 2, k.spare), done: null }; } else { k.a = finish(weave(b, n)); k.b = k.work = k.spare = null; k.next = weave(b, n + 1); k.came = hurry ? 1 : 0; k.n = n; if (hurry) settle(k); } k.n = n; }
  return [k.a, k.b ?? k.a, k.b ? (u - n) * soft(k.came, 0, 1) : 0];
}
let hurry = false;
function settle(k, b = SKEINS.indexOf(k)) { if (!k.next) return; k.b = finish(k.next); k.next = null; k.work = { go: weave(b, k.n + 2), done: null }; }
/** A little of the weaving for later, with each picture. */
let loom = 0;
function spin(dt) {
  const until = performance.now() + 8;
  for (const [b, k] of SKEINS.entries()) { if (k.b && k.came < 1) k.came = Math.min(1, k.came + dt); while (k.next && performance.now() < until) { const n = k.next.next(); if (n.done) { k.b = n.value; k.next = null; k.work = { go: weave(b, k.n + 2), done: null }; } } if (k.next) return; }
  for (let i = 0; i < 6; i++) { const k = SKEINS[(loom = (loom + 1) % 6)]; if (!k.work || k.work.done) continue; const n = k.work.go.next(); if (n.done) k.work.done = n.value; return; }
}
const cloudAt = (b, w) => { const [, H, y, x, v] = CLOUD[b], far = 1420; return [((((x + w * v + SKYWIND[b].ox + 640) % far) + far) % far) - 640, y - H / 2]; };
/** A cloud; bent by the wind it is drawn in slices that lean, each ending where the next begins. */
function cloud(c, x, y, b) { const s = SKYWIND[b], [W, H] = CLOUD[b]; if (!s.busy) return g.drawImage(c, x, y, W, H); const n = Math.ceil(W / 18), cw = c.width / n, wide = W / n; for (let i = 0; i < n; i++) { const at = (q) => { const m = Math.min(8, Math.floor(q)), f = q - m, e = f * f * (3 - 2 * f); return mix(s.y[m], s.y[m + 1], e); }, a = at((i / n) * 9); g.save(); g.transform(1, (at(((i + 1) / n) * 9) - a) / wide, 0, 1, x + i * wide, y + a); g.drawImage(c, i * cw, 0, cw, c.height, 0, 0, wide + 0.25, H); g.restore(); } }
let veil = null;
/** All the clouds: first their dark bodies, then the moon's light in them, which ends a little way from it. */
function clouds(w, M, r, t, left) {
  const all = CLOUD.map((_, b) => [b, ...cloudAt(b, w), skein(b, w)]), each = (what, a) => all.forEach(([b, x, y, [p, q, u]]) => { const e = x - EYE.x * (8 + b * 1.1), f = y - EYE.y * (8 + b * 1.1) * 0.4; if (e > 720 || e + CLOUD[b][0] < -20) return; g.globalAlpha = a * (1 - u); cloud(p[what], e, f, b); g.globalAlpha = a * u; cloud(q[what], e, f, b); });
  each("body", 0.95); g.globalAlpha = 1; const L = [M[0] + r * 0.9 * t, M[1]], far = 330, X0 = L[0] - far, Y0 = 20; veil ??= sheetOf(far * 2 * RES, 380 * RES);
  on(veil, () => { g.scale(RES, RES); g.translate(-X0, -Y0); each("rim", 1); g.globalAlpha = 1; g.globalCompositeOperation = "destination-in"; const s = g.createRadialGradient(...L, 0, ...L, far); s.addColorStop(0, "rgba(0,0,0,.95)"); s.addColorStop(0.44, "rgba(0,0,0,.86)"); s.addColorStop(0.62, "rgba(0,0,0,.4)"); s.addColorStop(1, "rgba(0,0,0,.05)"); g.fillStyle = s; g.fillRect(X0, Y0, far * 2, 380); g.globalCompositeOperation = "source-over"; });
  g.globalAlpha = 0.16 + 0.8 * Math.pow(left, 0.7); g.drawImage(veil, X0, Y0, veil.width / RES, veil.height / RES); g.globalAlpha = 1;
}
let puff = null; const mist = (x, y, w, h, a) => { puff ??= on(sheetOf(128, 128), () => glowAt(64, 64, 64, C.water.mist)); g.globalAlpha = a; g.drawImage(puff, x - w, y - h, 2 * w, 2 * h); g.globalAlpha = 1; };
const glowAt = (x, y, r, c) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${c},1)`); s.addColorStop(0.5, `rgba(${c},.42)`); s.addColorStop(1, `rgba(${c},0)`); g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r); };

// ---- reeds in bunches that sway, drawn once
const REEDS = [], REEDAT = [[8, 0], [42, 0], [82, 0], [122, 0], [548, 6], [585, 0], [620, 8], [655, 0], [690, 4]]; function reeds(w) {
  if (!REEDS.length) { seed(44); for (let b = 0; b < 9; b++) { const right = b > 3; REEDS.push(on(sheetOf(140 * RES, 252 * RES), () => { g.scale(RES, RES); for (let i = 0; i < (right ? 17 : 13); i++) { const x = 70 + off(36), h = right ? 78 + rnd() * 92 : 46 + rnd() * 88, k = off(15), p = [[x, 254], [x + k * 0.25, 252 - h * 0.6], [x + k, 252 - h]], far = i % 3 === 0; fill(limb(p, [1.25, 1, 0.45]), far ? "#101a22" : "#04070a"); if (i % 3 === 1) line(thru(p).slice(4).map(([a, y]) => [a + (right ? -0.9 : 0.9), y]), 0.55, COLD, 0.3, 1);
    if (rnd() < 0.32) { const q = [x + k, 252 - h]; fill(limb([[q[0], q[1] + 1], [q[0] + k * 0.05, q[1] - 9], [q[0] + k * 0.1, q[1] - 18]], [2.1, 2.7, 1.9]), "#150f0b"); line(seg([q[0] + (right ? -1.7 : 1.7), q[1] - 2], [q[0] + k * 0.08 + (right ? -1.8 : 1.8), q[1] - 15]), 0.6, "#a98a68", 0.4, 1); line(seg([q[0] + k * 0.1, q[1] - 18], [q[0] + k * 0.2, q[1] - 28]), 0.8, "#1a140f", 1, 1); }
    if (rnd() < 0.62) { const q = off(1) > 0 ? 1 : -1, m = 0.35 + rnd() * 0.4, e = 18 + rnd() * 20, leaf = [[x, 252], [x + q * e * 0.16, 252 - h * m * 0.7], [x + q * e * 0.55, 252 - h * (m + 0.1)], [x + q * e, 252 - h * (m + 0.1 - rnd() * 0.16) + e * 0.12]]; fill(limb(leaf, [0.8, 1.5, 1.1, 0.2]), "#060b0f"); if (rnd() < 0.5) line(thru(leaf).slice(8).map(([a, y]) => [a, y - 0.9]), 0.5, COLD, 0.24, 1); } } })); } }
  // bent in six pieces, the more the higher
  REEDS.forEach((c, i) => { const [x, y] = REEDAT[i], a = Math.sin(w * 0.5 + i * 0.9) * 0.022 + Math.sin(w * 1.3 + i * 2) * 0.008 - BEND[i].a * 1.5, n = Math.abs(a) < 0.05 ? 1 : 7, hh = c.height / n; let ox = 0; for (let j = 0; j < n; j++) { const H = 252 / n, q = n === 1 ? a : a * (0.12 + (1.76 * (j + 0.5)) / n), yb = 706 + y - j * H; g.save(); g.transform(1, 0, q, 1, x + ox, yb); g.drawImage(c, 0, c.height - (j + 1) * hh, c.width, hh, -70, -H - 0.2, 140, H + 0.4); g.restore(); ox -= q * H; } });
}
// ---- light on the water. Every glint is a small lens with soft ends, one of six shapes, and is there while the wave under it leans the right way
const SPARKS = {}; function sparks(tint) { return (SPARKS[tint] ??= Array.from({ length: 6 }, (_, k) => { const W = 112, H = 22, c = sheetOf(W, H), x = c.getContext("2d"), im = x.createImageData(W, H), [R, G, B] = tint.split(",").map(Number); for (let i = 0; i < W; i++) { const u = (i / (W - 1)) * 2 - 1, t = 1 - u * u, half = H * 0.33 * Math.pow(t, 1.15) * (0.62 + 0.7 * noise(i * 0.06 + k * 11, k)), mid = H / 2 + (noise(i * 0.035 + k * 5, k + 40) - 0.5) * H * 0.34 * t; for (let j = 0; j < H; j++) { const d = Math.abs(j + 0.5 - mid) / Math.max(0.4, half), n = (j * W + i) * 4; im.data[n] = R; im.data[n + 1] = G; im.data[n + 2] = B; im.data[n + 3] = 255 * soft(1.5 - d, 0, 1) * Math.min(1, t * 1.9); } } x.putImageData(im, 0, 0); return c; })); }
const { ivory: IVORY, blue: BLUE, ember: EMBER, frost: FROST } = C.water;
const spark = (set, k, x, y, l, h, a) => { if (a < 0.012) return; g.globalAlpha = a > 1 ? 1 : a; g.drawImage(set[k], x - l / 2, y - h / 2, l, h); };
/** How the lake leans towards you at a point: waves that never stop, close together far away. */
const swell = (x, y, w) => { const p = (y - 436) / 130, X = (x - 350) / (46 * p), Z = 5.2 / p; return 0.5 * Math.sin(X * 0.8 + Z * 3.1 + w * 0.75) + 0.34 * Math.sin(X * -1.5 + Z * 5.3 + w * 1.1) + 0.27 * Math.sin(X * 2.7 + Z * 2.1 - w * 1.5); };
// the moon in the water: how much of its light, and how blue, reaches each part of the lake, as a small table over its place there
const GC = 72, GR = 44, WIDTH = 420, DEEP = 236, LUM = new Float32Array(GC * GR), COOL = new Float32Array(GC * GR);
let blur = null;
function silver(r, { data: d, width: N }) {
  const x2 = (blur ??= sheetOf(GC, GR)).getContext("2d"), im = x2.createImageData(GC, GR);
  for (let j = 0; j < GR; j++) { const y = ((j + 0.5) / GR) * DEEP, k = y / 190, v = clamp(1 - 2 * k, -0.97, 0.97), past = Math.max(0, k - 1), half = r * (0.5 + 0.34 * Math.min(1.1, k)), chord = Math.max(0.3, Math.sqrt(1 - v * v));
    for (let i = 0; i < GC; i++) { const u = (((i + 0.5) / GC - 0.5) * WIDTH) / half, q = Math.abs(u) / chord, s = clamp(u, -chord * 0.95, chord * 0.95); let R = 0, B = 0, n = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const px = Math.round(((s + a * 0.022 + 1) / 2) * N), py = Math.round(((v + b * 0.022 + 1) / 2) * N), m = (clamp(py, 0, N - 1) * N + clamp(px, 0, N - 1)) * 4; if (!d[m + 3]) continue; R += d[m]; B += d[m + 2]; n++; } R /= n || 1; B /= n || 1;
      const light = B > R * 1.08 ? clamp((B - 20) / 175) : Math.pow(clamp((R - 20) / 175), 0.7), cell = j * GC + i, fade = (q < 1 ? 1 : Math.exp(-(q - 1) * 3.4)) * Math.exp(-past * 7); LUM[cell] = light * fade; COOL[cell] = B > R * 1.08 ? 1 : 0; const e = cell * 4, in2 = soft(1.5 - q, 0, 1) * Math.exp(-past * 12) * soft(k, 0, 0.12); im.data[e] = mix(20, R, 0.9); im.data[e + 1] = mix(20, (R + B) / 2, 0.9); im.data[e + 2] = mix(28, B, 0.9); im.data[e + 3] = 255 * light * in2 * (1 - 0.62 * Math.min(1, k)); } }
  x2.putImageData(im, 0, 0);
}
const PATH = (() => { seed(21); const o = []; for (let y = 459.5; y < 458 + DEEP; ) { const k = (y - 458) / DEEP, l = mix(9, 46, Math.pow(k, 0.85)), n = Math.ceil((mix(96, 190, k)) / (l * 0.72)); for (let i = -n; i <= n; i++) o.push([(i + off(0.5)) * l * 0.72, y + off(0.6 + k * 2.6), l * (0.55 + rnd() * 0.85), mix(1.1, 5.6, k) * (0.6 + rnd() * 0.7), Math.floor(rnd() * 6), off(0.3), k]); y += 1.7 + 4.3 * k + rnd() * (0.4 + k); } return o; })();
function inWater(M, r, w, t) {
  const cold = sparks(BLUE), pale = sparks(IVORY); g.globalAlpha = 0.3; g.imageSmoothingQuality = "high"; g.drawImage(blur, M[0] - WIDTH / 2, 458, WIDTH, DEEP);
  for (const [dx, y, l, h, k, odd, deep] of PATH) { let x = M[0] + dx, lean = odd; if (stir) { const [, sx, sy] = wave(x - slide(y), y); x += clamp(sx * 46, -40, 40); lean += clamp(sy * 9, -1.2, 1.2) - Math.abs(sx) * 2; } const i = ((x - M[0]) / WIDTH + 0.5) * GC, j = ((y - 458) / DEEP) * GR; if (i < 0 || i >= GC) continue; const cell = (j | 0) * GC + (i | 0), lum = LUM[cell]; if (lum < 0.02) continue;
    const cool = COOL[cell], half = r * (0.5 + 0.34 * deep), out = cool ? Math.abs(dx) / (half * 1.15) : Math.abs(dx - half * t) / (half * (1.15 - 0.6 * t)), b = soft(swell(x, y, w) + lean + mix(0.5, -0.5, soft(out, 0.1, 1.25)), -0.3, 0.75); if (b > 0.02) spark(cool ? cold : pale, k, x, y, l * (0.5 + 0.65 * b), h * (0.4 + 0.8 * b), lum * b * (0.98 - 0.3 * deep)); }
  g.globalAlpha = 1;
}
/** The lantern's light in the water: a loose column under it, and a few glints around. */
const EMBERS = (() => { seed(31); const o = []; for (let i = 0; i < 27; i++) for (let j = 0; j < 3; j++) o.push([(rnd() + rnd() + rnd() - 1.5) * (7 + i * 0.95), 6 + i * (2.9 + i * 0.045) + off(1), (8 + i * 0.35) * (0.6 + rnd() * 0.8), (1 + i * 0.075) * (0.7 + rnd() * 0.6), Math.floor(rnd() * 6), off(0.35), 1 - i / 28]); for (let i = 0; i < 70; i++) { const q = rnd() * TAU, m = 0.25 + Math.sqrt(rnd()) * 0.9; o.push([Math.cos(q) * m * 92, 14 + Math.sin(q) * m * 26, 10 + rnd() * 14, 1 + rnd() * 0.9, Math.floor(rnd() * 6), -0.5 + off(0.3), 0.5 * clamp(1.25 - m)]); } return o; })();
function ember(X, Y, s, w, a) { const warm = sparks(EMBER); for (const [dx, dy, l, h, k, odd, str] of EMBERS) { let x = X + dx * s, lean = odd; const y = Y + dy * s; if (stir) { const [, sx, sy] = wave(x - slide(y), y); x += clamp(sx * 52, -34, 34); lean += clamp(sy * 9, -1, 1.2); } const b = soft(swell(x, y, w * 1.25) + lean + 0.45, -0.35, 0.7); if (b > 0.03) spark(warm, k, x, y, l * s * (0.55 + 0.6 * b), h * s * (0.5 + 0.75 * b), a * str * b); } g.globalAlpha = 1; }
/** The waves themselves: thin lenses of light that lie along their backs, warm where the lantern reaches. They shine where a wave leans to you or away, and not at its sides. */
function crests(left, lamp) {
  if (!stir) return; const cold = [], warm = [];
  for (let j = 2; j < GY - 2; j += j < 30 ? 1 : 2) { const near = j / GY, least = 0.026 * (1 + 2.2 * (1 - near) ** 2), y0 = 456 + j * 2.5, par = slide(y0), step = 2 + Math.round(near * 2); for (let i = 2 + (j % step); i < GX - 2; i += step) { const n = j * GX + i, h = HI[n], a = (HI[n + 1] - HI[n - 1]) / 8, b = (HI[n + GX] - HI[n - GX]) / 5, s = Math.abs(b) * 5 * (b > 0 ? 1 : 0.4) - least; if (s <= 0) continue;
    const m = Math.hypot(a, b) || 1, lie = Math.abs(b) / m, chance = LAT[(n * 7) & 65535]; if (lie < 0.42) continue; const l = (4.5 + near * 9) * (0.55 + 0.9 * chance) * soft(lie, 0.38, 0.95), q = Math.sign(b), tx = ((-b * q) / m) * l, ty = ((a * q) / m) * l * 0.85, w = Math.min(0.5 + near * 1.5, 0.12 + s * (7 + 6 * near)) * (0.6 + 0.7 * chance), x = i * 4 - 50 + par + (chance - 0.5) * 5, y = y0 - h * 2.6 + (LAT[(n * 13) & 65535] - 0.5) * 2; (lamp && Math.hypot(x - lamp[0], (y0 - lamp[1]) * 1.3) < 84 + 46 * chance ? warm : cold).push(x - tx, y - ty, x, y - w, x + tx, y + ty, y + w); } }
  for (const [p, c, a] of [[cold, C.water.crest, mix(0.5, 0.82, left)], [warm, C.water.warmCrest, 0.82]]) { if (!p.length) continue; g.fillStyle = c; g.globalAlpha = a; g.beginPath(); for (let i = 0; i < p.length; i += 7) { g.moveTo(p[i], p[i + 1]); g.quadraticCurveTo(p[i + 2], p[i + 3], p[i + 4], p[i + 5]); g.quadraticCurveTo(p[i + 2], p[i + 6], p[i], p[i + 1]); } g.fill(); } g.globalAlpha = 1;
}


/** `t`: how much of the time is gone. `w`: seconds of the scene's own small movements. */
const R = 152;
/** With less motion only the boat may move, back to its place: this is its own time. */
let oars = 0;
let crew = null, rower = null, CREW = 2, sky = null, shore = null;
const lateAt = (t) => soft(t, 0.62, 1);
/** The sky behind the moon. With less moon there are more stars, and at the end the Milky Way: painted again when the time has moved a little, so that one sheet is enough. */
function skyAt(t) {
  const key = t < 0.35 ? 0 : Math.round(t * 400) / 400; if (sky?.key === key) return sky.c; const late = lateAt(key), more = soft(key, 0.35, 1) * 0.95, old = sky?.c, over = (a, draw) => { const c = layer(-50, 450, draw); g.globalAlpha = a; lay(c, -50); g.globalAlpha = 1; };
  const all = () => {
    paper(C.sky.paper); g.fillStyle = grad(0, 0, 0, 450, [0, C.sky.high], [0.6, C.sky.middle], [1, C.sky.low]); g.fillRect(-50, -50, 800, 530); stars(260, 3, 400, 0.9); g.save(); g.beginPath(); g.rect(-50, -50, 50, 500); g.rect(700, -50, 50, 500); g.rect(0, -50, 700, 50); g.clip(); g.translate(-50, -50); g.scale(8 / 7, 8 / 7); stars(300, 5, 420, 0.9); g.restore();
    if (more) over(more, () => { g.translate(-50, -50); g.scale(8 / 7, 8 / 7); stars(420, 61, 410, 0.9); });
    if (late) over(late * 0.75, () => { seed(91); for (let i = 0; i < 24; i++) { const u = i / 23; glow(mix(-40, 740, u), mix(330, 20, u) + off(18), 70 + rnd() * 50, i % 3 ? C.sky.way : C.sky.way2, 0.12); } for (let i = 0; i < 2100; i++) { const u = rnd(), v = (rnd() + rnd() + rnd() - 1.5) * 62; g.globalAlpha = 0.14 + rnd() * 0.5; g.fillStyle = rnd() < 0.25 ? "#ffdcc0" : "#dbe5ff"; const s = rnd() < 0.05 ? 1.7 : 0.9; g.fillRect(mix(-50, 750, u) + v * 0.4, mix(335, 15, u) + v, s, s); } });
  };
  sky = { key, c: old ? on(old, () => { g.scale(RES, RES); g.translate(50, 50); all(); }) : layer(-50, 480, all) }; return sky.c;
}
/** `t`: how much of the time is gone. `w`: seconds of the scene's own small movements. */
function moonLake(t, w) {
  const r = R, left = 1 - t, late = lateAt(t), M = [350 - EYE.x * 7, 228 - EYE.y * 3];
  near(3, () => {
    lay(skyAt(t), -50);
    // a few stars twinkle
    seed(64); for (let i = 0; i < 22; i++) { const x = rnd() * 700, y = rnd() * 330, q = 0.5 + 0.5 * Math.sin(w * (0.8 + rnd() * 1.6) + rnd() * 9); g.globalAlpha = (0.25 + 0.6 * q) * (i < 16 ? 1 : late); g.fillStyle = "#eaf2ff"; g.beginPath(); g.arc(x, y, 0.9 + q * 0.6 + late * 0.3, 0, TAU); g.fill(); } g.globalAlpha = 1;
  });
  // the glow stands where the light is, and at the end only along the last edge
  glow(M[0] + r * 0.5 * t, M[1], 340, C.moon.glow, 0.34 * left + 0.02 + late * 0.05); g.fillStyle = C.moon.disc; g.beginPath(); g.arc(...M, r - 0.6, 0, TAU); g.fill(); const last = soft(t, 0.72, 0.95) * (1 - 0.6 * soft(t, 0.97, 1)), edge = g.createLinearGradient(M[0] + r * 0.44, M[1] - r * 0.11, M[0] + r * 0.971, M[1] - r * 0.238), along = (k, s, out) => { g.globalAlpha = k; g.lineWidth = s; g.beginPath(); g.arc(...M, r + out, -1.59, 1.11); g.stroke(); }; edge.addColorStop(0, C.moon.edgeEnds); edge.addColorStop(1, C.moon.edge);
  if (last > 0) { g.strokeStyle = edge; for (let i = 1; i < 19; i++) along(0.03 * last * (1 - i / 19), i * i * 0.24, i * i * 0.11); g.globalAlpha = 1; }
  g.drawImage(moon.plate, M[0] - r, M[1] - r, 2 * r, 2 * r);
  if (last > 0) { g.strokeStyle = edge; along(0.5 * last, 1, -0.9); along(0.16 * last, 2.8, -1.4); g.globalAlpha = 1; }
  held(HELD.clouds, [0, 20, 700, 400], turn % 3 === 0, () => clouds(w, M, r, t, left));
  // at the end a little light stays along the hills
  if (late > 0) { g.globalAlpha = late; g.fillStyle = grad(0, 300, 0, 452, [0, "rgba(70,104,128,0)"], [1, "rgba(86,124,146,.34)"]); g.fillRect(0, 300, 700, 152); g.globalAlpha = 1; }
  near(13, () => lay((shore ??= layer(SHORE(), 750, lakeBed)), SHORE()));
  if (late > 0) { g.globalAlpha = late * 0.5; g.fillStyle = grad(0, 452, 0, 620, [0, "rgba(74,106,130,.5)"], [1, "rgba(74,106,130,0)"]); g.fillRect(0, 456 + lift(452), 700, 165); g.globalAlpha = 1; seed(65); for (let i = 0; i < 46; i++) { const x = rnd() * 700, y = 470 + Math.pow(rnd(), 1.4) * 200, a = (0.25 + 0.45 * rnd()) * (0.6 + 0.4 * Math.sin(w * (0.7 + rnd()) + i)), v = wave(x, y); spark(sparks(FROST), i % 6, x + slide(y) + v[1] * 30, y, 4 + rnd() * 6, 1.3 + rnd() * 0.7, a * late * 1.2); } g.globalAlpha = 1; }
  g.save(); g.translate(0, lift(560)); held(HELD.pool, [90, 450, 520, 250], turn % 2 === 0, () => inWater(M, r, w, t));
  const b = BOAT, lampAt = b.seen > 0.05 ? [b.x + slide(b.y) + Math.cos(b.th ?? 0) * 57 * b.s, b.y + 20] : null, frost = sparks(FROST);
  // the rest of the lake: long quiet strokes, more of them lit towards the moon
  seed(22); for (let i = 0; i < 130; i++) { const k = Math.pow(rnd(), 1.5), y = 458 + k * 234, l = (14 + k * 88) * (0.6 + rnd() * 0.7), x = (rnd() * 860 + w * (1 + rnd() * 2)) % 860 - 130 + slide(y) + l / 2, c = clamp(1 - Math.abs(x - M[0]) / 230), q = 0.5 + 0.5 * soft(swell(x, y, w * 0.8) + off(0.4), -0.5, 0.7), v = stir ? wave(x, y) : null; spark(frost, i % 6, x + (v ? v[1] * 20 : 0), y - (v ? v[0] * 3 : 0), l, 0.9 + k * 1.1, (0.16 + c * left * 0.34 + late * 0.07) * q * (1 - 0.4 * k)); } g.globalAlpha = 1;
  crests(left, lampAt); g.restore();
  const haze = soft(t, 0.56, 0.66) * (1 - soft(t, 0.78, 0.86));
  if (b.seen > 0.01) aboard(b, w + oars, left, late);
  // mist on the water; while he is away it is thick where he went in and where he comes out. The wind takes some of it along
  near(15, () => { seed(25); for (let i = 0; i < 16; i++) { const x = (((rnd() * 900 + w * (1.2 + rnd() * 2) + SKYWIND[5].ox * 0.3) % 900) + 900) % 900 - 100, y = 446 + rnd() * 26; mist(x, y, 90 + rnd() * 120, 14 + rnd() * 10, 0.16); } for (let i = 0; i < 11; i++) { const x = 30 + i * 47 + Math.sin(w * 0.13 + i) * 18; mist(x, 468 + off(12), 90 + rnd() * 50, 22 + rnd() * 14, haze * 0.3); } });
  if (b.seen > 0.01 && b.seen < 0.95 && lampAt) glow(lampAt[0], b.y - 26 + lift(b.y), 46, C.boat.lampInMist, 0.3 * soft(b.seen, 0, 0.3));
  near(40, () => reeds(w));
}
function aboard(b, w, left, late) {
  const s = b.s, seen = b.seen, x = b.x + Math.sin(w * 0.31) * 2.5 + slide(b.y), y = b.y + Math.sin(w * 0.9) * 1.3 * s - b.heave + lift(b.y), roll = Math.sin(w * 0.75 + 1) * 0.022 + b.roll;
  // drawn on a sheet of its own, larger than it stands, so that mist can thin it and the water mirror it
  crew ??= sheetOf(200 * CREW, 150 * CREW); if (!quiet || turn % 2 || !rower || b.row > 0.01 || b.hold > 0.01 || Math.abs(b.vth) > 0.01) on(crew, () => { g.setTransform(CREW, 0, 0, CREW, 100 * CREW, 100 * CREW); g.rotate(roll); rower = { roll, ...boat(b, w, left) }; }); const at = rower; g.globalAlpha = 1;
  const turnBy = ([a, v]) => [a * Math.cos(at.roll) - v * Math.sin(at.roll), a * Math.sin(at.roll) + v * Math.cos(at.roll)], lamp = turnBy(at.lamp), L = [x + lamp[0] * s, y + lamp[1] * s];
  // its mirror, in strips that slide, and more where a wave runs
  g.save(); g.translate(x, y + 3 * s); g.scale(s, -s); for (let i = 0; i < 30; i++) { const yy = 1 + i * 1.9, v = wave(b.x, b.y + (6 + yy) * s), e = swell(x, y + yy * s * 2, w); g.globalAlpha = 0.54 * seen * (1 - i / 31); g.drawImage(crew, 0, clamp(103.4 - i * 2.3 + v[2] * 15 + e * 0.9, 0, 147.5) * CREW, 200 * CREW, 2.3 * CREW, -100 + e * (0.8 + i * 0.16) + clamp(v[1] * 46, -24, 24), -yy - 1.95, 200, 2); } g.restore();
  ember(L[0], y + 4 * s, s, w, (0.72 + late * 0.14) * seen * at.lit);
  // rings where the oar or the float touches, and the wake
  const rings = (px, py, n, sp, a) => { for (let i = 0; i < n; i++) { const u = (w * sp + i / n) % 1, R = 3 + u * 20; g.globalAlpha = a * (1 - u) * seen; g.strokeStyle = "#b9cede"; g.lineWidth = 0.9; g.beginPath(); g.ellipse(x + px * s, y + py * s, R * s, R * 0.26 * s, 0, 0, TAU); g.stroke(); } g.globalAlpha = 1; }, c = Math.cos(b.th), frost = sparks(FROST);
  if (at.blade) rings(at.blade[0], 15, 2, 0.8, 0.6); if (at.float) rings(at.float[0], 13, at.bite ? 3 : 2, at.bite ? 0.9 : 0.22, at.bite ? 0.7 : 0.35); if (b.row > 0.1) for (let i = 0; i < 9; i++) spark(frost, i % 6, x + c * s * (-60 - i * 11), y + (7 + (i % 2 ? 1 : -1) * i * 1.3 + Math.sin(w * 1.4 + i) * 0.5) * s, (20 + i) * s, 1.5 * s, 0.5 * b.row * Math.abs(c) * seen * (1 - i / 10)); g.globalAlpha = 1;
  glow(...L, (82 + late * 34) * s, C.boat.lamp, (0.62 + late * 0.12) * at.lit * seen); g.globalAlpha = seen; g.drawImage(crew, x - 100 * s, y - 100 * s, 200 * s, 150 * s); g.globalAlpha = 1; glow(...L, 20 * s, C.boat.flame, 0.8 * at.lit * seen);
}

// ---- the pointer. Over the sky it is wind, over the lake a hand in the water, on the boat a grip
const onBoat = (x, y) => BOAT.seen > 0.25 && Math.abs(x - BOAT.x - slide(BOAT.y)) < 62 * BOAT.s + 6 && y > BOAT.y - 50 * BOAT.s && y < BOAT.y + 16 * BOAT.s + 4;
function moved({ x, y, time }, calm, clock) {
  const dt = clamp((time - HAND.at) / 1000, 0.004, 0.08), fresh = HAND.here && time - HAND.at < 160, vx = fresh ? (x - HAND.x) / dt : 0, vy = fresh ? (y - HAND.y) / dt : 0, v = Math.hypot(vx, vy), from = [HAND.x, HAND.y]; Object.assign(HAND, { x, y, at: time, here: true });
  if (!calm) { EYE.tx = clamp((x - 350) / 350, -1, 1); EYE.ty = clamp((y - 350) / 350, -1, 1); }
  if (BOAT.held) { BOAT.held = { x: x - slide(BOAT.y) + BOAT.grip[0], y: y + BOAT.grip[1] }; return; }
  if (!fresh) return;
  if (y > 458) { if (calm && !HAND.down) return; const n = Math.min(12, Math.max(1, Math.round(Math.hypot(x - from[0], y - from[1]) / 9))), f = clamp(v / 2600, 0.01, 0.2) * (HAND.down ? 2.6 : 1); if (v > 15) for (let i = 1; i <= n; i++) dip(mix(from[0], x, i / n) - slide(y), mix(from[1], y, i / n) - lift(y), HAND.down ? 3.4 : 2.6, (i % 2 ? 1 : -0.55) * f * (n > 3 ? 0.8 : 1)); }
  else if (v > 120 && !calm) { const blow = Math.min(v, 2600); gust = clamp(gust + vx * 0.03, -420, 420); SKYWIND.forEach((s, b) => { const [cx, cy] = cloudAt(b, clock); let near = 0; for (let i = 0; i < 10; i++) { const dx = cx + 20 + i * 54 - x, dy = cy + 45 + s.y[i] - y, q = Math.exp(-((dx / 110) ** 2) - (dy / 60) ** 2); near = Math.max(near, q); s.vy[i] += q * (vy * 0.06 + (Math.sign(dy) || 1) * blow * 0.03 + (vx * dx * 0.0005)); } s.v = clamp(s.v + vx * 0.02 * near + vx * 0.0015, -240, 240); }); }
}
function pressed() {
  HAND.down = true; const { x, y } = HAND;
  if (onBoat(x, y)) { const bx = BOAT.x + slide(BOAT.y); BOAT.grip = [bx - x, BOAT.y - y]; BOAT.held = { x: BOAT.x, y: BOAT.y }; dip(BOAT.x, BOAT.y + 6, 5, 0.2); return; }
  if (y > 458) { dip(x - slide(y), y - lift(y), 4.2, -1.5); const dx = BOAT.x + slide(BOAT.y) - x, dy = BOAT.y - y, d = Math.hypot(dx, dy * 2); if (d < 190 && BOAT.seen > 0.25) { const f = 46 * (1 - d / 190); BOAT.vx += (dx / (d || 1)) * f; BOAT.vy += (dy / (d || 1)) * f * 0.5; BOAT.idle = 0; } }
}

/** Opens the drawing (../scene.ts). */
export function open(canvas, { calm, size }) {
  const X = canvas.getContext("2d");
  let at = 0, clock = 40, last = NaN, drawn = -1e9, owed = 0, px = 0, asked = 0, stale = true, far = true, work = null, digging = null;
  const sheets = () => { RES = px / 700; CREW = RES > 1.9 ? 3 : RES < 0.75 ? 1.5 : 2; shrink = RES < 1 ? "high" : "low"; const knit = RES < 1 ? Math.max(0.9, RES * 1.5) : 1.7; if (knit !== KNIT) { KNIT = knit; for (const k of SKEINS) Object.assign(k, { a: null, b: null, n: NaN, work: null, next: null, spare: null }); } REEDS.length = 0; sky = shore = veil = crew = actor = rower = null; HELD.clouds = {}; HELD.pool = {}; };
  const resize = (n, now = performance.now()) => { n = clamp(Math.round(n), 64, 2048); if (n === px) return; canvas.width = canvas.height = px = n; asked = now; stale = true; };
  /** Enough dots for the moon at this size, and in a small picture fewer lines, further apart: closer than three dots they run into each other. A coarse one is made in a moment and stands in until the fine one is ready. */
  const COARSE = 240, fine = () => (px > 560 ? 760 : 380), lines = () => (px > 800 ? 1 : px > 560 ? 1.5 : px > 420 ? 2 : px > 300 ? 2.6 : 3.4), plateOf = (t) => engrave(moon.ground, Math.PI * t, { earth: mix(0.1, 0.42, lateAt(t)), open: mix(1, 2.8, soft(t, 0.72, 0.98)), lines: mix(0.62, 0.2, soft(t, 0.74, 0.94)) });
  const hang = (img) => { silver(R, img); if (moon.plate?.width !== img.width) moon.plate = sheetOf(img.width, img.width); moon.plate.getContext("2d").putImageData(img, 0, 0); moon.at = work.at; work = null; };
  /** Is the moon that hangs there not yet the one of this time, or not fine enough? */
  const unfinished = () => !!work || !!digging || moon.at !== Math.round(at * 400) / 400 || moon.ground.N !== fine() || moon.ground.wide !== lines();
  /** The moon is cut anew when the time has moved a little: at once after a jump, or else a strip with each picture. */
  const cut = () => {
    const to = Math.round(at * 400) / 400, go = () => ((work = { at: to, go: plateOf(to) })); moon.ground ??= finish(moonGround(COARSE, lines()));
    if ((moon.ground.N !== fine() || moon.ground.wide !== lines()) && !digging) digging = moonGround(fine(), lines());
    if (Math.abs(moon.at - to) > 0.012) { go(); hang(finish(work.go)); return true; }
    if (!work && moon.at !== to) go(); if (work) { const n = work.go.next(); if (n.done) hang(n.value); return true; }
    if (!digging) return false; const until = performance.now() + 9; for (;;) { const n = digging.next(); if (n.done) { moon.ground = n.value; digging = null; go(); break; } if (performance.now() > until) break; } return true;
  };
  resize(size); sheets();
  return {
    to(p) { p = clamp(p); if (p === at) return; if (Math.abs(p - at) > 0.012 || calm) far = true; at = p; stale = true; },
    size: (n) => resize(n),
    /** As many pictures as are asked for while something you started still moves, about twenty a second while it is only the night that does; with less motion, none at all then. */
    frame(now) {
      const d = clamp(now - last || 0, 0, 100) / 1000, busy = astir(), resting = !stale && !busy && !unfinished(); if (resting && calm) { last = now; return false; }
      if (resting && now - drawn < 38) return true; last = now;
      if (!calm) clock += d; else if (BOAT.row) oars += d;
      if (far) { Object.assign(BOAT, { roll: 0, vroll: 0, heave: 0 }); live(1 / 60, at, clock, true); far = false; owed = 0; if (calm && !stir) { for (const r of BEND) r.a = r.v = 0; for (let i = 0; i < 240; i++) live(1 / 60, at, clock, true); } }
      owed = Math.min(owed + d, 0.1); while (owed >= 1 / 60) { live(1 / 60, at, clock, false); owed -= 1 / 60; }
      if (RES !== px / 700 && (now - asked > 250 || Math.abs(RES / (px / 700) - 1) > 0.3)) sheets();
      if (!resting) HELD.clouds.stale = HELD.pool.stale = true; quiet = resting; turn++; if (calm && !astir()) oars = 0; const waits = RES !== px / 700; cut(); g = X; g.imageSmoothingQuality = shrink; g.setTransform(px / 700, 0, 0, px / 700, 0, 0); g.globalAlpha = 1; hurry = calm; moonLake(at, clock); spin(d);
      stale = false; drawn = now; return !calm || unfinished() || waits || astir();
    },
    unfinished: () => unfinished() || RES !== px / 700,
    touch(t) {
      if (t.do === "move" || t.do === "down") { moved(t, calm, clock); if (t.do === "down") pressed(); stale ||= calm; return BOAT.held ? "grabbing" : onBoat(t.x, t.y) ? "grab" : ""; }
      HAND.down = false; BOAT.held = null; if (t.do === "leave" || t.kind !== "mouse") { HAND.here = false; EYE.tx = EYE.ty = 0; } stale ||= calm; return t.do === "up" && t.kind === "mouse" && onBoat(t.x, t.y) ? "grab" : "";
    },
    close() { sky = shore = veil = crew = actor = rower = blur = puff = null; REEDS.length = 0; Object.assign(moon, { ground: null, plate: null, at: -1 }); for (const k of SKEINS) Object.assign(k, { a: null, b: null, n: NaN, work: null, next: null, spare: null }); },
  };
}
