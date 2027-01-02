/**
 * The man in his circle, drawn with the pen. His hand, then his foot, goes round with the time; where it has passed, the page comes to life: first
 * the lines, then ink and tone, until a whole movement beats behind him. Every wheel is turned by another.
 * Layers, from the back: the ground (page and clock plate), the wheels, `cover` (the plates over them and what is still paper), the wheels that are only
 * lines yet, `front` (bezel and man). At rest only the wheels are drawn, and only the places where something moves.
 */
// ---- the colours, all in one place: a style would change these
const LOOK = {
  page: "#241c13", disc: "#2b2014", blot: "10,7,4", warm: "120,84,40", fox: "#8a5f2c", // the paper, its stains
  pen: "#e9d3a6", chalk: "#c9733a", ink: "#1a110a", hot: "#ee9445", hotGlow: "255,160,80", // lines on the page; ink on things; where the time is
  plate: "#1d150d", plateLine: "#b08a58", sink: "#0c0805",
  // what the wheels are made of: in the light, in between, in the shade
  ochre: [[206, 178, 130], [158, 127, 84], [88, 66, 42]], bone: [[214, 200, 170], [172, 154, 122], [98, 84, 64]], clay: [[190, 146, 116], [143, 100, 76], [78, 52, 40]], slate: [[176, 170, 152], [116, 112, 98], [60, 57, 48]],
  plates: [[222, 202, 164], [184, 160, 122], [140, 116, 84], [98, 78, 55], [60, 46, 32], [34, 25, 17]], // the cocks over them
  bezel: [[228, 208, 168], [190, 164, 120], [146, 120, 84], [102, 80, 55], [64, 48, 33], [32, 23, 16]], inlay: "#f3c983",
  ruby: ["#c98a84", "#8c3138", "#3d1218"], spring: ["#211d17", "#7d7c6e", "#bdb9a4"], hair: "#b9b8a4",
  body: [[214, 180, 138], [194, 157, 115], [163, 127, 90], [128, 97, 67], [95, 70, 48], [70, 50, 34]], linen: [[214, 192, 154], [198, 174, 134], [172, 146, 107], [138, 112, 78], [106, 83, 56], [82, 62, 41]], bodyInk: "#23130a", bodyEdge: "#ffe9c4",
};
const TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), deg = (d) => (d / 360) * TAU;
const soft = (v, a, b) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
const rgb3 = (a, b, k) => a.map((v, i) => Math.round(mix(v, b[i], k))), css = (c, a = 1) => `rgba(${c.join()},${a})`;
// a dice that falls the same way for the same seed: a line stays where it was drawn while the time moves
let dice = 1; const seed = (n) => { dice = (n * 2654435761) >>> 0 || 1; };
const rnd = () => { dice = (dice + 0x6d2b79f5) >>> 0; let x = Math.imul(dice ^ (dice >>> 15), 1 | dice); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const off = (n) => (rnd() - 0.5) * 2 * n;
/** Where it draws now; the side of the picture in pixels; what is kept between pictures. */
let g, SIZE = 1000, kept = {};
const MID = [350, 350], RAD = 250, LAMP = [-0.62, -0.57, 0.54];

// ---- a curve through points, and the strokes a hand makes of it
function thru(p, closed = false) {
  const n = p.length, out = [], m = closed ? n : n - 1, at = (i) => closed ? p[(i + n) % n] : p[clamp(i, 0, n - 1)];
  for (let i = 0; i < m; i++) { const [z, a, b, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)], c = Math.max(4, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let j = 0; j < c; j++) { const u = j / c, u2 = u * u, u3 = u2 * u, h = (k) => 0.5 * (2 * a[k] + (b[k] - z[k]) * u + (2 * z[k] - 5 * a[k] + 4 * b[k] - e[k]) * u2 + (3 * a[k] - z[k] - 3 * b[k] + e[k]) * u3); out.push([h(0), h(1)]); } }
  out.push(closed ? out[0] : p[n - 1]); return out;
}
const ring = (x, y, r, a = 0, b = TAU, ry = r) => { const n = Math.max(12, Math.ceil(Math.abs(b - a) * r / 4)); return Array.from({ length: n + 1 }, (_, i) => { const q = mix(a, b, i / n); return [x + Math.cos(q) * r, y + Math.sin(q) * ry]; }); };
function pen(p, w, c, a = 0.85, passes = 2) {
  g.strokeStyle = c; g.lineCap = g.lineJoin = "round";
  for (let k = 0; k < passes; k++) { const dx = off(0.9), dy = off(0.9), f = rnd() * 9;
    for (let i = 1; i < p.length; i += 3) { g.beginPath(); const e = Math.min(p.length - 1, i + 3); for (let j = i - 1; j <= e; j++) { const n = Math.sin(j * 0.31 + f) * 0.7, x = p[j][0] + dx + n, y = p[j][1] + dy + Math.cos(j * 0.23 + f) * 0.7; j === i - 1 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.lineWidth = w * (0.7 + rnd() * 0.5) * (k ? 0.6 : 1); g.globalAlpha = a * (0.65 + rnd() * 0.35) * (k ? 0.55 : 1); g.stroke(); } }
  g.globalAlpha = 1;
}
const poly = (p) => { p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); }, path = (p) => { g.beginPath(); poly(p); };
const fill = (p, c, a = 1) => { path(p); g.globalAlpha = a; g.fillStyle = c; g.fill(); g.globalAlpha = 1; };
const dot = (x, y, r, c, a = 1) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.globalAlpha = a; g.fillStyle = c; g.fill(); g.globalAlpha = 1; };
const circle = (x, y, r, w, c, a = 1) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.globalAlpha = a; g.lineWidth = w; g.strokeStyle = c; g.stroke(); g.globalAlpha = 1; };
/** No line thinner than a pixel. */
const thin = (w) => Math.max(w, 700 / SIZE);
/** One steady line, a little thicker here and there. */
function outline(p, w, c, a, closed = true) { g.strokeStyle = c; g.lineJoin = g.lineCap = "round"; g.globalAlpha = a; g.lineWidth = w; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); if (closed) g.closePath(); g.stroke(); g.globalAlpha = 1; }
function hatch(p, { ang = 0.9, gap = 7, c, a = 0.3, w = 1 }) {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, R = Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) + 4;
  g.save(); path(p); g.clip(); g.strokeStyle = c; const [s, k] = [Math.sin(ang), Math.cos(ang)];
  for (let d = -R; d < R; d += gap * (0.75 + rnd() * 0.5)) { g.beginPath(); g.moveTo(cx + k * -R - s * d, cy + s * -R + k * d + off(2)); g.lineTo(cx + k * R - s * d, cy + s * R + k * d + off(2)); g.lineWidth = w * (0.6 + rnd() * 0.7); g.globalAlpha = a * (0.5 + rnd() * 0.7); g.stroke(); }
  g.restore(); g.globalAlpha = 1;
}
const grad = (x0, y0, x1, y1, ...stops) => { const s = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([k, c]) => s.addColorStop(k, c)); return s; };
const glow = (x, y, r, c, a = 1) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${c},${a})`); s.addColorStop(0.35, `rgba(${c},${a * 0.35})`); s.addColorStop(1, `rgba(${c},0)`); g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
const seg = (...p) => p.flatMap((q, i) => { if (!i) return [q]; const o = p[i - 1], n = Math.max(2, Math.ceil(Math.hypot(q[0] - o[0], q[1] - o[1]) / 9)); return Array.from({ length: n }, (_, j) => [mix(o[0], q[0], (j + 1) / n), mix(o[1], q[1], (j + 1) / n)]); });
/** A limb: a skeleton of points with a width at each, as an outline. */
function limb(pts, w) {
  const mid = thru(pts), n = mid.length, L = [], R = [];
  mid.forEach(([x, y], i) => { const a = mid[Math.max(0, i - 1)], b = mid[Math.min(n - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / (n - 1) * (w.length - 1), k = Math.min(w.length - 2, Math.floor(t)), e = t - k, r = mix(w[k], w[k + 1], e * e * (3 - 2 * e)); L.push([x - (b[1] - a[1]) / m * r, y + (b[0] - a[0]) / m * r]); R.push([x + (b[1] - a[1]) / m * r, y - (b[0] - a[0]) / m * r]); });
  return [...L, ...R.reverse()];
}
/** His own way of writing: mirrored. */
const mirrored = (s, x, y, size, c, a) => { g.save(); g.translate(x, y); g.scale(-1, 1); g.font = `italic ${size}px "Segoe Script", "Snell Roundhand", "Apple Chancery", cursive`; g.fillStyle = c; g.globalAlpha = a; g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(s, 0, 0); g.restore(); g.globalAlpha = 1; };

// ---- canvases that are kept
// (drawn by the processor, not the graphics card: that one gives a line thinner than a pixel only a few samples, and it comes out in steps)
const EXACT = { willReadFrequently: true }, sheetCanvas = (w = 1, h = w) => { const c = new OffscreenCanvas(w, h); c.getContext("2d", EXACT); return c; };
/** A canvas over a part of the picture, `x y w h` in units: drawn in the picture's own units, and laid down again pixel on pixel. `fast`: only other canvases go on it, so the graphics card may have it. */
function pane(key, [x, y, w, h], draw, fast = false) {
  const k = (kept[key] ??= (() => { const s = SIZE / 700, X = Math.floor(x * s), Y = Math.floor(y * s), c = (fast ? (a, b) => new OffscreenCanvas(a, b) : sheetCanvas)(Math.ceil((x + w) * s) - X, Math.ceil((y + h) * s) - Y); c.X = X; c.Y = Y; return c; })()), was = g;
  g = k.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, k.width, k.height); g.setTransform(SIZE / 700, 0, 0, SIZE / 700, -k.X, -k.Y); g.imageSmoothingQuality = "high"; draw(); g = was; return k;
}
/** Lays a pane where it belongs, whatever units are on; `box`, in pixels: only that part. */
function lay(k, box) {
  g.save(); const [ox, oy] = g.canvas.X === undefined ? [0, 0] : [g.canvas.X, g.canvas.Y]; g.setTransform(1, 0, 0, 1, 0, 0);
  if (!box) g.drawImage(k, k.X - ox, k.Y - oy); else { const x0 = Math.max(box[0], k.X), y0 = Math.max(box[1], k.Y), x1 = Math.min(box[0] + box[2], k.X + k.width), y1 = Math.min(box[1] + box[3], k.Y + k.height); if (x1 > x0 && y1 > y0) g.drawImage(k, x0 - k.X, y0 - k.Y, x1 - x0, y1 - y0, x0 - ox, y0 - oy, x1 - x0, y1 - y0); }
  g.restore();
}
/** A drawing of something that turns, `s` units to each side of its middle. */
function sheet(key, s, draw, fine = 1) { key = "s" + key; if (!kept[key]) { const res = clamp((SIZE / 700) * 1.2, 0.5, 2.7) * fine, n = Math.ceil(2 * s * res), c = sheetCanvas(n), was = g; g = c.getContext("2d"); g.scale(n / 2 / s, n / 2 / s); g.translate(s, s); draw(); g = was; c.half = s; kept[key] = c; } return kept[key]; }
const put = (c, x, y, a = 0, alpha = 1) => { const q = Math.cos(a), r = Math.sin(a), m = g.getTransform(); g.transform(q, r, -r, q, x, y); g.globalAlpha = alpha; g.drawImage(c, -c.half, -c.half, 2 * c.half, 2 * c.half); g.setTransform(m); g.globalAlpha = 1; };

// ---- things cut out of a plate, by pixel: how far each place is inside, which way it faces, and from that its light, its shade and the pen over it
const ramp = (...c) => Uint32Array.from({ length: 256 }, (_, i) => { const v = (i / 255) * (c.length - 1), k = Math.min(c.length - 2, Math.floor(v)), m = rgb3(c[k], c[k + 1], v - k); return (255 << 24) | (m[2] << 16) | (m[1] << 8) | m[0]; });
const GRAIN = (() => { seed(51); return Float32Array.from({ length: 9973 }, () => off(8)); })();
/** `cut(x, y, o)` gives how far inside a place is (units) and sets o.x, o.y, o.z (the way it faces) and o.q (darker by). */
function carve(key, box, colours, cut) {
  return (kept[key] ??= (() => {
    const over = SIZE < 400 ? 3 : SIZE < 900 ? 2 : 1, s1 = SIZE / 700, s = s1 * over, X1 = Math.floor(box[0] * s1), Y1 = Math.floor(box[1] * s1), X = X1 * over, Y = Y1 * over, w = Math.ceil(box[2] * s1 + 1) * over, h = Math.ceil(box[3] * s1 + 1) * over, c = sheetCanvas(w, h), x = c.getContext("2d"), im = x.createImageData(w, h), px = new Uint32Array(im.data.buffer), table = ramp(...colours), o = { x: 0, y: 0, z: 1, q: 0 }, fine = clamp((SIZE - 300) / 400), far = Math.max(1, 1.5 * s); c.X = X1; c.Y = Y1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      // (`cut` is a distance: far outside, the next places are outside too)
      const u = (X + i + 0.5) / s, v = (Y + j + 0.5) / s; o.x = o.y = o.q = 0; o.z = 1; const d = cut(u, v, o), a = clamp(d * s + 0.5); if (a <= 0) { const skip = Math.floor(-d * 0.7 * s - far); if (skip > 0) i += skip; continue; }
      const l = (o.x * LAMP[0] + o.y * LAMP[1] + o.z * LAMP[2]) / Math.sqrt(o.x * o.x + o.y * o.y + o.z * o.z), p = l > 0 ? l : 0; let k = 1 - 1.02 * p * (1.24 - 0.24 * p); if (l < 0) k -= l * 0.12;
      // the pen: one row of strokes where it is darker than half, another across it where it is darkest
      if (fine) { const e = Math.sin(u * 0.21 + v * 0.13) * 0.5 + Math.sin(u * 0.07 - v * 0.17) * 0.9, r1 = (u * 0.5 + v * 0.86 + e) / 1.55, r2 = (u * -0.72 + v * 0.69 + e) / 1.9, f1 = Math.abs(r1 - Math.floor(r1) - 0.5) * 2, f2 = Math.abs(r2 - Math.floor(r2) - 0.5) * 2; k += fine * 0.3 * (clamp(((k - 0.5) * 1.5 - f1) * 2.2) + 0.7 * clamp(((k - 0.72) * 1.5 - f2) * 2.2)); }
      k += o.q + clamp(1 - d / 0.75) * 0.55; // the line round it
      const t = (k * 255 + GRAIN[(j * w + i) % 9973] * (0.5 + 0.8 * fine)) | 0; px[j * w + i] = (table[t < 0 ? 0 : t > 255 ? 255 : t] & 0xffffff) | (Math.round(a * 255) << 24);
    }
    x.putImageData(im, 0, 0); if (over === 1) return c; const small = sheetCanvas(w / over, h / over), y = small.getContext("2d"); y.imageSmoothingQuality = "high"; y.drawImage(c, 0, 0, w / over, h / over); small.X = X1; small.Y = Y1; return small; })()); // (a small picture is worked out larger: its grooves are thinner than a pixel)
}

// ---- the movement: each arbor carries wheels; `z` is the floor a wheel is on. Two wheels that touch have teeth of one size (`m`) and stand a + b apart
const ARB = [], COGS = [], MESH = [];
const arbor = (id, x, y, k) => (ARB.push({ id, x, y, k }), ARB.at(-1)), arb = (id) => ARB.find((a) => a.id === id);
const cog = (id, on, n, m, z, o = {}) => (COGS.push({ id, on: arb(on), n, m, z, r: (n * m) / 2, off: 0, ...o }), COGS.at(-1)), cogOf = (id) => COGS.find((c) => c.id === id);
/** Wheel B beside wheel A, its middle in direction `dir` from A's: the angle it has, so that its teeth are in A's gaps. */
const meshed = (a, nA, nB, dir) => { const f = ((dir - a) / TAU) * nA; return dir + Math.PI - ((0.5 - f) / nB) * TAU; };
/** A new arbor beside an old one: `by` turns its wheel. `back`: it's the new one that drives. */
function next(id, by, dir, n, o = {}, back = false) {
  const a = cogOf(by), d = a.r + (n * a.m) / 2, q = deg(dir); arbor(id, a.on.x + Math.cos(q) * d, a.on.y + Math.sin(q) * d, (-a.on.k * a.n) / n); const c = cog(id + "1", id, n, a.m, a.z, o);
  c.off = meshed(a.off, a.n, n, q); MESH.push({ a: back ? c : a, b: back ? a : c }); return c;
}
const pin = { c: "slate", pin: true };
// how many turns each makes for one of the escape wheel: the train is worked out from the middle, both ways
arbor("centre", 0, 0, -1 / 27); cog("centre2", "centre", 90, 2.9 / 1.5, 2, { c: "ochre", arms: 5 }); cog("centre1", "centre", 27, 2, 1, pin);
next("barrel", "centre1", 150, 108, { c: "ochre", drum: true }, true);
next("third", "centre2", -48, 30, pin); cog("third2", "third", 81, 2.6 / 1.5, 3, { c: "bone", arms: 6 });
next("fourth", "third2", 40, 27, pin); cog("fourth2", "fourth", 72, 1.6, 4, { c: "clay", arms: 5 });
next("escape", "fourth2", 82, 24, pin);
// the small train that leads out of the circle, to a fan that the air holds back
next("side", "centre2", -128, 60, { c: "bone", arms: 5 }); cog("side2", "side", 78, 2.3 / 1.5, 3, { c: "clay", arms: 6 });
next("rim", "side2", -134, 45, { c: "ochre", arms: 4 });
next("out", "rim1", -141, 24, pin); cog("out2", "out", 48, 1, 4, { c: "ochre", arms: 5 });
next("small", "out2", -62, 18, pin); cog("small2", "small", 42, 1.4 / 1.5, 5, { c: "bone", arms: 4 });
next("fly", "small2", -14, 15, pin);
COGS.sort((a, b) => a.z - b.z);
const OUTSIDE = new Set(["rim", "out", "small", "fly"]), INSIDE = COGS.filter((c) => !OUTSIDE.has(c.on.id));
const ESC = { r: 36, n: 15, on: arb("escape"), dir: deg(125) }, FORK = { x: ESC.on.x + Math.cos(ESC.dir) * (ESC.r / Math.cos(deg(30))), y: ESC.on.y + Math.sin(ESC.dir) * (ESC.r / Math.cos(deg(30))) }, BAL = { x: FORK.x + Math.cos(ESC.dir) * 53, y: FORK.y + Math.sin(ESC.dir) * 53, r: 50 };
// winding: these two stand still unless you turn the crown (the ratchet is held by its click)
const RAT = { id: "rat", c: "slate", x: arb("barrel").x, y: arb("barrel").y, n: 38, m: 1.5, r: 28.5, arms: 5 }, CROWN = { id: "cr", c: "ochre", n: 22, m: 1.5, r: 16.5, arms: 4, x: RAT.x - 45, y: RAT.y };
/** What turns what, from the spring on. */
const DRIVES = Object.fromEntries(ARB.map((a) => [a.id, MESH.filter((m) => m.a.on === a).map((m) => m.b.on)]));
const BEATS = 3, still = () => ({ extra: 0, v: 0, goal: 0, held: null, wind: 0, hover: null, glow: {} }); let train = still();
/** A clock's beat: it stands, then goes on by one. Turns of the escape wheel: half a tooth for each beat. */
const beat = (c) => { const i = Math.floor(c), u = clamp((c - i) * 5); return i + u * u * (3 - 2 * u); }, phase = (c) => beat(c * BEATS) / (2 * ESC.n) + train.extra;

// ---- a wheel: teeth with straight flanks and rounded points, a rim, slim arms that widen where they end
function teeth(n, m) { const r = (n * m) / 2, p = []; for (let i = 0; i < n; i++) for (const [o, h] of [[-0.42, -1.2], [-0.3, -1.1], [-0.25, -0.75], [-0.24, 0], [-0.2, 0.42], [-0.125, 0.8], [-0.04, 0.99], [0.04, 0.99], [0.125, 0.8], [0.2, 0.42], [0.24, 0], [0.25, -0.75], [0.3, -1.1], [0.42, -1.2]]) { const q = ((i + o) / n) * TAU, v = r + h * m; p.push([Math.cos(q) * v, Math.sin(q) * v]); } return p; }
function windows(h, rim, arms, w) { const out = [], N = 14; for (let i = 0; i < arms; i++) { const a = (i / arms) * TAU, b = ((i + 1) / arms) * TAU, e = (v) => { const u = (v - h) / (rim - h); return Math.asin(Math.min(0.9, (w * (1.25 - 0.4 * u) + 2.6 * w * (Math.exp(-u * 16) + Math.exp((u - 1) * 16))) / v)); }, p = []; for (let j = 0; j <= N; j++) { const v = mix(h, rim, soft(j / N, 0, 1)), q = a + e(v); p.push([Math.cos(q) * v, Math.sin(q) * v]); } for (let j = 1; j < N; j++) { const q = mix(a + e(rim), b - e(rim), j / N); p.push([Math.cos(q) * rim, Math.sin(q) * rim]); } for (let j = N; j >= 0; j--) { const v = mix(h, rim, soft(j / N, 0, 1)), q = b - e(v); p.push([Math.cos(q) * v, Math.sin(q) * v]); } for (let j = 1; j < N; j++) { const q = mix(b - e(h), a + e(h), j / N); p.push([Math.cos(q) * h, Math.sin(q) * h]); } out.push(p); } return out; }
function cogShape(c) { const e = teeth(c.n, c.m), rim = c.r - 1.2 * c.m - Math.max(2.2, c.r * 0.07), h = Math.max(4, c.r * 0.17); return { e, rim, h, holes: c.drum ? [ring(0, 0, c.r - 15)] : c.pin ? [] : windows(h, rim, c.arms, Math.max(0.8, c.r * 0.021)) }; }
const wide1 = (c) => c.r + c.m + 2;
const bodyOf = (c) => { const { e, holes } = cogShape(c); g.beginPath(); poly(e); holes.forEach(poly); };
/** Its face. What turns with it is only what belongs to it (turning marks, wear, the pen's line); the light is laid on by where it lies. */
const cogSheet = (c) => sheet("c" + c.id, wide1(c), () => {
  const { e, rim, h, holes } = cogShape(c), [hi, mid, lo] = LOOK[c.c], INK = LOOK.ink; seed(c.n * 7 + 3); bodyOf(c); g.fillStyle = css(mid); g.fill("evenodd");
  g.save(); bodyOf(c); g.clip("evenodd");
  // stains and wear, then the fine marks of the lathe, which come and go
  for (let i = 0; i < 5 + c.r * 0.6; i++) { const q = rnd() * TAU, v = Math.sqrt(rnd()) * c.r, r = 3 + rnd() * c.r * 0.22; glow(Math.cos(q) * v, Math.sin(q) * v, r, (rnd() < 0.5 ? hi : lo).join(), 0.16 + rnd() * 0.16); }
  for (let v = 1.5; v < c.r; v += 0.95 + rnd() * 0.5) { const n = 1 + Math.floor(rnd() * 3); for (let i = 0; i < n; i++) { const q = rnd() * TAU; g.globalAlpha = 0.1 + rnd() * 0.22; g.strokeStyle = css(rnd() < 0.5 ? hi : lo); g.lineWidth = 0.35 + rnd() * 0.3; g.beginPath(); g.arc(0, 0, v, q, q + 0.5 + rnd() * 3); g.stroke(); } }
  // it is darker where it falls away, at every edge, and the pen goes in from there with short strokes
  g.lineJoin = "round"; for (const [w, a] of [[3.6, 0.13], [1.9, 0.2]]) { g.globalAlpha = a; g.strokeStyle = css(lo); g.lineWidth = w; bodyOf(c); g.stroke(); } g.globalAlpha = 1;
  const ticks = (v, n, l, a) => { for (let i = 0; i < n; i++) { const q = ((i + off(0.3)) / n) * TAU, k = l * (0.5 + rnd() * 0.8); g.globalAlpha = a * (0.5 + rnd() * 0.6); g.strokeStyle = INK; g.lineWidth = 0.42; g.beginPath(); g.moveTo(Math.cos(q) * v, Math.sin(q) * v); g.lineTo(Math.cos(q + 0.012) * (v + k), Math.sin(q + 0.012) * (v + k)); g.stroke(); } };
  if (!c.pin) { const w = c.drum ? c.r - 15 : rim; ticks(w, c.n * 2, (c.r - c.m - w) * 0.5, 0.5); ticks(h * 0.72, Math.round(8 + h * 2.4), h * 0.34, 0.5); }
  g.restore(); g.globalAlpha = 1;
  const edge = (c.r - c.m * 1.2 + (c.drum ? c.r - 15 : rim)) / 2; if (!c.pin) { circle(0, 0, edge + 0.3, 0.45, INK, 0.5); circle(0, 0, edge - 0.25, 0.35, css(hi), 0.5); }
  if (c.drum) { for (let i = 0; i < 12; i++) { const q = (i / 12) * TAU, x = Math.cos(q) * (c.r - 10), y = Math.sin(q) * (c.r - 10); dot(x, y, 1.25, INK, 0.85); circle(x + 0.15, y + 0.2, 1.5, 0.35, css(hi), 0.5); } } else {
    const b = c.pin ? c.r * 0.5 : h * 0.72; dot(0, 0, b, css(c.pin ? mid : lo), 0.5); circle(0, 0, b, 0.55, INK, 0.75); circle(0, 0, b - 0.7, 0.4, css(hi), 0.55); dot(0, 0, Math.max(1.3, b * 0.45), css(lo)); circle(0, 0, Math.max(1.3, b * 0.45), 0.5, INK, 0.8); }
  outline(e, 0.55, INK, 0.85); holes.forEach((p) => outline(p, 0.5, INK, 0.8));
});
/** All of it in one tone: the side of it that you see (`lo`), the edge that the lamp touches (`hi`), and its shadow. */
const flat = (c, k, colour, fine = 0.8) => sheet(k + c.id, wide1(c), () => { bodyOf(c); g.fillStyle = colour; g.fill("evenodd"); if (k === "e") { g.strokeStyle = colour; g.lineWidth = 0.3; g.stroke(); } }, fine);
const shadowOf = (c) => sheet("d" + c.id, c.r + c.m + 9, () => { const far = 4000, k = g.getTransform().a; g.shadowColor = "#000"; g.shadowBlur = 5.5 * k; g.shadowOffsetX = far * k; g.translate(-far, 0); bodyOf(c); g.fill("evenodd"); }, 0.4);
/** How it looks when it goes too fast for the eye. */
const blurOf = (c) => sheet("b" + c.id, wide1(c), () => { const { rim, h } = cogShape(c), [hi, mid, lo] = LOOK[c.c]; dot(0, 0, c.r + c.m * 0.9, css(mid), 0.4); g.globalAlpha = 0.55; g.fillStyle = css(mid); g.beginPath(); g.arc(0, 0, c.r - c.m, 0, TAU); g.arc(0, 0, c.drum ? c.r - 15 : rim, 0, TAU, true); g.fill(); dot(0, 0, h, css(mid), 0.6); for (const v of [c.r + c.m * 0.8, c.r - c.m, rim, h]) circle(0, 0, v, 0.6, css(lo), 0.6); circle(0, 0, c.r - c.m * 0.4, 0.5, css(hi), 0.4); }, 0.7);
/** Only its lines, on the page. */
const lineOf = (c) => sheet("l" + c.id, wide1(c), () => { const { e, rim, holes } = cogShape(c); seed(c.n); outline(e, 0.6, LOOK.pen, 0.95); holes.forEach((p) => outline(p, 0.5, LOOK.pen, 0.8)); circle(0, 0, c.pin ? c.r * 0.5 : rim * 0.14, 0.5, LOOK.pen, 0.8); circle(0, 0, 1, 0.5, LOOK.pen, 0.9); });
function drawWheel(c, x, y, a, z, tone, lit, speed = 0) {
  const fast = clamp((speed - 0.28) * 3), [hi, , lo] = LOOK[c.c], th = c.pin ? 0.8 : 1.25; if (tone <= 0) return;
  put(shadowOf(c), x + 1.5 + z * 0.9, y + 2 + z * 1.3, a, 0.62); if (fast > 0) put(blurOf(c), x, y, a, fast); if (fast >= 1) return;
  put(flat(c, "e", css(rgb3(lo, [12, 8, 5], 0.45))), x + th * 0.75, y + th, a, 1 - fast); put(flat(c, "h", css(rgb3(hi, [255, 244, 220], 0.15))), x - 0.42, y - 0.55, a, 1 - fast); put(cogSheet(c), x, y, a, 1 - fast);
  if (lit > 0.01) put(flat(c, "h", ""), x, y, a, lit); // (under the pointer, barely)
}

const jewel = (x, y, r = 3.4) => { dot(x + 0.5, y + 0.8, r + 1.9, "#000", 0.4); dot(x, y, r + 1.7, css(LOOK.ochre[1])); circle(x, y, r + 1.7, 0.5, LOOK.ink, 0.8); circle(x, y, r + 0.9, 0.35, css(LOOK.ochre[0]), 0.7); const s = g.createRadialGradient(x - r * 0.3, y - r * 0.4, 0.2, x, y, r); LOOK.ruby.forEach((c, i) => s.addColorStop(i / 2, c)); g.fillStyle = s; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); circle(x, y, r, 0.4, LOOK.ink, 0.8); dot(x, y, r * 0.34, css(LOOK.slate[0])); circle(x, y, r * 0.34, 0.3, LOOK.ink, 0.8); };
const screw = (x, y, r = 3.4, a = rnd() * 3) => { const [hi, mid, lo] = LOOK.slate; dot(x + 0.5, y + 0.8, r + 0.5, "#000", 0.45); const s = g.createRadialGradient(x - r * 0.4, y - r * 0.5, r * 0.1, x, y, r * 1.1); s.addColorStop(0, css(hi)); s.addColorStop(0.5, css(mid)); s.addColorStop(1, css(lo)); g.fillStyle = s; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = LOOK.ink; g.fillRect(-r * 0.92, -r * 0.14, r * 1.84, r * 0.28); g.globalAlpha = 0.5; g.fillStyle = css(hi); g.fillRect(-r * 0.92, r * 0.14, r * 1.84, r * 0.09); g.restore(); circle(x, y, r, 0.5, LOOK.ink, 0.85); };

// ---- what holds them: cocks, each with its foot on the edge of the plate and an arm that gets slimmer on its way to one pivot; over the barrel a bridge with two feet
const len = (x, y) => Math.sqrt(x * x + y * y), sdSeg = (x, y, a, b, ra, rb) => { const dx = b[0] - a[0], dy = b[1] - a[1], px = x - a[0], py = y - a[1]; let u = (px * dx + py * dy) / (dx * dx + dy * dy); u = u < 0 ? 0 : u > 1 ? 1 : u; return len(px - dx * u, py - dy * u) - ra - (rb - ra) * u; };
const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const onPlate = (q, r) => [Math.cos(deg(q)) * r, Math.sin(deg(q)) * r];
/** `feet`: [angle, half its width in degrees, how far the arm bends]. */
const COCKS = [
  { id: "barrel", at: RAT, boss: 12, feet: [[186, 6.5, 4], [118, 6.5, -4]], arm: [8, 5.6, 1.3] },
  { id: "side", at: arb("side"), boss: 8.4, feet: [[-134, 6, -4]], arm: [7, 4, 0.9] },
  { id: "third", at: arb("third"), boss: 8.8, feet: [[-54, 6.5, -5]], arm: [7.4, 4, 1.1] },
  { id: "fourth", at: arb("fourth"), boss: 8, feet: [[-13, 5.6, -2]], arm: [6.6, 3.8, 0.9] },
  { id: "escape", at: ESC.on, boss: 7.2, feet: [[15, 4.8, 1.5]], arm: [5.8, 3.4, 0.8] },
  { id: "fork", at: FORK, boss: 4.6, feet: [[32, 3.4, 0.6]], arm: [3.9, 2.3, 0.4] },
  { id: "balance", at: BAL, boss: 13, feet: [[53, 8.5, 3]], arm: [12, 7, 1.6] },
].map((c) => { const arms = c.feet.map(([q, , bend]) => { const A = onPlate(q, 230), B = [c.at.x, c.at.y], d = Math.hypot(B[0] - A[0], B[1] - A[1]), n = [-(B[1] - A[1]) / d, (B[0] - A[0]) / d]; return Array.from({ length: 9 }, (_, i) => { const u = i / 8, s = Math.sin(Math.PI * u); return [mix(A[0], B[0], u) + n[0] * bend * s, mix(A[1], B[1], u) + n[1] * bend * s, mix(c.arm[0], c.arm[1], u) - c.arm[2] * s]; }); }); const pts = [...arms.flat(), ...c.feet.flatMap(([q, w]) => [-w, 0, w].map((v) => onPlate(q + v, 242)))], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), e = c.boss + 3, x0 = Math.min(...xs) - e, y0 = Math.min(...ys) - e; return { ...c, arms, box: [350 + x0, 350 + y0, Math.max(...xs) + e - x0, Math.max(...ys) + e - y0] }; });
const cockAt = (c, x, y) => {
  let d = len(x - c.at.x, y - c.at.y) - c.boss, a = 99; for (const p of c.arms) for (let i = 1; i < p.length; i++) { const v = sdSeg(x, y, p[i - 1], p[i], p[i - 1][2], p[i][2]); if (v < a) a = v; } d = melt(d, a, 7);
  const r = len(x, y); if (r < 205) return d; const q = Math.atan2(y, x); for (const [f, w] of c.feet) { const u = Math.abs(((q - deg(f) + 5 * Math.PI) % TAU) - Math.PI), A = (u - deg(w)) * r + 3, B = Math.abs(r - 234.5) - 5.5, k = len(Math.max(A, 0), Math.max(B, 0)) + Math.min(Math.max(A, B), 0) - 3; d = melt(d, k, 9); } return d;
};
const cockOf = (c) => carve("k" + c.id, c.box, LOOK.plates, (X, Y, o) => {
  const x = X - 350, y = Y - 350, d = -cockAt(c, x, y); if (d < -1) return d;
  // the edge is filed at a slant, with a line cut along it; the top is brushed lengthwise, and round the pivot it is turned
  const slope = 1.15 * soft(d, 2.7, 1.9) + 0.1 * soft(d, 9, 2); if (slope > 0) { const e = 0.4; o.x = (-cockAt(c, x + e, y) - d) / -e * slope; o.y = (-cockAt(c, x, y + e) - d) / -e * slope; }
  const b = len(x - c.at.x, y - c.at.y); o.q = 0.02 + 0.3 * Math.exp(-(((d - 3.5) / 0.34) ** 2)) + 0.05 * (noise(x * 0.9, y * 0.16) - 0.5) + 0.1 * (noise(x * 0.08, y * 0.08) - 0.5) + (b < c.boss - 2.5 ? 0.1 * Math.sin(b * 3.4) : 0); return d;
});
/** The screws in the feet, two small pins beside them, and the jewels. */
function cockFittings() {
  seed(22); for (const c of COCKS) { for (const [q, w] of c.feet) { if (w > 6) for (const v of [-0.5, 0.5]) screw(...onPlate(q + w * v, 234.5), 3); else screw(...onPlate(q, 234), Math.min(3.3, w * 0.7)); for (const v of [-0.84, 0.84]) { const p = onPlate(q + w * v, 234); dot(...p, 0.95, LOOK.ink, 0.75); } } jewel(c.at.x, c.at.y, c.id === "fork" ? 2 : c.id === "balance" ? 4 : c.id === "barrel" ? 3.8 : 3.1); }
  // the regulator of the balance, and the scale it points to
  for (let i = 0; i <= 8; i++) { const q = deg(95 + i * 9), r = i % 4 ? 11.6 : 12.4; g.globalAlpha = 0.85; g.strokeStyle = LOOK.ink; g.lineWidth = 0.5; g.beginPath(); g.moveTo(BAL.x + Math.cos(q) * 9.8, BAL.y + Math.sin(q) * 9.8); g.lineTo(BAL.x + Math.cos(q) * r, BAL.y + Math.sin(q) * r); g.stroke(); } g.globalAlpha = 1;
  const l = limb([[BAL.x - 3, BAL.y + 5], [BAL.x - 5, BAL.y + 10], [BAL.x - 6.4, BAL.y + 15]], [1.5, 1, 0.4]); fill(l, css(LOOK.slate[0])); outline(l, 0.4, LOOK.ink, 0.9);
}
/** The small bracket outside, behind the wheels it carries. */
const bracket = () => { const P = ["out", "small", "fly"].map((i) => [arb(i).x, arb(i).y]), A = onPlate(-131, 262), B = onPlate(-141, 262); return carve("kout", [120, 64, 110, 110], LOOK.plates, (X, Y, o) => { const x = X - 350, y = Y - 350, f = (u, v) => { let d = melt(sdSeg(u, v, A, P[0], 6, 4.6), sdSeg(u, v, B, P[0], 6, 4.6), 8); d = melt(d, sdSeg(u, v, P[0], P[1], 4.4, 3.8), 5); d = melt(d, sdSeg(u, v, P[1], P[2], 3.8, 3.4), 5); return -melt(d, Math.hypot(u - P[2][0], v - P[2][1]) - 5, 4); }, d = f(x, y); if (d < -1) return d; const s = 1.1 * soft(d, 2.2, 1.4); if (s > 0) { o.x = (f(x + 0.4, y) - d) / -0.4 * s; o.y = (f(x, y + 0.4) - d) / -0.4 * s; } o.q = 0.34; return d; }); };

// ---- the rim of the clock: a turned bezel. From the inside: a slope down to the plate, a flat ring with the sixty marks, a groove, a round moulding, and a milled edge
const RIM = [RAD - 1, RAD + 21];
const bezel = () => carve("bezel", [350 - RIM[1] - 1, 350 - RIM[1] - 1, 2 * RIM[1] + 2, 2 * RIM[1] + 2], LOOK.bezel, (X, Y, o) => {
  const x = X - 350, y = Y - 350, r = len(x, y), d = Math.min(r - RIM[0], RIM[1] - r); if (d < -1) return d; const u = r - RIM[0], nx = x / r, ny = y / r, q = Math.atan2(y, x); let s = 0, t = 0; o.q = 0;
  const cut = (at, w) => soft(Math.abs(u - at), w + 0.55, w - 0.25);
  if (u < 3) s = -1.3 * soft(u, 3.2, 1.6); // down to the plate
  else if (u < 11.8) o.q = 0.1 + 0.05 * (noise(q * 90 + 200, r * 0.35) - 0.5) + 0.12 * (noise(x * 0.05 + 9, y * 0.05 + 9) - 0.5);   else if (u < 17.6) { const v = (u - 14.9) / 2.7; s = (v / Math.sqrt(Math.max(0.12, 1.06 - v * v))) * 0.9; } // the moulding, between two grooves
  else { const f = q * 110; t = 0.42 * Math.sin(f); s = 0.1 + (u - 18.2) * 0.14; o.q = 0.1 + 0.25 * soft(-Math.cos(f), 0.3, 1); }
  o.q += 0.5 * cut(3.3, 0.35) + 0.55 * cut(11.8, 0.4) + 0.4 * cut(17.9, 0.3); o.x = nx * s - ny * t; o.y = ny * s + nx * t; return d;
});
/** Its sixty marks: cut and dark where the time is still to come, filled where it has been. Drawn from the top down: he is there already. */
function marks(t) {
  for (let i = 0; i < 60; i++) { const q = (i / 60) * TAU, s = Math.sin(q), c = -Math.cos(q), big = i % 5 === 0, k = i ? soft(t * 60, i - 0.5, i + 0.5) : soft(t, 0.985, 1), a = RAD + (big ? 3.1 : 4.4), b = RAD + (big ? 10 : 8.4), w = i % 15 === 0 ? 2.1 : big ? 1.35 : 0.5;
    const P = [[350 + s * a, 350 + c * a], [350 + s * (a + b) / 2 - c * w, 350 + c * (a + b) / 2 + s * w], [350 + s * b, 350 + c * b], [350 + s * (a + b) / 2 + c * w, 350 + c * (a + b) / 2 - s * w]]; if (!big) { if (k > 0) outline([P[0], P[2]], 0.6, LOOK.inlay, k * 0.9, false); outline([P[0], P[2]], 0.9, LOOK.ink, 0.85, false); } else { if (k > 0) fill(P, LOOK.inlay, k); fill(P, LOOK.ink, 0.85); outline(P, 0.7, LOOK.ink, 0.9); } }
}

// ---- how the page comes to life: every place has its moment, a little after the hand has passed it, sooner near him; ink runs unevenly, so the moments do too
const GRID = 280, ALL = [0, 0, 700, 700], VEIL = [99, 99, 502, 502];
const lattice = (() => { seed(91); return Float32Array.from({ length: 4096 }, () => rnd()); })(), noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), at = (p, q) => lattice[((p & 63) + (q & 63) * 64)]; return mix(mix(at(i, j), at(i + 1, j), a), mix(at(i, j + 1), at(i + 1, j + 1), a), b); };
/** From 0 to about 1; x and y from the middle. Towards twelve it goes back to the beginning, softly: there is no seam. */
function moment(x, y) { const a = (Math.atan2(x, -y) / TAU + 1) % 1, s = a > 0.93 ? a - 1 : a, k = soft(s, -0.07, 0.05), b = s < 0.05 ? mix(0.93, 0.05, k) : s, r = Math.hypot(x, y) / RAD, n = noise(x * 0.016 + 20, y * 0.016 + 20) * 0.5 + noise(x * 0.045 + 40, y * 0.045 + 9) * 0.3 + noise(x * 0.13 + 3, y * 0.13 + 31) * 0.2; return clamp(b * 0.9 + 0.07 * Math.min(r, 1.4) + (n - 0.5) * 0.24 + 0.02, 0, 1.03); }
const clockOf = (t) => 1.25 * t - 0.05 + 0.07 * soft(t, 0, 0.12), linesAt = (T, m) => soft(T - m, -0.04, 0.05), toneAt = (T, m) => soft(T - m, 0, 0.23);
/** What of a round thing is there: its lines, its tone; and whether any of it is. */
const there = (x, y, r, t) => { const T = clockOf(t); let l = 0, m = 0; for (let i = 0; i < 9; i++) { const q = (i / 8) * TAU, v = i < 8 ? r * 0.72 : 0, k = moment(x + Math.cos(q) * v, y + Math.sin(q) * v); l += linesAt(T, k) / 9; m += toneAt(T, k) / 9; } return { l, m, pen: l * (1 - m) ** 1.5 }; };

// ---- the man himself. His body is volumes that run into each other, lit by one lamp; the pen then hatches what the light leaves dark
const SUMS = ["S", "W", "X", "Y", "Z", "U", "V", "Q"];
const EXP = Float32Array.from({ length: 1026 }, (_, i) => Math.exp(i / 32 - 16)), exp5 = (x) => { if (x < -15.9) return 0; const u = (x + 16) * 32, i = u | 0; return i > 1023 ? EXP[1024] : EXP[i] + (EXP[i + 1] - EXP[i]) * (u - i); };
/** A relief: volumes laid on a grid, each running softly into the next; from it come his outline, his light and his shade. */
class Relief {
  constructor(x0, y0, w, h, res, ks, kz) { Object.assign(this, { x0, y0, res, ks, kz, w: Math.round(w * res), h: Math.round(h * res) }); const n = this.w * this.h; for (const k of ["S", "W", "X", "Y", "Z", "U", "V", "Q", "D", "E"]) this[k] = new Float32Array(n); }
  clear() { for (const k of SUMS) this[k].fill(0); return this; }
  /** As `o` is, in a box of the grid (all of it, without one). */
  from(o, box = [0, this.w, 0, this.h]) { const [i0, i1, j0, j1] = box; for (const k of [...SUMS, "D", "E"]) { const a = this[k], f = o[k]; if (i1 - i0 === this.w) a.set(f.subarray(j0 * this.w, j1 * this.w), j0 * this.w); else for (let j = j0; j < j1; j++) a.set(f.subarray(j * this.w + i0, j * this.w + i1), j * this.w + i0); } return this; }
  span(ax, ay, bx, by, r) { const c = (v, o, n) => Math.min(n, Math.max(0, Math.round((v - o) * this.res))); return [c(Math.min(ax, bx) - r, this.x0, this.w), c(Math.max(ax, bx) + r, this.x0, this.w), c(Math.min(ay, by) - r, this.y0, this.h), c(Math.max(ay, by) + r, this.y0, this.h)]; }
  /** A rounded bone or muscle from a to b, thick ra and rb; `z`: how far in front it lies, `k`: how round it is. */
  cap([ax, ay], [bx, by], ra, rb, z = 0, k = 1) {
    const { S, W, X, Y, Z, w, x0, y0, res, ks, kz } = this, e = 3.4 * ks, [i0, i1, j0, j1] = this.span(ax, ay, bx, by, Math.max(ra, rb) + e), dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    for (let j = j0; j < j1; j++) { const y = y0 + j / res - ay; for (let i = i0; i < i1; i++) { const x = x0 + i / res - ax; let u = (x * dx + y * dy) / L; u = u < 0 ? 0 : u > 1 ? 1 : u; const r = ra + (rb - ra) * u * u * (3 - 2 * u), ex = x - dx * u, ey = y - dy * u, d2 = ex * ex + ey * ey; if (d2 > (r + e) * (r + e)) continue;
      const d = Math.sqrt(d2), o = j * w + i, m = d / r, c = m < 1 ? Math.sqrt(1 - m * m) : 0, q = exp5((z + k * r * c - (m > 1 ? (d - r) * 1.5 : 0)) / kz); S[o] += exp5((r - d) / ks); const f = (q * k) / (m > 1 ? d : r); W[o] += q; X[o] += f * ex; Y[o] += f * ey; Z[o] += q * c; } }
  }
  /** A soft rise (h > 0) or furrow (h < 0) along a line. */
  dent([ax, ay], [bx, by], s, h) {
    const { U, V, w, x0, y0, res } = this, [i0, i1, j0, j1] = this.span(ax, ay, bx, by, s * 2.4), dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    for (let j = j0; j < j1; j++) { const y = y0 + j / res - ay; for (let i = i0; i < i1; i++) { const x = x0 + i / res - ax; let u = (x * dx + y * dy) / L; u = u < 0 ? 0 : u > 1 ? 1 : u; const ex = x - dx * u, ey = y - dy * u, q = (ex * ex + ey * ey) / (s * s); if (q > 5.5) continue; const f = (-2 * h * Math.exp(-q)) / (s * s), o = j * w + i; U[o] += f * ex; V[o] += f * ey; } }
  }
  /** Darker along a line, whatever the light does: a shadow something else throws here. */
  dim([ax, ay], [bx, by], s, v) {
    const { Q, w, x0, y0, res } = this, [i0, i1, j0, j1] = this.span(ax, ay, bx, by, s * 2.4), dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    for (let j = j0; j < j1; j++) { const y = y0 + j / res - ay; for (let i = i0; i < i1; i++) { const x = x0 + i / res - ax; let u = (x * dx + y * dy) / L; u = u < 0 ? 0 : u > 1 ? 1 : u; const ex = x - dx * u, ey = y - dy * u, q = (ex * ex + ey * ey) / (s * s); if (q < 5.5) Q[j * w + i] += v * Math.exp(-q); } }
  }
  /** Light it. `lamp` is where the light comes from, in the relief's own directions. After this E is the distance in from the outline, D how dark it is. */
  light([lx, ly, lz] = LAMP, [i0, i1, j0, j1] = [0, this.w, 0, this.h]) {
    const { S, E, X, Y, Z, W, U, V, Q, D, N, ks, w } = this, B = (this.B ??= new Int32Array(S.buffer)), M = (this.M ??= new Int32Array(1)), m5 = (this.m5 ??= new Float32Array(M.buffer));
    for (let j = j0; j < j1; j++) for (let o = j * w + i0, end = j * w + i1; o < end; o++) { if (S[o] < 0.01) { E[o] = -9; D[o] = 1; continue; } M[0] = (B[o] & 0x7fffff) | 0x3f000000; const s = (E[o] = ks * 0.6931472 * (B[o] * 1.1920929e-7 - 124.22551499 - 1.498030302 * m5[0] - 1.72587999 / (0.3520887068 + m5[0]))); if (s < -3) { D[o] = 1; continue; } // (the logarithm, from the number's own bits)
      const q = 1 / (W[o] || 1); let x = X[o] * q, y = Y[o] * q, z = Z[o] * q + 0.05, m = 1 / Math.sqrt(x * x + y * y + z * z); x = x * m - U[o]; y = y * m - V[o]; z *= m; m = 1 / Math.sqrt(x * x + y * y + z * z); if (N) { N[3 * o] = x * m; N[3 * o + 1] = y * m; N[3 * o + 2] = z * m; } const l = (x * lx + y * ly + z * lz) * m, a = l > 0 ? l : 0; let d = 1 - 1.02 * a * (1.24 - 0.24 * a) + Q[o]; if (l < 0) d -= l * 0.12; if (d > 0.45) { const u = s > 0 ? s * 0.59 : 0; d -= ((d - 0.45) * 0.55) / (1 + u + u * u); } D[o] = d < 0 ? 0 : d > 1 ? 1 : d; }
    return this;
  }
  /** The same for one that only turns (a hand, a foot): which way each place faces is kept. */
  turn([lx, ly, lz]) { const { E, D, Q, w, h } = this; if (!this.N) { this.N = new Float32Array(3 * w * h); this.light(); } const N = this.N; for (let o = 0; o < w * h; o++) { if (E[o] < -3) continue; const l = N[3 * o] * lx + N[3 * o + 1] * ly + N[3 * o + 2] * lz, a = l > 0 ? l : 0; let d = 1 - 1.02 * a * (1.24 - 0.24 * a) + Q[o]; if (l < 0) d -= l * 0.12; if (d > 0.45) { const u = E[o] > 0 ? E[o] * 0.59 : 0; d -= ((d - 0.45) * 0.55) / (1 + u + u * u); } D[o] = d < 0 ? 0 : d > 1 ? 1 : d; } return this; }
  /** How dark it is there; 9 where he isn't. */
  dark(x, y) { const { w, h, res, E, D } = this, X = (x - this.x0) * res, Y = (y - this.y0) * res, i = Math.floor(X), j = Math.floor(Y); if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return 9; const u = X - i, v = Y - j, o = j * w + i, a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v; return E[o] * a + E[o + 1] * b + E[o + w] * c + E[o + w + 1] * d < 0.25 ? 9 : D[o] * a + D[o + 1] * b + D[o + w] * c + D[o + w + 1] * d; }
  at(f, x, y) { const { w, h, res } = this, X = (x - this.x0) * res, Y = (y - this.y0) * res, i = Math.floor(X), j = Math.floor(Y); if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return f === this.E ? -9 : 1; const u = X - i, v = Y - j, o = j * w + i; return (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[o + w] * (1 - u) + f[o + w + 1] * u) * v; }
  /** Its tones as a picture, `ramp` the colours from light to dark, with the grain of paper in them. */
  tone(c, ramp, keep = this.E, [i0, i1, j0, j1] = [0, this.w, 0, this.h]) {
    const { w, h, D } = this; if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h }); const x = c.getContext("2d"), im = (c.im ??= x.createImageData(w, h)), p = (c.px ??= new Uint32Array(im.data.buffer));
    for (let j = j0; j < j1; j++) for (let o = j * w + i0, end = j * w + i1; o < end; o++) { if (keep[o] < -2.5) { p[o] = 0; continue; } const v = (D[o] * 255 + GRAIN[o % 9973]) | 0; p[o] = ramp[v < 0 ? 0 : v > 255 ? 255 : v]; } x.putImageData(im, 0, 0, i0, j0, i1 - i0, j1 - j0); return c;
  }
}
function edges(f, r, [i0, i1, j0, j1] = [0, r.w, 0, r.h]) {
  const { w, h, res, x0, y0 } = r, next = (r.next ??= new Int32Array(2 * w * h)), from = [], pt = (e) => { const o = e >> 1, i = o % w, j = (o - i) / w, a = f[o], b = f[e & 1 ? o + w : o + 1], u = a / (a - b); return e & 1 ? [x0 + i / res, y0 + (j + u) / res] : [x0 + (i + u) / res, y0 + j / res]; }, link = (a, b) => { next[a] = b + 1; from.push(a); };
  for (let j = j0; j < Math.min(j1, h - 1); j++) { let o = j * w + i0, k = (f[o] > 0 ? 2 : 0) | (f[o + w] > 0 ? 4 : 0); for (const end = j * w + Math.min(i1, w - 1); o < end; o++) { if (f === r.E) { const far = ((f[o] < 0 ? -f[o] : f[o]) * 0.75 - 2) | 0; if (far > 1) { o += far; if (o >= end) break; k = (f[o] > 0 ? 2 : 0) | (f[o + w] > 0 ? 4 : 0); } } k = (k & 2 ? 1 : 0) | (k & 4 ? 8 : 0) | (f[o + 1] > 0 ? 2 : 0) | (f[o + w + 1] > 0 ? 4 : 0); if (k === 0 || k === 15) continue; const T = 2 * o, side = [T, T + 3, 2 * (o + w), T + 1]; for (let m = 1, go = TURNS[k]; m < go.length; m += 2) link(side[go[m - 1]], side[go[m]]); } }
  const out = []; for (const s of from) { if (!next[s]) continue; let e = s, p = []; while (next[e]) { p.push(pt(e)); const n = next[e] - 1; next[e] = 0; e = n; } const n = p.length; if (n < 14) continue; for (let k = 0; k < 3; k++) p = p.map((q, i) => { const a = p[i ? i - 1 : n - 1], b = p[i === n - 1 ? 0 : i + 1]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; }); out.push(p.filter((_, i) => i % (res > 1 ? 3 : 2) === 0)); }
  return out;
}
/** For the sixteen ways the corners of a square can be in or out: from which side the outline comes, and to which it goes. */
const TURNS = [[], [0, 3], [1, 0], [1, 3], [2, 1], [0, 3, 2, 1], [2, 0], [2, 3], [3, 2], [0, 2], [1, 0, 3, 2], [1, 2], [3, 1], [0, 1], [3, 0], []];
const along = (P, loops) => { for (const p of loops) { p.forEach(([x, y], i) => i ? P.lineTo(x, y) : P.moveTo(x, y)); P.closePath(); } return P; };
/** One stroke of the pen along points, as thick as `w` at each. */
function nib(P, p, w) { const n = p.length, A = [], B = []; for (let i = 0; i < n; i++) { const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (-(b[1] - a[1]) / m) * w[i] * 0.5, y = ((b[0] - a[0]) / m) * w[i] * 0.5; A.push(p[i][0] + x, p[i][1] + y); B.push(p[i][0] - x, p[i][1] - y); } P.moveTo(A[0], A[1]); for (let i = 1; i < n; i++) P.lineTo(A[2 * i], A[2 * i + 1]); for (let i = n - 1; i >= 0; i--) P.lineTo(B[2 * i], B[2 * i + 1]); P.closePath(); }
/** A line drawn by hand through a few points: it begins thin, swells and ends thin. */
const ink = (P, p, w = 1, lean = 0.5) => { const q = thru(p), n = q.length - 1; nib(P, q, q.map((_, i) => { const u = i / n; return w * (0.16 + 0.84 * Math.pow(Math.sin(Math.PI * Math.pow(u, lean < 0.5 ? 0.7 : lean > 0.5 ? 1.45 : 1)), 0.75)); })); };
/** The outline as a pen goes round it: heavy in the shade, thin where the light falls, and there it lets go now and then. */
function contour(P, loops, { lo = 0.26, hi = 0.9, inn = 0.35, skip = null } = {}) {
  for (const p of loops) { const n = p.length; let A = [], B = []; const flush = () => { if (A.length > 3) { P.moveTo(...A[0]); for (const q of A) P.lineTo(...q); for (const q of B.reverse()) P.lineTo(...q); P.closePath(); } A = []; B = []; };
    for (let i = 0; i <= n; i++) { const a = p[(i + n - 1) % n], b = p[(i + 1) % n], q = p[i % n], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / m, ny = -(b[0] - a[0]) / m, lit = (nx * LAMP[0] + ny * LAMP[1]) / 0.8, v = Math.sin(q[0] * 0.083 + q[1] * 0.061) * 0.5 + Math.sin(q[0] * 0.031 - q[1] * 0.043) * 0.5, w = mix(hi, lo, soft(lit, -0.75, 0.6)) * (1 + 0.22 * v) - (lit > 0.35 ? soft(v, 0.35, 0.8) * lo * 1.3 : 0); if (w < 0.09 || skip?.(q)) { flush(); continue; } A.push([q[0] + nx * w, q[1] + ny * w]); B.push([q[0] - nx * inn, q[1] - ny * inn]); } flush(); }
}
/** Hatching that follows the form: rows `gap` apart across a limb; each is as heavy as it is dark there, so it begins and ends of itself. */
function rows(P, rel, place, [a0, a1], half, { gap = 1.9, slant = 0.5, bow = 3, from = 0.5, to = 0.95, w = 0.8, own = null, light = false, step = 1.7 } = {}) {
  for (let a = a0; a < a1; a += gap * (0.78 + rnd() * 0.44)) { const h = half(a), j = off(0.07), k = 0.85 + rnd() * 0.3, b = bow * (0.8 + rnd() * 0.4); let p = [], v = []; const flush = () => { if (p.length > 3) { const n = p.length - 1; nib(P, p, v.map((x, i) => x * Math.min(1, 0.25 + i / 2.5, 0.25 + (n - i) / 2.5))); } p = []; v = []; };
    for (let o = -h; o <= h; o += step) { const u = o / h, q = place(a + slant * o + b * (1 - u * u), o), d = rel.dark(q[0], q[1]) + j; let x = d > 2 ? 0 : (light ? soft(from - d, 0, from - to) : soft(d, from, to)) * w * k; if (x > 0.1 && own) x *= own(q, a); if (x < 0.1) { flush(); continue; } p.push(q); v.push(x); } flush(); }
}
// his skeleton: eight heads high, 430 from the soles to the crown, so that the circle round his navel touches the soles and the fingers
const ARM = 84, UPPER = 75, FORE = 60, HAND = 46, LEG = 232, pt = (o, u, a, n, b) => [o[0] + u[0] * a + n[0] * b, o[1] + u[1] * a + n[1] * b];
const rimAt = (a, r) => [Math.sin(a) * r, -Math.cos(a) * r];
/** An arm at the angle `a` from straight up, on the side `s`. It reaches for the circle: a little towards you when that is near, so that it hardly bends. */
function armAt(s, a) {
  const lift = 1 - a / deg(ARM), S = [s * (40.5 - 3.5 * lift), -88 - 9 * lift], G = rimAt(s * a, 258), d = Math.hypot(G[0] - S[0], G[1] - S[1]), near = clamp(d / 179, 0.9, 1), A = UPPER * near, F = FORE * near, B = F + HAND * mix(near, 1, 0.5), L = Math.min(0.9965 * (A + B), d), u = [(G[0] - S[0]) / d, (G[1] - S[1]) / d], n = [-u[1] * s, u[0] * s], k = (A * A - B * B + L * L) / (2 * L), E = pt(S, u, k, n, Math.sqrt(Math.max(0, A * A - k * k))), tip = pt(S, u, L, n, 0), u1 = [(E[0] - S[0]) / A, (E[1] - S[1]) / A], u2 = [(tip[0] - E[0]) / B, (tip[1] - E[1]) / B];
  return { s, S, E, near, u1, u2, n1: [-u1[1] * s, u1[0] * s], n2: [-u2[1] * s, u2[0] * s], W: pt(E, u2, F, u2, 0), tip };
}
/** A leg at the angle `a`, its hip a little higher when it is raised. */
function legAt(s, a) { const H = [s * 20.5, 28 - 5 * soft(a, Math.PI, 1.4)], G = rimAt(s * a, 259), d = Math.hypot(G[0] - H[0], G[1] - H[1]), L = Math.min(LEG, d), u = [(G[0] - H[0]) / d, (G[1] - H[1]) / d]; return { s, a, H, u, n: [u[1] * s, -u[0] * s], k: L / LEG, tip: pt(H, u, L, u, 0) }; }
const STAND = Math.PI - 0.082;
/** Where everything is when the time points at `dg`. The arm follows it as far as it goes, then the leg; the leg is raised a little before, and let down after. `moves`: what is not at rest. */
function pose(dg) {
  const side = dg <= 180 ? 1 : -1, turn = Math.min(dg, 360 - dg), leads = turn > ARM, up = soft(turn, ARM - 11, ARM), arms = {}, legs = {};
  for (const s of [-1, 1]) { const mine = s === side; arms[s] = armAt(s, deg(mine ? Math.min(turn, ARM) : ARM)); legs[s] = legAt(s, mine ? Math.min(mix(STAND, deg(Math.max(turn, ARM)), up), STAND) : STAND); }
  const moves = [...(leads ? [] : ["arm" + side]), ...(up > 0 ? ["leg" + side] : [])], by = leads ? legs[side] : arms[side]; return { side, leads, arms, legs, moves, by, far: leads && deg(turn) > STAND };
}
const FLESH = ramp(...LOOK.body), LINEN = ramp(...LOOK.linen);

/** His head, as a maker of lay figures turns it: a skull, a few planes, lids that are down, a mouth that is one line. In its own measures it is 100 from crown to chin. */
function head() {
  return (kept["5head"] ??= (() => {
    const res = clamp((SIZE / 700) * 0.54 * 1.3, 0.8, 2.6), c = sheetCanvas(Math.ceil(100 * res), Math.ceil(122 * res)), was = g, DK = LOOK.bodyInk; g = c.getContext("2d"); g.scale(res, res); g.translate(50, 10);
    const stroke = (p, w, a = 0.85, lean = 0.5, col = DK) => { const P = new Path2D(); ink(P, p, w, lean); g.fillStyle = col; g.globalAlpha = a; g.fill(P); g.globalAlpha = 1; };
    const r = new Relief(-50, -10, 100, 122, 2.5, 1.7, 2.2), cp = (a, b, ra, rb, z = 0, k = 1) => r.cap(a, b, ra, rb, z, k), d = (a, b, s, h) => r.dent(a, b, s, h);
    cp([0, 31], [0, 36], 31, 31, 0, 0.95); cp([0, 46], [0, 62], 29, 26.4, 0, 0.9); cp([0, 61], [0, 86], 26.4, 14.4, 0, 0.9); // the skull, and the face that tapers to the chin
    for (const s of [-1, 1]) { const X = (x, y) => [s * x, y]; cp(X(20, 56), X(14, 62), 7, 7.5, 10.5); cp(X(4, 43.2), X(21, 44.4), 4.2, 4, 20.4); d(X(6, 51), X(18, 51.5), 5.2, -2.7); cp(X(8.5, 52.6), X(16.5, 53), 4.4, 4, 17.6, 0.9); d(X(20, 68), X(12, 84), 5.5, -0.7); r.dim(X(5, 47.6), X(18, 48.4), 2.6, 0.1); cp(X(29.4, 51), X(29.2, 56), 3, 2.8, -4); }
    cp([0, 43], [0, 64], 2.6, 4, 26); cp([0, 65], [0, 65.5], 4.2, 4.2, 25); cp([-4, 78], [4, 78], 6, 6, 10.6); d([-6, 78.4], [6, 78.4], 1.5, -0.6); r.dim([-4.6, 71.4], [4.6, 71.4], 2, 0.26); r.dim([-5, 84], [5, 84], 2.2, 0.08); r.light();
    // plane beside plane: the tones go in steps, as they do on something that is cut
    for (let o = 0; o < r.D.length; o++) { const v = r.D[o] * 6.5, i = Math.floor(v); r.D[o] = mix(r.D[o], (i + soft(v - i, 0.32, 0.68)) / 6.5, 0.75); }
    const loops = edges(r.E, r), F = along(new Path2D(), loops); g.save(); g.clip(F); g.imageSmoothingQuality = "high"; g.drawImage(r.tone(sheetCanvas(), FLESH), r.x0, r.y0, r.w / r.res, r.h / r.res);
    seed(72); const P = new Path2D(), L = new Path2D(), row = (a, o) => [o, a]; rows(P, r, row, [0, 100], () => 34, { gap: 2.5, slant: 0.5, bow: 4, from: 0.46, to: 0.95, w: 0.8, step: 2 }); rows(P, r, row, [0, 100], () => 34, { gap: 2.9, slant: -0.6, bow: 4, from: 0.78, to: 1.05, w: 0.55, step: 2 }); rows(L, r, row, [4, 70], () => 34, { gap: 2.6, slant: 0.5, bow: 4, from: 0.16, to: 0, w: 0.55, light: true, step: 2 }); g.fillStyle = LOOK.bodyEdge; g.globalAlpha = 0.45; g.fill(L); g.fillStyle = DK; g.globalAlpha = 0.66; g.fill(P); g.globalAlpha = 1; g.restore();
    for (const s of [-1, 1]) { const X = (x, y) => [s * x, y]; stroke([X(5.4, 54.4), X(9, 56.4), X(13.4, 56.6), X(18.6, 54)], 1.35, 0.88); stroke([X(5.8, 49.4), X(11, 48), X(18.4, 50)], 0.6, 0.45); stroke([X(3.4, 44.6), X(10, 42.6), X(21.6, 45)], 0.8, 0.5, 0.4); // the lid, its fold, the edge of the brow
      stroke([X(4.6, 64), X(5, 66.8), X(2.8, 68.8)], 0.7, 0.5); stroke([X(26.4, 49), X(27.8, 54), X(26, 59)], 0.7, 0.5); dot(s * 29.4, 53.6, 1, DK, 0.7); } // the nose; the pin of the jaw
    stroke([[1.6, 47], [2.4, 56], [3.6, 63]], 0.75, 0.45, 0.8); stroke([[-3, 70], [0, 70.8], [3, 70]], 1, 0.75); stroke([[-7.6, 78.2], [-3, 78.5], [3, 78.5], [7.6, 78.2]], 1.15, 0.85); for (const s of [-1, 1]) stroke([[s * 9.4, 75], [s * 10.6, 84], [s * 9, 95]], 0.7, 0.45);
    // where it is put together: the cap of the skull, and the line down its middle that it was measured by
    const cap = thru([[-30.6, 34], [-20, 26.6], [-7, 23.4], [7, 23.4], [20, 26.6], [30.6, 34]]); stroke(cap, 0.95, 0.62); stroke(cap.map(([x, y]) => [x, y + 1.3]), 0.5, 0.4, 0.5, LOOK.bodyEdge); stroke([[0, 2], [0.4, 12], [0, 22.6]], 0.55, 0.42); for (const s of [-1, 1]) dot(s * 24.6, 32.6, 0.95, DK, 0.7);
    const rim = new Path2D(); contour(rim, loops, { lo: 0.25, hi: 0.95, inn: 0.5 }); g.fillStyle = DK; g.globalAlpha = 0.85; g.fill(rim); g.globalAlpha = 1;
    g = was; return c; })());
}
const HEAD = 0.54, putHead = () => { const c = head(); g.drawImage(c, -50 * HEAD, -172 - 10 * HEAD + 0.5, 100 * HEAD, 122 * HEAD); };
/** The hand, seen from the palm, on a grid of its own: from the wrist along x, the thumb towards -y. */
const handRelief = () => keptRelief("hand", () => { const r = new Relief(-14, -26, 66, 46, 4, 0.75, 1.1), c = (a, b, ra, rb, z = 0, k = 1) => r.cap(a, b, ra, rb, z, k);
  c([-14, 0], [0, 0], 5.6, 5.1, 0, 0.8); c([0, 0], [8, 0], 5.1, 6.4, 0, 0.75); for (const [x0, y0, x1, y1, a, b] of [[4, -3, 21.5, -6.4, 4, 3.3], [4, -1, 23, -2, 4, 3.2], [4, 1.4, 22, 2.3, 4, 3.1], [4, 3, 19.5, 6.2, 4, 3]]) c([x0, y0], [x1, y1], a, b, 0, 0.8);
  c([4, -4], [14, -8.6], 4.6, 3.9, 2.2, 1); c([6, 5.2], [14, 6], 3.9, 3.4, 1.4, 1); // the balls of the thumb and of the little finger
  for (const q of FINGERS) for (let i = 1; i < q.length; i++) c(q[i - 1].slice(0, 2), q[i].slice(0, 2), q[i - 1][2], q[i][2], 0.4, 1);
  r.dent([9, -3], [19, 1], 2.6, -1.6); r.dent([6, -1.5], [14, -4.4], 1.3, -0.7); return r; });
const FINGERS = [[[12, -8.4, 3.5], [19.5, -14, 2.9], [26, -17, 2.5], [30.5, -18.2, 1.8]], [[21, -6.4, 3], [30.5, -8.9, 2.55], [37, -10.2, 2.3], [42, -10.8, 1.75]], [[22.5, -2.1, 3], [33, -2.8, 2.6], [40, -2.9, 2.35], [45.4, -2.6, 1.8]], [[21.5, 2.3, 2.9], [31.5, 3.4, 2.5], [38, 4.4, 2.25], [43, 5.3, 1.7]], [[19, 6.1, 2.6], [26.5, 8.9, 2.2], [31.5, 10.9, 2], [35.6, 12.6, 1.5]]];
/** The foot, turned outwards: from the ankle down along x, the toes towards y. */
const footRelief = () => keptRelief("foot", () => { const r = new Relief(-18, -14, 38, 58, 4, 0.9, 1.3), c = (a, b, ra, rb, z = 0, k = 1) => r.cap(a, b, ra, rb, z, k);
  c([-18, 0], [-6, 0], 5.6, 5.5, 0, 1); c([-6, 0], [3, 0.5], 5.5, 6.4, 0, 1); c([-8, -2.6], [7, -4], 2.8, 4.4, 0, 1); c([8, -3.2], [11, -2.4], 5.6, 5.1, 0.4, 1); c([1.5, 2.5], [9, 14], 6.2, 5.2, 0.8, 1); c([9, 14], [12, 25], 5.2, 4, 0.9, 1); c([12.4, -3], [13, 10], 3.5, 2.5, 0, 1); c([12.6, 18], [13.2, 27], 3.2, 3.3, 1.2, 1);
  c([12.9, 27], [13.3, 34], 2.9, 2.7, 1.6, 1); c([13.3, 34], [13.9, 37.5], 2.7, 2.1, 1.8, 1); c([11.2, 29], [12.2, 36], 2.1, 1.8, -1.6, 1); c([-1.5, 1.8], [0.5, 1.4], 3.2, 3, 3.6, 1); r.dent([-12, -3.4], [1, -4.6], 1.6, -0.9); r.dent([4, 5], [10, 20], 2.2, 0.8); return r; });
const keptRelief = (key, make) => (kept["5" + key] ??= (() => { const r = make(); r.light(); r.loops = edges(r.E, r); return r; })());

/** Points on a limb: along the upper arm, the forearm and the leg, and to the side of them. */
const places = (ps, s) => { const A = ps.arms[s], G = ps.legs[s]; return { up: (a, b) => pt(A.S, A.u1, a * A.near, A.n1, b), fo: (a, b) => pt(A.E, A.u2, a * A.near, A.n2, b), le: (a, b) => pt(G.H, G.u, a * G.k, G.n, b) }; };
/** What is muscle on him, all of it on one grid: of the parts that `has` names. Ends are in his own measures, the middle of the circle at 0, 0. */
function flesh(r, ps, has = () => true) {
  const c = (a, b, ra, rb, z = 0, k = 1) => r.cap(a, b, ra, rb, z, k), d = (a, b, s, h) => r.dent(a, b, s, h * 0.5);
  for (const s of [-1, 1]) { const X = (x, y) => [s * x, y], A = ps.arms[s], { up, fo, le } = places(ps, s);
    if (has("trunk")) { // ribs, waist and hips; the broad muscle of the back at his side; the neck; the belly
      c(X(14, -80), X(14, -42), 24.5, 24, 0, 0.85); c(X(13.5, -42), X(11.5, -6), 23.5, 19.5, 0, 0.9); c(X(11.5, -6), X(15, 24), 19.5, 21.5, 0, 0.9); c(X(15, 24), X(18, 34), 21, 19, 0, 0.9); c(X(25, -66), X(23, -30), 13.5, 12, -3);
      c(X(2.5, -128), X(3, -102), 9, 9.5, -6); c(X(9, -124), X(3, -99), 3.2, 2.4, 1.2); c(X(12, -90), X(31, -90), 11, 11, -2, 0.9); c(X(9, -76), X(25, -75), 13, 13, 6.5, 0.95);
      for (const [y, z] of [[-43, 13], [-29, 12.8], [-15, 12.6]]) c(X(6.6, y - 2), X(6.8, y + 3), 7, 7, z, 1); c(X(6, 0), X(4.4, 30), 8, 7, 11.4); c(X(27, -14), X(27, 9), 8, 8.5, 2);
      d(X(7, -94), X(28, -93), 3, -0.74); d(X(33, -40), X(17, -50), 3.2, -0.8); d(X(29, -28), X(20, -18), 3.6, -0.68); d(X(15.4, -46), X(14.6, 14), 2.6, -0.68); r.dim(X(4, -62), X(28, -60.5), 2.6, 0.2); }
    if (has("arm" + s)) { // the shoulder; the breast and the back go over to the arm, whichever way it points; then the muscles down to the wrist
      c(X(7, -115), pt(A.S, [s, 0], -5, [0, 1], -5), 7, 8.5, -8); c(X(25, -75), up(15, 1), 12.5, 6.5, 6, 0.9); c(X(29, -52), up(14, 8), 10, 6.5, -5); d(X(4, -99.5), pt(A.S, [s, 0], -6, [0, 1], -8), 2.6, 0.9);
      c(up(1, -1), up(28, -2.6), 13.6, 9.2, 0.5); c(up(4, 3), up(30, 3), 12, 9, 0); c(up(0, 0), up(UPPER - 3, 0.5), 12, 8.2, 0); c(up(25, -3), up(44, -4), 6.6, 8, 4.4); c(up(44, -4), up(64, -1.5), 8, 5.4, 4.4); c(up(18, 5), up(40, 6.4), 7.6, 8, 1); c(up(40, 6.4), up(66, 4), 8, 5.6, 1);
      c(fo(-4, 0), fo(56, 0), 8, 5, 0); c(fo(-10, -3.4), fo(13, -4.2), 5.4, 6.6, 2.6); c(fo(13, -4.2), fo(42, -1.8), 6.6, 4.4, 2.2); c(fo(2, 3.6), fo(18, 4.2), 6, 6.8, 2); c(fo(18, 4.2), fo(46, 1), 6.8, 4.4, 1.8); c(fo(54, 0), fo(64, 0), 5, 5.4, 0, 0.8);
      d(up(8, 9), up(20, 5.5), 3, -0.62); d(up(20, 1.8), up(62, 2.4), 2.4, -0.68); d(up(24, -9), up(36, -5.6), 2.4, -0.62); d(fo(6, -0.6), fo(40, 0), 2.4, -0.56); }
    const cut = (at, list) => { for (const [a, w] of list) { r.dent(at(a, -w), at(a, w), 1.7, -1); r.dim(at(a, -w), at(a, w), 1.5, 0.16); } }; if (has("arm" + s)) cut(up, JOINTS.up), cut(fo, JOINTS.fo); if (has("leg" + s)) cut(le, JOINTS.le.slice(1));
    if (has("leg" + s)) { // the thigh with its three muscles in front, the knee, the shin and the two of the calf
      c(X(28, 8), le(18, 9), 10, 11, 0); c(X(5, 42), le(58, -7), 8, 11, -1); c(le(-6, 1), le(54, 1), 19.5, 18, 0); c(le(54, 1), le(102, -0.5), 18, 11.8, 0); c(le(8, 7), le(50, 7), 13, 12.5, 1); c(le(50, 7), le(92, 4.6), 12.5, 8, 1.6); c(le(0, 2), le(60, 1.5), 9, 9.5, 9); c(le(60, 1.5), le(98, 1), 9.5, 5.5, 8); c(le(72, -6), le(99, -6.4), 7.5, 6.8, 5);
      c(le(100, 0), le(124, 0), 11.4, 10.6, 0); c(le(106, 0), le(114, 0.2), 6.6, 6.2, 6.6); c(le(124, 0.6), le(208, -0.4), 9.6, 5.4, 0); c(le(128, -5), le(152, -5.8), 6.6, 8.4, 1.6); c(le(152, -5.8), le(190, -1.8), 8.4, 4, 1.4); c(le(126, 6), le(148, 6.2), 6, 7.4, 1); c(le(148, 6.2), le(184, 2.4), 7.4, 4, 1); c(le(206, 0), le(222, 0), 5.4, 5.8, 0);
      d(le(30, -11), le(86, 2), 3, -0.56); d(le(66, 8.5), le(98, 6.4), 2.8, -0.62); d(le(118, -4), le(122, 5), 2.6, -0.56); d(le(104, -8), le(114, -8), 2.4, -0.62); d(le(104, 8), le(114, 8), 2.4, -0.62); d(le(130, -0.4), le(198, 1.4), 2.2, 0.5); d(le(18, -13), le(16, 3), 2.6, 0.6); } }
  if (has("trunk")) { c([-9, 33], [9, 33], 17, 17, 4.5); c([-4, 44], [4, 44], 13, 13, 5); d([0, -96], [0, -52], 3, -0.9); d([0, -50], [0, 4], 2.6, -0.7); r.dim([-10, -117], [9, -113], 7, 0.36); r.dim([0, -104], [9, -99], 4, 0.16);
    for (const [p, h] of [[[[31, 17], [18, 28], [3, 34]], 0.8], [[[32, 19], [22, 31], [12, 42]], 0.8], [[[-33, 20], [-23, 29], [-10, 33]], 0.7]]) for (let i = 1; i < p.length; i++) d(p[i - 1], p[i], 2.6, h); } // and the folds of the linen
}
/** The joints he is put together by: how far along, how wide, on the upper arm, the forearm and the leg. */
const JOINTS = { up: [[9, 15.5], [UPPER - 7, 9.5]], fo: [[7, 9], [FORE - 3, 6]], le: [[16, 21], [101, 12.6], [121, 10.6], [211, 6.4]] };
/** The lines a pen adds on the form: few and plain, where a lay figure has its seams and its planes meet. Finer where it is light. */
function bodyLines(P, ps, r, has) {
  const k = (p, w = 0.9, lean = 0.5) => { const q = thru(p.map(([x, y]) => [x + off(0.15), y + off(0.15)])), n = q.length - 1; nib(P, q, q.map(([x, y], i) => w * (0.42 + 0.62 * r.at(r.D, x, y)) * (0.14 + 0.86 * Math.pow(Math.sin(Math.PI * Math.pow(i / n, lean < 0.5 ? 0.7 : lean > 0.5 ? 1.45 : 1)), 0.75)))); };
  /** a seam across a limb; `b`: which way it bows */
  const seam = (at, a, w, b) => { const f = (o, e = 0) => at(a + b * (1 - (o / w) ** 2) + e, o); k([-1, -0.5, 0, 0.5, 1].map((v) => f(v * w)), 1.25); k([-0.8, -0.2, 0.5].map((v) => f(v * w, b > 0 ? 1.3 : -1.3)), 0.45); };
  for (const s of [-1, 1]) { const X = (x, y) => [s * x, y], { up, fo, le } = places(ps, s);
    if (has("arm" + s)) { const [[a, aw], [b, bw]] = JOINTS.up, [[c, cw], [d, dw]] = JOINTS.fo; seam(up, a + 2, aw, 4); seam(up, b, bw, -2.4); seam(fo, c, cw, 2.4); seam(fo, d, dw, -1.6); k([up(24, 7), up(40, 6.6), up(58, 4.4)], 0.6); k([fo(16, 3.4), fo(30, 2.6), fo(46, 1)], 0.6, 0.4);
      const e = fo(0, 0); P.moveTo(e[0] + 1.5, e[1]); P.arc(e[0], e[1], 1.5, 0, TAU); k(ring(e[0], e[1], 3.1, 0.3, 5.2).filter((_, i) => i % 2 === 0), 0.6); }
    if (has("leg" + s)) { const [, [b, bw], [c, cw], [d, dw]] = JOINTS.le; seam(le, b, bw, -3); seam(le, c, cw, 3); seam(le, d, dw, -1.6); const e = le(111, 0); P.moveTo(e[0] + 1.8, e[1]); P.arc(e[0], e[1], 1.8, 0, TAU); k(ring(e[0], e[1], 4, 0.3, 5.2).filter((_, i) => i % 2 === 0), 0.65);
      k([le(48, 11), le(70, 9.4), le(94, 6.6)], 0.7, 0.6); k([le(50, -12), le(72, -9), le(92, -6.8)], 0.55); k([le(130, 1), le(160, 1.6), le(196, 0.4)], 0.65, 0.4); k([le(138, -11), le(158, -8.2), le(182, -3.4)], 0.75, 0.6); }
    if (has("trunk")) { k([X(4, -98), X(14, -96), X(26, -98.6)], 0.95); k([X(3, -61.6), X(14, -58.4), X(26, -60.4), X(33, -66)], 1.1, 0.4); k([X(31.6, -6), X(28.4, 4), X(25, 10)], 0.6, 0.35); } }
  if (!has("trunk")) return;
  // the breast is one piece, the belly another; a line down the middle, by which he was measured
  k([[0.2, -96], [0.5, -80], [0, -62]], 0.95); k([[0, -52], [0.3, -24], [0, 8]], 0.8); k([[-29, -24], [-16, -38], [0, -43], [16, -38], [30, -23]], 1.1); k([[-27, -21.6], [-15, -35.6], [0, -40.6], [15, -35.8], [28, -21]], 0.45); k([[-8.4, -121], [0, -117.6], [8.6, -121]], 0.7); k([[-8.6, -111], [0, -107], [9, -111]], 1); k([[-8.8, -109], [0, -105], [9.2, -109]], 0.45);
}
/** The linen, wound round his hips: rolled at the top, one end laid over the other, and the few folds that makes. */
function linenLines(P, ps, r, C) {
  const k = (p, w = 0.8, lean) => ink(P, p, w, lean), lo = places(ps, -1).le, roll = (x) => waist(x) + 5 + 0.6 * Math.sin(x * 0.21);
  k([-38, -26, -13].map((x) => [x, roll(x)]), 0.7); k([-16, -4, 8, 20].map((x) => [x, roll(x) + 0.3]), 0.85); k([15, 24, 31, 38].map((x) => [x, roll(x)]), 0.9); for (const x of [-30, -11, 6, 11, 22, 27, 31]) k([[x - 3.4, waist(x) + 1.2], [x + 0.4, waist(x) + 2.2], [x + 4 + rnd() * 2, roll(x) - 0.6]], 0.5);
  k([[31, 17.4], [20.5, 27], [8, 37], lo(24, -14), lo(31, -12)], 1, 0.4); k([[32, 18.6], [23.6, 27.2], [13, 36.4]], 0.55, 0.35); k([[34, 20], [27, 28.6], [18, 38], [12.6, 45]], 0.75, 0.35); rows(P, r, (a, o) => [o, a], [0, 80], () => 42, { slant: 0.42, bow: 4, from: 0.5, to: 0.95, w: 0.66, gap: 2, own: (p) => (r.at(C, p[0], p[1]) > 0.6 ? 1 : 0) });
  k([[-33, 18.4], [-25, 25], [-13, 30.5], [-4, 31.5]], 0.7, 0.35); k([[-35.6, 24.5], [-29, 31], [-20, 35.6]], 0.5, 0.35); k([lo(13, -17), lo(18, -8), lo(17, 4)], 0.5);
}
/** Creases of the fingers and the palm, and shade where the lamp doesn't reach. */
function handLines(P, r) {
  rows(P, r, (a, o) => [a, o], [-6, 30], () => 15, { gap: 1.35, slant: 0.5, bow: 1, from: 0.46, to: 0.95, w: 0.5, step: 1 });
  for (const q of FINGERS.slice(1)) for (let i = 1; i < 3; i++) { const [x, y, w] = q[i]; ink(P, [[x - 0.3, y - w * 0.8], [x + 0.3, y], [x - 0.2, y + w * 0.8]], 0.5); } for (let i = 1; i < 4; i++) { const a = FINGERS[i][0], b = FINGERS[i + 1][0], y = (a[1] + b[1]) / 2; ink(P, [[20, y - 0.2], [23, y], [25.4, y + 0.1]], 0.7, 0.8); }
  ink(P, [[18.4, -8.4], [13, -3.6], [6.4, -1.6], [2, -1.8]], 0.85, 0.4); ink(P, [[17.4, -7], [17, -1], [19, 3.4]], 0.6); ink(P, [[20, -3], [17.8, 2], [14.6, 8]], 0.6); ink(P, [[20.6, -14.8], [20.6, -13.4], [19.4, -12]], 0.5); ink(P, [[1.4, -4.2], [2, 0], [1.4, 4.4]], 0.65); ink(P, [[-1.4, -3.4], [-0.8, 0], [-1.2, 3]], 0.45);
}
/** The ankle, the instep, the arch and the toes. */
function footLines(P, r) {
  rows(P, r, (a, o) => [o, a], [-10, 36], () => 16, { gap: 1.4, slant: -0.4, bow: 1.5, from: 0.46, to: 0.95, w: 0.52, step: 1 });
  ink(P, [[-3.4, -0.6], [-0.4, 1], [1.4, 4], [-0.6, 5.2]], 0.8); ink(P, [[-9, -2.6], [-2, -3.4], [3.6, -4.4]], 0.6); ink(P, [[11.4, 4], [9.8, 10], [11, 17]], 0.85); ink(P, [[1, 8], [5.6, 16], [8.6, 24]], 0.5); ink(P, [[3.2, 7], [7, 15], [9.6, 22]], 0.4);
  ink(P, [[10.6, 27.5], [11, 31], [11.3, 35.6]], 0.85); ink(P, [[11.6, 34.8], [12.9, 34.4], [13.4, 36], [12.6, 37.2]], 0.55); ink(P, [[9.2, 28.6], [9.5, 31], [10, 33]], 0.6); ink(P, [[11.8, 28.6], [13.2, 29], [14.6, 28.6]], 0.45);
}
const WIDE = [[0, 22], [50, 22], [90, 16], [110, 14], [125, 13], [150, 16], [180, 11], [210, 8], [232, 8]], wide = (a, t = WIDE) => { for (let i = 1; i < t.length; i++) if (a <= t[i][0]) return mix(t[i - 1][1], t[i][1], clamp((a - t[i - 1][0]) / (t[i][0] - t[i - 1][0]))); return t.at(-1)[1]; };
const waist = (x) => 9.5 + 5.5 * (1 - (x * x) / 1100), hemAt = (o) => 33 - 0.16 * o + 0.006 * o * o;
/** The linen: what of him lies between the belt and the hem round each thigh, and a little wider than he is. Under the hem it throws a small shadow. */
function wrap(r, ps, C) {
  for (let j = 258; j < 360; j++) C.fill(-9, j * r.w + 124, j * r.w + 416); for (let j = 262; j < 356; j++) for (let i = 130, o = j * r.w + i; i < 410; i++, o++) { if (r.E[o] < -1.1) { C[o] = Math.max(-9, r.E[o] + 1.1); continue; } const x = i + r.x0, y = j + r.y0; let v = Math.min(r.E[o] + 1.1, y - waist(x)); for (const s of [-1, 1]) { const l = ps.legs[s], X = x - l.H[0], Y = y - l.H[1], O = X * l.n[0] + Y * l.n[1]; if (O > -27) v = Math.min(v, hemAt(clamp(O, -22, 24)) + (s < 0 ? -2.5 : 2) + 0.5 * Math.sin(O * 0.42 + s) - (X * l.u[0] + Y * l.u[1])); } C[o] = v; if (v < 0 && v > -7 && y > 20) r.D[o] = Math.min(1, r.D[o] + 0.3 * Math.exp(v / 2.6)); }
  return edges(C, r, [128, 412, 260, 358]);
}
const FINE = { from: 0.4, to: 0.86, gap: 1.5, w: 0.56 }, CROSS = { from: 0.7, to: 1.05, gap: 1.9, w: 0.42 }, LIT = { from: 0.19, to: 0.02, light: true, gap: 1.7, w: 0.4 };
/** Shade with the pen, and the light with white chalk: each row goes across a part and bends over it. */
function shading(dark, pale, r, ps, has) {
  const both = (place, span, half, k, bow, own) => { rows(dark, r, place, span, half, { ...FINE, slant: 0.42 * k, bow, own }); rows(dark, r, place, span, half, { ...CROSS, slant: -0.5 * k, bow, own }); rows(pale, r, place, span, half, { ...LIT, slant: 0.42 * k, bow, own }); };
  const clear = (p) => { let v = 1; for (const s of [-1, 1]) { const A = ps.arms[s], x = p[0] - A.S[0], y = p[1] - A.S[1]; v *= 1 - soft(x * A.u1[0] + y * A.u1[1], 0, 14) * (1 - soft(Math.abs(x * A.n1[0] + y * A.n1[1]), 17, 27)); } return v; }; // where the arm begins, its own rows take over
  seed(62); if (has("trunk")) both((a, o) => [o, a], [-128, -14], () => 46, 1, 5, clear); seed(63); if (has("belly")) both((a, o) => [o, a], [-14, 30], () => 44, 1, 5);
  for (const s of [-1, 1]) { const { up, fo, le } = places(ps, s), arm = (a, o) => { const k = soft(a, UPPER - 9, UPPER + 9), p = up(Math.min(a, UPPER), o), q = fo(Math.max(a - UPPER, 0), o); return [mix(p[0], q[0], k), mix(p[1], q[1], k)]; }; seed(70 + s); if (has("arm" + s)) both(arm, [-4, 134], () => 17, s, 3, (p, a) => soft(a, -2, 12)); seed(75 + s); if (has("leg" + s)) both(le, [22, 218], (a) => wide(a), s, 3.5); }
}
/** His hands and feet, each on a grid of its own, lit as it is turned. */
const endsOf = (ps) => [-1, 1].flatMap((s) => { const A = ps.arms[s], G = ps.legs[s]; return [{ key: "hand" + s, hand: true, r: handRelief(), o: A.W, u: A.u2, n: A.n2 }, { key: "foot" + s, r: footRelief(), o: pt(G.H, G.u, 216 * G.k, G.n, 0), u: G.u, n: G.n }].map((e) => ({ ...e, loops: e.r.loops.map((p) => { const q = p.map(([x, y]) => pt(e.o, e.u, x, e.n, y)); return s < 0 ? q.reverse() : q; }) })); });

const canvas5 = (key) => (kept["5" + key] ??= sheetCanvas());
/** The man, in his own measures. `b`: how much light is on him. What is at rest is kept, and only the limb that goes round is made again. In pieces (`yield`), so that no single picture has to wait for all of it. */
function* man5(t, b, onto) {
  const ps = pose(t * 360), INK = LOOK.bodyInk, CREAM = LOOK.bodyEdge, grid = (k) => (kept["5" + k] ??= new Relief(-270, -270, 540, 540, 1, 2.1, 2.6)), r = grid("body"), rest = grid("rest"), key = ps.side + ps.moves.join(), legs = ps.moves.some((m) => m.startsWith("leg")), still = (k) => !ps.moves.includes(k), moves = (k) => !still(k), all = () => [new Path2D(), new Path2D(), new Path2D()];
  const at = ps.moves.flatMap((m) => { const s = ps.side, { up, fo, le } = places(ps, s), arm = m.startsWith("arm"); return (arm ? [[s * 7, -115], [s * 13, -52], up(0, 0), up(UPPER, 0), fo(66, 0)] : [[-46, 0], [46, 70], le(0, 0), le(224, 0)]).map(([x, y]) => [x + 270, y + 270, arm ? 24 : 29]); }), now5 = [[0, -1], [0, 1], [1, -1], [1, 1]].map(([k, d]) => clamp(Math.round(d * Math.max(...at.map((p) => d * p[k] + p[2]))), 0, 540)), was5 = rest.key === key ? r.box : now5, box = now5.map((v, i) => (i % 2 ? Math.max : Math.min)(v, was5[i])); r.box = now5; const linenBox = [128, 412, 260, 358], F = canvas5("skin"), N = canvas5("linen");
  if (rest.key !== key) { rest.key = key; rest.clear(); flesh(rest, ps, still); yield; rest.light(); yield; rest.C ??= new Float32Array(rest.S.length).fill(-9); if (!legs) rest.cloth = wrap(rest, ps, rest.C); r.from(rest); r.tone(F, FLESH); if (!legs) r.tone(N, LINEN, rest.C, linenBox);
    rest.pen = all(); const alone = (k) => still(k) && (k !== "trunk" || ps.moves.every((m) => m.startsWith("leg"))); yield; shading(rest.pen[0], rest.pen[1], r, ps, alone); yield; seed(65); bodyLines(rest.pen[0], ps, r, still); if (!legs) { seed(66); linenLines(rest.pen[2], ps, r, rest.C); } yield; } else r.from(rest, box);
  flesh(r, ps, moves); r.light(LAMP, box); const C = rest.C, cloth = legs ? wrap(r, ps, C) : rest.cloth; r.tone(F, FLESH, r.E, box); if (legs) r.tone(N, LINEN, C, linenBox); yield;
  const [dark, pale, linen] = all(), loops = edges(r.E, r), ends = endsOf(ps), rim = new Path2D(), him = along(new Path2D(), loops); shading(dark, pale, r, ps, (k) => moves(k) || (k === "trunk" && !ps.moves.every((m) => m.startsWith("leg")))); seed(65); bodyLines(dark, ps, r, moves); if (legs) { seed(66); linenLines(linen, ps, r, C); }
  const past = (e, q) => (q[0] - e.o[0]) * e.u[0] + (q[1] - e.o[1]) * e.u[1]; contour(rim, loops, { skip: (q) => ends.some((e) => past(e, q) > -3 && Math.hypot(q[0] - e.o[0], q[1] - e.o[1]) < 22) }); for (const e of ends) contour(rim, e.loops, { hi: 0.72, skip: (q) => past(e, q) < -3 });
  yield;
  onto(() => { // draw it
  // (a shape filled with its tones has a smooth edge; the same shape as a clip has not)
  const cloth5 = (c, r, P, o = [0, 0], u = [1, 0], n = [0, 1]) => { const f = g.createPattern(c, "no-repeat"), k = 1 / r.res, x = r.x0 - k / 2, y = r.y0 - k / 2; f.setTransform({ a: u[0] * k, b: u[1] * k, c: n[0] * k, d: n[1] * k, e: o[0] + u[0] * x + n[0] * y, f: o[1] + u[1] * x + n[1] * y }); g.fillStyle = f; g.fill(P); };
  const ink5 = (P, a) => { g.fillStyle = INK; g.globalAlpha = a; for (const p of [P].flat()) g.fill(p); g.globalAlpha = 1; }; g.imageSmoothingQuality = "high";
  cloth5(F, r, him);
  for (const e of ends) { const c = canvas5(e.key), sig = e.u.map((v) => v.toFixed(3)).join(); if (c.at !== sig) { c.at = sig; e.r.turn([LAMP[0] * e.u[0] + LAMP[1] * e.u[1], LAMP[0] * e.n[0] + LAMP[1] * e.n[1], LAMP[2]]); e.r.tone(c, FLESH); const x = c.getContext("2d"), s = x.createLinearGradient(0, 0, 12 * e.r.res, 0); s.addColorStop(0, "rgba(0,0,0,0)"); s.addColorStop(1, "#000"); x.globalCompositeOperation = "destination-in"; x.fillStyle = s; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = "source-over"; c.pen = new Path2D(); seed(67); (e.hand ? handLines : footLines)(c.pen, e.r); }
    const P = along(new Path2D(), e.loops); cloth5(c, e.r, P, e.o, e.u, e.n); g.save(); g.clip(P); g.transform(e.u[0], e.u[1], e.n[0], e.n[1], e.o[0], e.o[1]); ink5(c.pen, 0.78); g.restore(); }
  g.fillStyle = CREAM; g.globalAlpha = 0.5; g.fill(rest.pen[1]); g.fill(pale); ink5([rest.pen[0], dark], 0.8);
  // the linen: a light edge against what is behind him, an inked one where it lies on him
  const edge = new Path2D(), hem = new Path2D(), on = (q) => r.at(r.E, q[0], q[1]) > 0.8; contour(edge, cloth, { skip: on }); rim.addPath(edge); cloth5(N, r, along(new Path2D(), cloth)); g.save(); g.clip(along(new Path2D(), cloth)); ink5(legs ? linen : rest.pen[2], 0.72); g.restore();
  for (const p of cloth) { let A = []; const flush = () => { if (A.length > 3) nib(hem, A, A.map((q) => 0.55 + 0.35 * Math.sin(q[0] * 0.17 + q[1] * 0.11))); A = []; }; for (let i = 0; i <= p.length; i++) { const q = p[i % p.length]; on(q) ? A.push(q) : flush(); } flush(); } ink5(hem, 0.85);
  ink5(rim, 0.8); putHead();
  // little light at first: he is as dark as the page he is drawn on.
  g.globalCompositeOperation = "source-atop"; g.fillStyle = `rgba(30,20,11,${0.5 * (1 - b)})`; g.fillRect(-350, -350, 700, 700); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  });
}
/** His other pose, as thin lines on the page: the arms raised to the crown, the legs apart. */
function other5() {
  const ps = { arms: {}, legs: {} }, r = new Relief(-270, -270, 540, 540, 1, 2.1, 2.6); for (const s of [-1, 1]) { ps.arms[s] = armAt(s, deg(51)); ps.legs[s] = legAt(s, deg(150)); } flesh(r, ps); r.light();
  const all = [edges(r.E, r), ...endsOf(ps).map((e) => e.loops)].map((l) => along(new Path2D(), l));
  const c = sheetCanvas(Math.round(SIZE * 0.78)), was = g; g = c.getContext("2d"); const k = c.width / 546; g.scale(k, k); g.translate(273, 273); g.strokeStyle = LOOK.pen; g.lineWidth = 1.5; for (const p of all) g.stroke(p); g.globalCompositeOperation = "destination-out"; for (const p of all) g.fill(p); g = was; g.globalAlpha = 0.3; g.drawImage(c, 350 - 273 * (RAD / 262), 350 - 273 * (RAD / 262), 546 * (RAD / 262), 546 * (RAD / 262)); g.globalAlpha = 1;
}
/** The page: what is written and measured on it, his other pose, and the wheels that will be there, only thought of. */
function page() {
  const P = LOOK.pen, C = MID, R = RAD; g.fillStyle = LOOK.page; g.fillRect(0, 0, 700, 700); seed(7); for (let i = 0; i < 2600; i++) { g.globalAlpha = rnd() * 0.06; g.fillStyle = rnd() < 0.5 ? "#fff" : "#000"; g.fillRect(rnd() * 700, rnd() * 700, 1 + rnd() * 1.6, 1 + rnd() * 1.6); } g.globalAlpha = 1;
  seed(5); for (let i = 0; i < 9; i++) glow(rnd() * 700, rnd() * 700, 60 + rnd() * 150, i % 2 ? LOOK.warm : LOOK.blot, 0.16); for (let i = 0; i < 90; i++) dot(rnd() * 700, rnd() * 700, rnd() * 2.4, LOOK.fox, 0.1 + rnd() * 0.2);
  const w = (s, x, y, z = 14, a = 0.58) => mirrored(s, x, y, z, P, a); ["Vetruvio architecto mette", "che lle misure dell’omo sono", "dalla natura distribuite"].forEach((s, i) => w(s, 232 - i * 12, 638 + i * 19)); ["dove passa la mano", "la carta prende vita", "e l’una rota move l’altra"].forEach((s, i) => w(s, 676 - i * 4, 638 + i * 19)); w("il tempo apre la carta", 676, 40); w("rotella a vento", 118, 62, 11, 0.5);
  seed(8); pen(seg([145, 120], [555, 119], [556, 599], [144, 600], [145, 120]), 0.9, P, 0.32); fill(ring(...C, R + 2), LOOK.disc);
  g.save(); path(ring(...C, R + 2)); g.clip(); hatch(ring(...C, R), { ang: 0.8, gap: 9, c: LOOK.chalk, a: 0.12 }); for (const s of [-1, 1]) pen(seg([350 + s * 205, 120], [350 - s * 205, 600]), 0.6, P, 0.16, 1); pen(seg([350, 100], [350, 600]), 0.6, P, 0.2, 1); pen(seg([100, 350], [600, 350]), 0.6, P, 0.14, 1);
  for (const x of [...INSIDE.filter((x) => !x.pin).map((x) => [x.on.x, x.on.y, x.r]), [BAL.x, BAL.y, BAL.r], [ESC.on.x, ESC.on.y, ESC.r]]) { g.setLineDash([7, 5 + rnd()]); circle(350 + x[0], 350 + x[1], x[2], 0.7, P, 0.27); g.setLineDash([]); for (const [a, b] of [[4, 0], [0, 4]]) pen([[350 + x[0] - a, 350 + x[1] - b], [350 + x[0] + a, 350 + x[1] + b]], 0.8, P, 0.45, 1); } g.restore();
  other5();
}
/** The clock's plate: brushed from the middle outwards, with a sink for every wheel. */
function plate() {
  const C = MID; g.save(); path(ring(...C, RAD + 2)); g.clip(); g.fillStyle = LOOK.plate; g.fillRect(90, 90, 520, 520); glow(300, 290, 330, LOOK.warm, 0.34); g.translate(...C); seed(14); g.strokeStyle = LOOK.plateLine; g.lineCap = "round";
  for (let i = 0; i < 1500; i++) { const q = rnd() * TAU, a = 30 + Math.sqrt(rnd()) * 205, b = Math.min(238, a + 12 + rnd() * 50), v = 0.5 + 0.5 * Math.cos(2 * (q + 0.74)); g.globalAlpha = (0.05 + rnd() * 0.12) * (0.35 + 0.65 * v); g.lineWidth = 0.4 + rnd() * 0.4; g.beginPath(); g.moveTo(Math.cos(q) * a, Math.sin(q) * a); g.lineTo(Math.cos(q + 0.004) * b, Math.sin(q + 0.004) * b); g.stroke(); } g.globalAlpha = 1;
  const sink = (x, y, r) => { dot(x, y, r, LOOK.sink, 0.72); const s = g.createLinearGradient(x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7); s.addColorStop(0, "rgba(0,0,0,.75)"); s.addColorStop(0.5, css([120, 92, 58], 0.18)); s.addColorStop(1, css([196, 160, 110], 0.55)); g.strokeStyle = s; g.lineWidth = 1.3; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); for (let v = r - 3; v > 6; v -= 3.2 + rnd() * 2) { const q = rnd() * TAU; g.globalAlpha = 0.05 + rnd() * 0.08; g.strokeStyle = LOOK.plateLine; g.lineWidth = 0.5; g.beginPath(); g.arc(x, y, v, q, q + 1 + rnd() * 4); g.stroke(); } g.globalAlpha = 1; };
  const b = (i, r) => sink(arb(i).x, arb(i).y, r); sink(0, 0, 94); b("barrel", 112); b("third", 75); b("fourth", 62); b("side", 65); sink(BAL.x, BAL.y, 57); b("escape", 41);
  circle(0, 0, 241.5, 0.6, LOOK.plateLine, 0.4); circle(0, 0, 226, 0.5, LOOK.plateLine, 0.25); g.restore();
}
/** What the page outside becomes: lit by the clock, with the rays and circles an engraver puts round such a thing. */
function halo() {
  glow(350, 350, 470, LOOK.warm, 0.5); g.save(); g.beginPath(); g.rect(0, 0, 700, 700); g.arc(...MID, RIM[1] + 2, 0, TAU); g.clip("evenodd"); g.translate(...MID); seed(33); const P = LOOK.pen;
  for (let i = 0; i < 360; i++) { const q = (i / 360) * TAU, long = i % 30 === 0 ? 96 : i % 10 === 0 ? 62 : i % 5 === 0 ? 36 : 15 + 6 * (i % 2), a = 283, b = a + long * (0.9 + rnd() * 0.2), c = Math.cos(q), s = Math.sin(q); g.strokeStyle = P; g.lineCap = "round"; for (let k = 0; k < 3; k++) { const e = mix(a, b, (k + 1) / 3); g.globalAlpha = (0.34 - 0.1 * k) * (0.7 + rnd() * 0.5); g.lineWidth = 0.75 - 0.18 * k; g.beginPath(); g.moveTo(c * mix(a, b, k / 3), s * mix(a, b, k / 3)); g.lineTo(c * e, s * e); g.stroke(); } }
  g.globalAlpha = 1; for (const [r, w, a] of [[279.5, 0.8, 0.5], [318, 0.6, 0.26], [345, 0.6, 0.18]]) circle(0, 0, r, w, P, a); g.restore();
}
const VEILED = (x, y) => Math.hypot(x, y) < RAD + 3;
/** The plates over the wheels, and over everything what is still paper, or wet with ink. */
function coverOf(t) {
  const T = clockOf(t), n = GRID * GRID, s = 700 / GRID, M = (kept.moments ??= Float32Array.from({ length: n }, (_, o) => moment((o % GRID + 0.5) * s - 350, (Math.floor(o / GRID) + 0.5) * s - 350))), im = (kept.veil ??= new ImageData(GRID, GRID)), px = (kept.veilpx ??= new Uint32Array(im.data.buffer)), c = (kept.mask ??= sheetCanvas(GRID)), x = c.getContext("2d");
  for (let o = 0; o < n; o++) px[o] = Math.round(255 * (1 - toneAt(T, M[o]))) << 24; x.putImageData(im, 0, 0);
  return pane("cover", ALL, () => {
    g.drawImage(c, 0, 0, 700, 700); g.globalCompositeOperation = "source-in"; lay(kept.paper); g.globalCompositeOperation = "source-over";
    // ink runs ahead of the tone, and dries darkest at its edge
    for (let o = 0; o < n; o++) { const d = T - M[o], l = soft(d, -0.05, 0.05); px[o] = l ? (Math.round(255 * clamp((l * (1 - toneAt(T, M[o])) * 0.4 + Math.max(0, 1 - Math.abs(d + 0.01) / 0.026) * 0.16) * (Math.hypot((o % GRID) - GRID / 2, o / GRID - GRID / 2) * s < RAD + 6 ? 1 : 0.5) * (0.85 + 0.3 * lattice[(o * 7) % 4096]))) << 24) | 0x060a11 : 0; } x.putImageData(im, 0, 0); g.drawImage(c, 0, 0, 700, 700);
    g.save(); path(ring(...MID, RAD + 2)); g.clip();
    // the pen's lines of the plates, before they are there
    g.save(); g.translate(...MID); for (const k of COCKS) { const a = there(k.at.x * 1.2, k.at.y * 1.2, 22, t).pen; if (a > 0.01) { g.strokeStyle = LOOK.pen; g.lineWidth = thin(0.7); g.globalAlpha = a * 0.85; g.stroke(loopsOf(k)); circle(k.at.x, k.at.y, 4, 0.6, LOOK.pen, a * 0.8); } } g.restore(); g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-over"; lay(platesOf()); g.globalCompositeOperation = "source-over";
    // the bezel stands over it all and throws its shadow, most of it from where the lamp is
    const v = g.createRadialGradient(357, 358, RAD - 26, 357, 358, RAD + 2); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(0.7, "rgba(0,0,0,.34)"); v.addColorStop(1, "rgba(0,0,0,.72)"); g.fillStyle = v; g.fillRect(95, 95, 510, 510); g.restore();
  }, true);
}
const loopsOf = (k) => (kept["o" + k.id] ??= (() => { const [X, Y, w, h] = k.box, r = { x0: X - 350, y0: Y - 350, w: Math.ceil(w) + 2, h: Math.ceil(h) + 2, res: 1 }, f = new Float32Array(r.w * r.h); f.fill(-9); for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) { const d = cockAt(k, r.x0 + i, r.y0 + j); f[j * r.w + i] = -d; if (d > 4) i += Math.floor(d * 0.7 - 2); } return along(new Path2D(), edges(f, r)); })());
const platesOf = () => kept.plates ?? pane("plates", VEIL, () => { const k = SIZE / 700; for (const c of COCKS) { const p = cockOf(c); g.save(); g.shadowColor = "rgba(0,0,0,.72)"; g.shadowBlur = 8 * k; g.shadowOffsetX = 5 * k; g.shadowOffsetY = 7 * k; lay(p); g.restore(); delete kept["k" + c.id]; } g.translate(...MID); cockFittings(); });

const FIG = [80, 80, 540, 540];
/** The bezel and the shadow it throws on the page. */
const rimOf = () => kept.rim ?? (bezel(), pane("rim", [64, 64, 580, 580], () => { const k = SIZE / 700; g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 12 * k; g.shadowOffsetX = 4 * k; g.shadowOffsetY = 6 * k; lay(kept.bezel); g.shadowColor = "transparent"; delete kept.bezel; }));
const poseOf = (t) => Math.round(t * 720) / 720;
function* figureOf(t) { const tm = poseOf(t); if (kept.fig?.at === tm) return; yield* man5(tm, soft(tm, -0.1, 1), (draw) => pane("fig", FIG, () => { g.translate(...MID); g.scale(RAD / 262, RAD / 262); draw(); })); kept.fig.at = tm; shade5(); const was = g; g = kept.fig.getContext("2d"); g.setTransform(SIZE / 700, 0, 0, SIZE / 700, -kept.fig.X, -kept.fig.Y); g.globalCompositeOperation = "destination-over"; marks(t); g.globalCompositeOperation = "source-over"; g = was; yield; }
/** His shadow, made small: it is soft anyway. */
function shade5() { const n = 180, c = (kept.shade ??= sheetCanvas(n)), x = c.getContext("2d"), k = n / 540, far = 4 * n; if (c.at === kept.fig.at) return c; c.at = kept.fig.at; x.clearRect(0, 0, n, n); x.save(); x.imageSmoothingQuality = "medium"; for (const [X, Y, v, a] of [[10, 14, 24, 0.55], [3, 4.4, 7, 0.6]]) { x.shadowColor = `rgba(0,0,0,${a})`; x.shadowBlur = v * k; x.shadowOffsetX = far + X * k; x.shadowOffsetY = Y * k; x.drawImage(kept.fig, -far, 0, n, n); } x.restore(); return c; }
/** The bezel, he, and where the time is. */
function frontOf(t) {
  rimOf(); return pane("front", ALL, () => {
    const end = soft(t, 0.985, 1); if (end) { g.save(); path(ring(...MID, RAD)); g.clip(); glow(350, 300, 330, "255,196,120", 0.36 * end); g.restore(); }
    lay(kept.rim); g.save(); g.translate(...MID); for (const i of ["out", "small", "fly"]) jewel(arb(i).x, arb(i).y, i === "out" ? 2 : 1.7); g.restore();
    g.drawImage(shade5(), ...FIG); lay(kept.fig);
    const q = t * TAU, X = 350 + Math.sin(q) * (RAD + 6.6), Y = 350 - Math.cos(q) * (RAD + 6.6); glow(X, Y, 20 + 14 * end, LOOK.hotGlow, 0.5 + 0.25 * end); dot(X, Y, 3.9, LOOK.hot); circle(X, Y, 3.9, 0.8, LOOK.bodyEdge, 0.9); dot(X - 1, Y - 1.2, 1, "#fff1d6", 0.8);
  }, true);
}

// ---- what moves
const tau = (a) => a % TAU, angleOf = (c, ph) => tau(c.on.k * ph * TAU + c.off);
/** Where the balance is: it goes through the middle as the escape wheel begins to move. */
const balanceAt = (c) => -FORKSIGN * 1.9 * Math.sin(Math.PI * (c * BEATS - 0.1));
/** Which way the fork leans to take the stone at +30° out of the wheel (and the other into it). */
const FORKSIGN = (() => { const q = ESC.dir + deg(30), X = ESC.on.x + Math.cos(q) * ESC.r - FORK.x, Y = ESC.on.y + Math.sin(q) * ESC.r - FORK.y, inn = [ESC.on.x - FORK.x - X, ESC.on.y - FORK.y - Y]; return -Y * inn[0] + X * inn[1] > 0 ? -1 : 1; })();
const escShape = () => { const R = ESC.r, p = []; for (let i = 0; i < 15; i++) { const q = (i / 15) * TAU, at = (r, d) => p.push([Math.cos(q + d) * r, Math.sin(q + d) * r]); at(R - 9.5, -0.3); at(R - 9, -0.21); at(R - 7.6, -0.15); at(R - 4.4, -0.108); at(R - 0.8, -0.078); at(R + 0.5, -0.012); at(R - 1.2, 0.004); at(R - 5, -0.03); at(R - 8.4, -0.066); at(R - 9.5, -0.1); } return { p, w: windows(6.5, R - 12.6, 5, 0.9) }; };
const ESCAPE = { id: "esc", c: "slate", r: ESC.r, m: 1, shape: escShape() };
const partSheet = (key, s, shape, colour, more) => sheet(key, s, () => { const { p, w = [] } = shape, [hi, mid, lo] = LOOK[colour], b = () => { g.beginPath(); p[0][0].length ? p.forEach(poly) : poly(p); w.forEach(poly); }; seed(5); b(); g.fillStyle = css(mid); g.fill("evenodd"); g.save(); b(); g.clip("evenodd"); for (let i = 0; i < 24; i++) { const q = rnd() * TAU, v = rnd() * s * 0.8; glow(Math.cos(q) * v, Math.sin(q) * v, 3 + rnd() * s * 0.25, (rnd() < 0.5 ? hi : lo).join(), 0.25); } for (let v = 2; v < s; v += 1.1) { const q = rnd() * TAU; g.globalAlpha = 0.1 + rnd() * 0.2; g.strokeStyle = css(rnd() < 0.5 ? hi : lo); g.lineWidth = 0.4; g.beginPath(); g.arc(0, 0, v, q, q + 1 + rnd() * 3); g.stroke(); } g.lineWidth = 1.8; g.globalAlpha = 0.25; g.strokeStyle = css(lo); b(); g.stroke(); g.restore(); g.globalAlpha = 1; more?.(); g.strokeStyle = LOOK.ink; g.lineWidth = 0.55; g.lineJoin = "round"; g.globalAlpha = 0.9; b(); g.stroke(); g.globalAlpha = 1; });
const partTone = (key, s, shape, colour, fine = 0.8) => sheet(key, s, () => { const { p, w = [] } = shape; g.beginPath(); p[0][0].length ? p.forEach(poly) : poly(p); w.forEach(poly); g.fillStyle = colour; g.fill("evenodd"); }, fine), partLine = (key, s, shape) => sheet(key, s, () => { const { p, w = [] } = shape; g.beginPath(); p[0][0].length ? p.forEach(poly) : poly(p); w.forEach(poly); g.strokeStyle = LOOK.pen; g.lineWidth = 0.6; g.stroke(); });
/** A part with its shadow, its side and its lit edge. */
function part(key, s, shape, colour, x, y, a, z, lit, more) { const [hi, , lo] = LOOK[colour]; put(partTone(key + "d", s, shape, "#000", 0.5), x + 1.5 + z * 0.9, y + 2 + z * 1.3, a, 0.4); put(partTone(key + "e", s, shape, css(rgb3(lo, [12, 8, 5], 0.45))), x + 0.8, y + 1.05, a); put(partTone(key + "h", s, shape, css(hi)), x - 0.3, y - 0.4, a); put(partSheet(key, s, shape, colour, more), x, y, a); if (lit > 0.01) put(partTone(key + "h", s, shape, css(hi)), x, y, a, lit); }
/** The balance: a slim rim, its timing screws, three arms. */
const BALANCE = (() => { const screws = Array.from({ length: 18 }, (_, i) => { const q = (i / 18) * TAU + 0.1, at = (r, d) => [Math.cos(q) * r - Math.sin(q) * d, Math.sin(q) * r + Math.cos(q) * d]; return [at(49.6, -1.2), at(52.6, -1.2), at(52.6, 1.2), at(49.6, 1.2)]; }); return { p: [ring(0, 0, 50), ...screws], w: windows(5.5, 45.6, 3, 1.15) }; })();
const FORKSHAPE = (() => { const H = ESC.r / Math.cos(deg(30)), body = []; const Q = (s) => [-H + Math.cos(deg(30)) * (ESC.r + 1.2), s * Math.sin(deg(30)) * (ESC.r + 1.2)]; for (const s of [-1, 1]) { const [x, y] = Q(s); body.push(limb([[1, 0], [x * 0.35 + 3, y * 0.5], [x + 3.4, y * 1.02]], [3, 2, 2.4])); } body.push(limb([[0, 0], [20, 0], [37, 0]], [3, 1.2, 1.9])); for (const s of [-1, 1]) body.push(limb([[36.4, 0], [40, s * 3.4], [45, s * 3.8]], [1.4, 1.5, 0.8])); return { Q, body }; })();
const forkSheet = (key, colour, line) => sheet(key, 52, () => { if (!line) for (const s of [-1, 1]) { const [x, y] = FORKSHAPE.Q(s); g.save(); g.translate(x, y); g.rotate(s * 0.22); g.fillStyle = colour ?? LOOK.ruby[1]; g.fillRect(-3.8, -1.6, 7.6, 3.2); if (!colour) { g.strokeStyle = LOOK.ink; g.lineWidth = 0.45; g.strokeRect(-3.8, -1.6, 7.6, 3.2); g.fillStyle = LOOK.ruby[0]; g.globalAlpha = 0.6; g.fillRect(-3.4, -1.3, 6.8, 0.7); g.globalAlpha = 1; } g.restore(); } if (!colour) for (const b of FORKSHAPE.body) outline(b, line ? 1.1 : 1.3, line ? LOOK.pen : LOOK.ink, 0.9); if (line) g.globalCompositeOperation = "destination-out"; for (const b of FORKSHAPE.body) fill(b, colour ?? css(LOOK.slate[1])); if (!colour && !line) for (const b of FORKSHAPE.body) { g.save(); g.translate(-0.3, -0.5); outline([b[6], b[10], b[14]].filter(Boolean), 0.5, css(LOOK.slate[0]), 0.6, false); g.restore(); } });
/** The spring in the barrel: wound round its arbor at the start, out against the wall when its time has run. */
const springOf = (t) => { const at = Math.round(t * 200) / 200, k = sheet("spring", 95, () => {}); if (k.at !== at) { k.at = at; const was = g; g = k.getContext("2d"); g.clearRect(-95, -95, 190, 190); const N = 12, w = 2.3, p = [], tight = (v) => 15 + v * N * w, loose = (v) => 91 - (1 - v) * N * w; for (let i = 0; i <= 800; i++) { const v = i / 800, r = mix(tight(v), loose(v), at * (0.86 + 0.14 * v)) + Math.sin(v * 50) * 0.12, q = v * TAU * (N + (1 - at) * 3); p.push([Math.cos(q) * r, Math.sin(q) * r]); } for (const [i, lw, al] of [[0, 2.1, 0.95], [1, 1.1, 0.95], [2, 0.35, 0.5]]) { g.strokeStyle = LOOK.spring[i]; g.lineWidth = lw; g.globalAlpha = al; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); } g.globalAlpha = 1; g = was; } return k; };
const hairspring = (b, c, w, a) => { g.strokeStyle = c; g.lineWidth = thin(w); g.globalAlpha = a * Math.min(1, w / thin(w) + 0.15); g.beginPath(); for (let i = 0; i <= 190; i++) { const v = i / 190, r = 5 + v * 26, q = v * TAU * 7.2 + b * (1 - v) + 0.9 - 7.2 * TAU, x = BAL.x + Math.cos(q) * r, y = BAL.y + Math.sin(q) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); g.globalAlpha = 1; };

/** Each thing that turns, from the lowest to the highest: where it is and how wide, and `go(tone, pen)` draws it, either in its tones or as lines. */
function things(t, c) {
  const ph = phase(c), speed = Math.abs(train.v) + BEATS / 30, list = [], lit = (id) => (train.glow[id] ?? 0) * 0.1, add = (x, y, r, go, out = false) => list.push({ x, y, r, go, out });
  const wheel = (w) => { const a = angleOf(w, ph), x = w.on.x, y = w.on.y; add(x, y, wide1(w), (line) => { if (line) return put(lineOf(w), x, y, a, line); drawWheel(w, x, y, a, w.z, 1, lit(w.on.id), (Math.abs(w.on.k) * speed * w.n) / 60); }, OUTSIDE.has(w.on.id)); };
  const b = arb("barrel"), sp = tau(cogOf("barrel1").on.k * ph * TAU + cogOf("barrel1").off); add(b.x, b.y, 92, (line) => { put(springOf(t), b.x, b.y, sp, line ? line * 0.35 : 1); });
  for (const w of COGS) if (w.z < 3) wheel(w);
  const ea = tau((ph % 1) * TAU + ESC.dir + deg(30)); add(ESC.on.x, ESC.on.y, 40, (line) => line ? put(partLine("escl", 39, ESCAPE.shape), ESC.on.x, ESC.on.y, ea, line) : part("esc", 39, ESCAPE.shape, "slate", ESC.on.x, ESC.on.y, ea, 2, lit("escape"), () => circle(0, 0, 3.6, 0.5, LOOK.ink, 0.8)));
  for (const w of COGS) if (w.z >= 3) wheel(w);
  const free = clamp(Math.abs(train.v) * 3), u = ((c * BEATS) % 2 + 2) % 2, side = (u < 1 ? 1 : -1) * (2 * clamp((u % 1) * 5) - 1), fa = ESC.dir + side * 0.1 * (1 - free) * FORKSIGN;
  add(FORK.x, FORK.y, 50, (line) => { if (line) return put(forkSheet("forkl", null, true), FORK.x, FORK.y, fa, line); put(forkSheet("forkd", "#000"), FORK.x + 2.6, FORK.y + 3.8, fa, 0.4); put(forkSheet("fork"), FORK.x, FORK.y, fa); });
  const s = balanceAt(c), ba = ESC.dir + s; add(BAL.x, BAL.y, 54, (line) => { if (line) { put(partLine("ball", 54, BALANCE), BAL.x, BAL.y, ba, line); return hairspring(s, LOOK.pen, 0.5, line * 0.6); } part("bal", 54, BALANCE, "ochre", BAL.x, BAL.y, ba, 4, 0, () => { circle(0, 0, 47.9, 0.4, LOOK.ink, 0.5); circle(0, 0, 4, 0.5, LOOK.ink, 0.8); }); hairspring(s, "#000", 1.1, 0.35); hairspring(s, LOOK.hair, 0.5, 0.62); });
  // winding: the crown's stem, its wheel, the ratchet and its click
  const w = train.wind, ca = meshed(w, RAT.n, CROWN.n, Math.PI); add((CROWN.x + RAT.x) / 2 - 30, RAT.y, 90, (line) => {
    if (line) { put(lineOf(RAT), RAT.x, RAT.y, w, line); return put(lineOf(CROWN), CROWN.x, CROWN.y, ca, line); }
    const Y = CROWN.y; g.fillStyle = grad(0, Y - 2.2, 0, Y + 2.2, [0, css(LOOK.slate[1])], [0.35, css(LOOK.slate[0])], [1, css(LOOK.slate[2])]); g.fillRect(-252, Y - 2, 78, 4); g.strokeStyle = LOOK.ink; g.lineWidth = 0.5; g.strokeRect(-254, Y - 2, 80, 4);
    drawWheel(CROWN, CROWN.x, CROWN.y, ca, 2, 1, lit("crown")); drawWheel(RAT, RAT.x, RAT.y, w, 2, 1, lit("crown")); screw(CROWN.x, CROWN.y, 3, 0.5);
    const cl = Math.abs(Math.sin((w * RAT.n) / 2)) * 0.1; g.save(); g.translate(RAT.x + 32, RAT.y - 25); g.rotate(cl); const l = limb([[0, 0], [-3.4, 7], [-6.6, 11.6]], [3.2, 2.2, 0.5]); fill(l, css(LOOK.slate[1])); outline(l, 0.5, LOOK.ink, 0.9); screw(0, 0, 2.3, 0.7); g.restore(); });
  const F = arb("fly"), fq = tau(F.k * ph * TAU); add(F.x, F.y, 25, () => { const v = clamp(1.3 - Math.abs(train.v) * 0.18, 0.35, 1), k = sheet("fan", 25, () => { seed(4); const [hi, mid, lo] = LOOK.bone; for (const s of [-1, 1]) { const b = [[s * 3, -0.8], [s * 7, -1.1], [s * 9, -5.4], [s * 22, -6], [s * 22, 6], [s * 9, 5.4], [s * 7, 1.1], [s * 3, 0.8]]; fill(b, css(mid)); hatch(b, { ang: 1.5, gap: 1.7, c: css(hi), a: 0.35, w: 0.6 }); hatch(b, { ang: 0.1, gap: 2.2, c: css(lo), a: 0.5, w: 0.5 }); outline(b, 0.55, LOOK.ink, 0.9); } dot(0, 0, 3.4, css(LOOK.slate[1])); circle(0, 0, 3.4, 0.5, LOOK.ink, 0.9); }); put(sheet("fand", 25, () => { for (const s of [-1, 1]) g.fillRect(s > 0 ? 8 : -22, -6, 14, 12); }, 0.5), F.x + 3.4, F.y + 5, fq, 0.35 * v); put(k, F.x, F.y, fq, v); if (Math.abs(train.v) > 1.5) dot(F.x, F.y, 22, css(LOOK.bone[1]), 0.2); }, true);
  return list;
}
/** The crown outside, on its stem. */
function drawCrown() {
  const Y = 350 + CROWN.y, [hi, mid, lo] = LOOK.ochre, X = 57; g.fillStyle = grad(0, Y - 4, 0, Y + 4, [0, css(LOOK.slate[1])], [0.35, css(LOOK.slate[0])], [1, css(LOOK.slate[2])]); g.fillRect(X + 15, Y - 3.4, 9, 6.8); g.strokeStyle = LOOK.ink; g.lineWidth = 0.6; g.strokeRect(X + 15, Y - 3.4, 9, 6.8);
  g.save(); g.beginPath(); g.roundRect(X, Y - 14, 16, 28, 3.4); g.fillStyle = grad(0, Y - 14, 0, Y + 14, [0, css(mid)], [0.3, css(rgb3(hi, mid, 0.25))], [0.65, css(rgb3(mid, lo, 0.4))], [1, css(lo)]); g.fill(); g.clip(); const go = (((train.wind * 1.7) % 0.0909) + 0.0909) % 0.0909; for (let i = -11; i <= 11; i++) { const v = i / 11 + go, yy = Y + Math.sin((v * Math.PI) / 2) * 14; for (const [d, c, a] of [[0, LOOK.ink, 0.75], [0.8, css(hi), 0.4]]) { g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = 0.7; g.beginPath(); g.moveTo(X + 1.6, yy + d); g.lineTo(X + 14.4, yy + d); g.stroke(); } } g.restore(); g.globalAlpha = 1;
  const l = (train.glow.crown ?? 0) * 0.12; if (l > 0.01) { g.globalAlpha = l; g.fillStyle = css(hi); g.beginPath(); g.roundRect(X, Y - 14, 16, 28, 3.4); g.fill(); g.globalAlpha = 1; } g.strokeStyle = LOOK.ink; g.lineWidth = 0.8; g.beginPath(); g.roundRect(X, Y - 14, 16, 28, 3.4); g.stroke();
}

// ---- the hand on it: a wheel taken and turned takes the whole train with it; let go, it runs on and comes back to its own pace. The time worked never changes
const isThere = (x, y, t) => VEILED(x, y) && linesAt(clockOf(t), moment(x, y)) > 0.5;
/** What is under a point (700 wide), the top floor first. */
function wheelAt(x, y, t) {
  const X = x - MID[0], Y = y - MID[1], out = Math.hypot(X, Y) > RIM[1]; if (Math.abs(X + 284) < 16 && Math.abs(Y - CROWN.y) < 20) return { id: "crown" }; if (!out && !isThere(X, Y, t)) return null;
  if (!out && Math.hypot(X - RAT.x, Y - RAT.y) < 30) return { id: "crown" }; if (!out && Math.hypot(X - ESC.on.x, Y - ESC.on.y) < ESC.r) return arb("escape");
  return COGS.filter((c) => (out ? OUTSIDE.has(c.on.id) : c.on.id === "rim" || !OUTSIDE.has(c.on.id)) && Math.hypot(X - c.on.x, Y - c.on.y) < c.r + c.m + (out ? 3 : 0)).at(-1)?.on ?? null;
}
/** One step of the train. True while something still moves by hand. */
function stepTrain(d, calm) {
  const MAX = 7, TOOTH = 1 / ESC.n;
  if (train.held && train.held.id !== "crown") { const want = (train.goal - train.extra) / Math.max(d, 0.001), v = clamp(want * 0.45, -MAX, MAX); train.v += (v - train.v) * Math.min(1, d * 22); train.extra += train.v * d; if (Math.abs(train.goal - train.extra) > 2.5) train.goal = train.extra + Math.sign(train.goal - train.extra) * 2.5; }
  else if (Math.abs(train.v) > 0.06) { train.v *= Math.exp(-d / 0.95); train.extra += train.v * d; } else { train.v = 0; const r = Math.round(train.extra / TOOTH) * TOOTH; train.extra += (r - train.extra) * Math.min(1, d * 9); if (Math.abs(r - train.extra) < 1e-5) train.extra = r; }
  const on = {}; if (train.hover) { on[train.hover.id] = 1; for (const b of DRIVES[train.hover.id] ?? []) on[b.id] = 0.4; } let busy = Math.abs(train.v) > 0;
  for (const id of [...ARB.map((a) => a.id), "crown"]) { const g0 = train.glow[id] ?? 0, to = on[id] ?? 0, g1 = calm || Math.abs(to - g0) < 0.01 ? to : g0 + (to - g0) * Math.min(1, d * 6); train.glow[id] = g1; if (g1 !== g0) busy = true; }
  return busy || Math.abs(train.extra / TOOTH - Math.round(train.extra / TOOTH)) > 1e-4;
}

/** @type {import("../scene").OpenScene} */
export function open(canvas, options) {
  const x = canvas.getContext("2d", { alpha: false }), calm = options.calm; let t = 0, clock = 0, last = 0, dirty = true, was = 0, wasY = 0, seen = NaN, quiet = 0, shown = null, work = null;
  const size = (px) => { SIZE = Math.max(64, Math.round(px)); canvas.width = canvas.height = SIZE; kept = {}; dirty = true; shown = work = null; }, angle = (a, X, Y) => Math.atan2(Y - MID[1] - a.y, X - MID[0] - a.x);
  /** What only changes with the time, made again in pieces. What is on the screen is `shown`, until all of it is there. */
  function* making(t) {
    if (!kept.ground) { pane("ground", ALL, page); pane("ground2", ALL, () => { lay(kept.ground); halo(); plate(); }); kept.paper = kept.ground; kept.ground = kept.ground2; delete kept.ground2; pane("bracket", [118, 62, 118, 118], () => { g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = (6 * SIZE) / 700; g.shadowOffsetX = (3 * SIZE) / 700; g.shadowOffsetY = (4 * SIZE) / 700; lay(bracket()); g.shadowColor = "transparent"; }); delete kept.kout; }
    yield* figureOf(t); coverOf(t); yield; frontOf(t); kept.state = new Map(); shown = t;
  }
  /** `slowly`: the time goes on as it does, so each picture does a little of it; without that, all of it now. */
  const make = (slowly) => {
    const end = performance.now() + 9; if (slowly) { work ??= making(t); do if (work.next().done) { work = null; return true; } while (performance.now() < end); return false; }
    for (let i = 0; i < 2 && (work || shown !== t); i++) { work ??= making(t); while (!work.next().done); work = null; } return true;
  };
  /** Draws a part of it (in units; all of it without one). Whole pixels, so that what stands still stays exactly as it is. */
  const paint = (box) => {
    const k = SIZE / 700, px = box && [Math.floor(box[0] * k), Math.floor(box[1] * k), Math.ceil(box[2] * k), Math.ceil(box[3] * k)], t = shown, list = things(t, clock), pens = [], outs = []; g = x; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.imageSmoothingQuality = "medium"; g.save(); if (px) { g.beginPath(); g.rect(...px); g.clip(); } lay(kept.ground, px); g.setTransform(k, 0, 0, k, 0, 0); g.translate(...MID);
    list.forEach((o, i) => { if (box && (350 + o.x + o.r + 8 < box[0] || 350 + o.x - o.r - 2 > box[0] + box[2] || 350 + o.y + o.r + 10 < box[1] || 350 + o.y - o.r - 2 > box[1] + box[3])) return; let s = kept.state.get(i); if (!s) kept.state.set(i, (s = there(o.x, o.y, o.r, t))); if (s.m > 0) o.go(0); if (o.out) outs.push(o); if (s.pen > 0.01 && VEILED(o.x, o.y)) pens.push([o, s.pen]); });
    lay(kept.cover, px); if (pens.length) { g.save(); g.beginPath(); g.arc(0, 0, RAD, 0, TAU); g.clip(); for (const [o, a] of pens) o.go(a * 0.8); g.restore(); }
    if (outs.length) { g.save(); g.beginPath(); g.rect(-350, -350, 700, 700); g.arc(0, 0, RAD + 3, 0, TAU); g.clip("evenodd"); lay(kept.bracket, px); for (const o of outs) o.go(0); g.restore(); } if (!box || box[0] < 85) { g.translate(-350, -350); drawCrown(); } lay(kept.front, px); g.restore();
  };
  const balance = [BAL.x + 350 - 55, BAL.y + 350 - 55, 118, 120], fan = [112, 62, 124, 152], dial = [99, 99, 502, 502];
  size(options.size);
  return {
    to(p) { const v = Math.round(clamp(p) * 1440) / 1440; t = v; },
    size(px) { if (Math.round(px) !== SIZE) size(px); },
    frame(now) {
      const gap = last ? now - last : 1e9, d = last ? Math.min(0.1, gap / 1000) : 0; last = now; if (!calm) clock += d; const busy = stepTrain(d, calm), ph = phase(clock);
      if (shown !== t || work) { quiet = now; if (make(!calm && shown !== null && gap < 250 && Math.abs(t - shown) < 0.03)) dirty = true; } else if (kept["5body"] && now - quiet > 1500) for (const k of ["5body", "5rest", "5skin", "5linen"]) delete kept[k]; // at rest the big grids aren't needed
      if (dirty || busy) { paint(); dirty = false; seen = ph; return true; }
      if (calm) return false;
      if (Math.abs(ph - seen) > 1e-7) { seen = ph; paint(fan); if (shown > 0) paint(dial); } else if (there(BAL.x, BAL.y, 50, shown).l > 0) paint(balance);
      return true;
    },
    touch({ do: what, x: X, y: Y, kind }) {
      if (what === "down") { const a = wheelAt(X, Y, t); if (!a) return ""; dirty = true; train.held = train.hover = a; train.goal = train.extra; was = a.id === "crown" ? 0 : angle(a, X, Y); wasY = Y; return "grabbing"; }
      if (what === "move") {
        if (!train.held) { const a = wheelAt(X, Y, t); if (a?.id !== train.hover?.id) dirty = true; train.hover = a; return a ? "grab" : ""; }
        if (train.held.id === "crown") { train.wind += Math.max(0, wasY - Y) * 0.02; wasY = Y; } else { const a = angle(train.held, X, Y), d = ((a - was + 3 * Math.PI) % TAU) - Math.PI; was = a; train.goal += d / TAU / train.held.k; } dirty = true;
        return "grabbing";
      }
      const had = train.held; train.held = null; if (had || train.hover) dirty = true; if (had && calm) train.v = 0;
      if (what === "up" && had && kind === "mouse") return "grab"; if (what === "leave" || kind !== "mouse") train.hover = null; return "";
    },
    close() { kept = {}; train = still(); },
  };
}
