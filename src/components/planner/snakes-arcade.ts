import type { Bite } from "@/logic/steps-split";

/**
 * The snakes' board drawn as an old arcade machine (user, 31 Dec 2026: picked from docs/sketches/snakes.html): fat pixels,
 * checked bodies, scan lines, and each snake with its item's name on it. It only draws: the board over it (steps-split.tsx)
 * has the pointer, the keys and what a screen reader reads.
 */

/** A square's side, in the board's own units; the rows go one way and back, so the board is one long line. */
export const W = 40;
export const COLS = 12;
export const xy = (k: number): [number, number] => {
  const row = Math.floor(k / COLS);
  const c = k % COLS;
  return [W / 2 + (row % 2 ? COLS - 1 - c : c) * W, W / 2 + row * W];
};

/** What is on the board now. */
export interface Scene {
  /** where each snake begins, in squares, and the end */
  edge: number[];
  names: string[];
  colors: string[];
  rows: number;
  /** the one held, with its mouth open, and the one the keys are on */
  held: number | null;
  focus: number | null;
}
type P = [number, number];
interface Rect { x: number; y: number; w: number; h: number }

/** A fat pixel. */
const PX = 4;
/** Drawn this much larger than the board's units, so the names are sharp. */
const SCALE = 2;
const INK = "#05040f";
const shade = (c: string, f: number) => {
  const n = parseInt(c.slice(1), 16);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  return `rgb(${k(n >> 16)},${k((n >> 8) & 255)},${k(n & 255)})`;
};
const snap = (v: number) => Math.round(v / PX) * PX;
const pointsText = (m: number) => `+${m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`}`;

/** Draws on this canvas until stopped. `still`: less motion asked for, so nothing moves by itself. */
export function arcade(canvas: HTMLCanvasElement, still: boolean) {
  const g = canvas.getContext("2d");
  const small = document.createElement("canvas");
  const q = small.getContext("2d");
  if (!g || !q) return { set: () => {}, stop: () => {} };
  const font = getComputedStyle(canvas).fontFamily || "monospace";
  let s: Scene | null = null;
  // where they are drawn, on the way to where they are
  let pos: number[] = [];
  let open: number[] = [];
  let crumbs: { x: number; y: number; vx: number; vy: number; t: number; color: string }[] = [];
  let points: { who: number; x: number; y: number; minutes: number; t: number }[] = [];
  let frame = 0;
  let last = 0;

  const last1 = () => pos[pos.length - 1] - 1;
  const at = (k: number): P => {
    const c = Math.max(0, Math.min(last1(), k));
    const a = Math.floor(c);
    const [[x, y], [u, v]] = [xy(a), xy(Math.min(Math.ceil(last1()), a + 1))];
    return [x + (u - x) * (c - a), y + (v - y) * (c - a)];
  };
  /** its first and its last square, as numbers on the line */
  const ends = (i: number): [number, number] => [pos[i], Math.max(pos[i] + 0.05, pos[i + 1] - 1)];
  const body = (i: number): P[] => {
    const [a, b] = ends(i);
    const out: P[] = [];
    for (let k = a; k < b; k += 0.1) out.push(at(k));
    out.push(at(b));
    return out;
  };
  const head = (i: number) => {
    const [a, b] = ends(i);
    const [x, y] = at(b);
    const [u, v] = at(b - 0.15);
    // one square alone looks the way its row goes
    const d = Math.hypot(x - u, y - v);
    const way = Math.floor(a / COLS) % 2 ? -1 : 1;
    return { x, y, dx: d > 0.01 ? (x - u) / d : way, dy: d > 0.01 ? (y - v) / d : 0 };
  };

  const block = (x: number, y: number, size: number, c: string) => {
    q.fillStyle = c;
    q.fillRect(snap(x - size / 2), snap(y - size / 2), size, size);
  };
  const pixels = (t: number, { edge, colors, rows, held, focus }: Scene) => {
    q.setTransform(1 / PX, 0, 0, 1 / PX, 0, 0);
    q.fillStyle = "#0d0b1e";
    q.fillRect(0, 0, COLS * W, rows * W);
    for (let k = 0; k < edge[edge.length - 1]; k++) {
      const [x, y] = xy(k);
      block(x, y, W, (Math.floor(x / W) + Math.floor(y / W)) % 2 ? "#14122b" : "#1b1838");
    }
    colors.forEach((color, i) => {
      const p = body(i);
      for (const [x, y] of p) block(x, y, 32, focus === i ? "#ffffff" : INK);
      p.forEach(([x, y], k) => block(x, y, 24, Math.floor(k / 5) % 2 ? color : shade(color, -0.28)));
      q.fillStyle = shade(color, 0.45);
      p.forEach(([x, y], k) => k % 5 < 3 && k < p.length - 6 && q.fillRect(snap(x), snap(y - 12), PX, PX));
      const h = head(i);
      block(h.x, h.y, 32, shade(color, 0.15));
      for (const side of [-1, 1]) {
        const [x, y] = [snap(h.x - h.dy * side * 8), snap(h.y + h.dx * side * 8)];
        q.fillStyle = "#ffffff";
        q.fillRect(x - 4, y - 4, 8, 8);
        q.fillStyle = "#000000";
        q.fillRect(x + (h.dx > 0 ? 0 : -4), y + (h.dy > 0 ? 0 : -4), PX, PX);
      }
      if (held === i || open[i] > 0.3 || (!still && Math.sin(t * 4 + i) > 0.85)) block(h.x + h.dx * 12, h.y + h.dy * 12, 8, "#000000");
    });
    for (const b of crumbs) block(b.x, b.y, 8, b.color);
  };

  /** A name as wide as there is room for. */
  const cut = (text: string, room: number) => {
    if (g.measureText(text).width <= room) return text;
    let n = text.length;
    while (n > 1 && g.measureText(`${text.slice(0, n).trimEnd()}…`).width > room) n--;
    return `${text.slice(0, n).trimEnd()}…`;
  };
  /** Each name on its snake's longest straight part; on one too short, a small tag beside its head, clear of the others. */
  const names = ({ names, colors, rows }: Scene) => {
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    const taken: Rect[] = [];
    const tags: number[] = [];
    names.forEach((name, i) => {
      const [a, b] = ends(i);
      let run: P = [a, a];
      for (let r = Math.floor(a / COLS); r <= Math.floor(b / COLS); r++) {
        const [f, t] = [Math.max(a, r * COLS), Math.min(b, r * COLS + COLS - 1)];
        if (t - f > run[1] - run[0]) run = [f, t];
      }
      const room = (run[1] - run[0]) * W - 14;
      const text = name.toUpperCase();
      const size = [13, 11].find((z) => ((g.font = `800 ${z}px ${font}`), g.measureText(text).width <= room));
      if (!size && room < 90) return void tags.push(i);
      const says = cut(text, room);
      const [x, y] = at((run[0] + run[1]) / 2 - 0.18);
      g.lineWidth = 4;
      g.strokeStyle = INK;
      g.strokeText(says, x, y + 1);
      g.fillStyle = "#ffffff";
      g.fillText(says, x, y + 1);
      const w = g.measureText(says).width;
      taken.push({ x: x - w / 2, y: y - 7, w, h: 14 });
    });
    g.font = `700 10px ${font}`;
    for (const i of tags) {
      const h = head(i);
      const free = (r: Rect) => r.y >= 0 && r.y + r.h <= rows * W && !taken.some((o) => r.x < o.x + o.w + 2 && o.x < r.x + r.w + 2 && r.y < o.y + o.h + 1 && o.y < r.y + r.h + 1);
      const box = (text: string, dy: number): Rect => {
        const w = g.measureText(text).width + 8;
        return { x: Math.max(1, Math.min(COLS * W - w - 1, h.x - w / 2)), y: h.y + dy - 7, w, h: 14 };
      };
      const full = names[i].toUpperCase();
      const short = cut(full, W - 10);
      // whole over or under its head; with others in the way, as much as its own square holds
      const [text, r] = ([[full, -21], [full, 21], [short, -21], [short, 21]] as const).map(([t, dy]) => [t, box(t, dy)] as const).find(([, r]) => free(r)) ?? [short, box(short, h.y < W ? 13 : -13)];
      taken.push(r);
      g.fillStyle = INK;
      g.fillRect(r.x, r.y, r.w, r.h);
      g.fillStyle = colors[i];
      g.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
    }
  };

  const draw = (t: number) => {
    if (!s) return;
    const [w, h] = [COLS * W, s.rows * W];
    pixels(t, s);
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(small, 0, 0, w, h);
    names(s);
    g.font = `800 15px ${font}`;
    for (const p of points) {
      g.globalAlpha = Math.min(1, 2 - 2 * p.t);
      const [x, y] = [Math.max(26, Math.min(w - 26, p.x)), Math.max(10, p.y - 16 - p.t * 18)];
      g.lineWidth = 4;
      g.strokeStyle = INK;
      g.strokeText(pointsText(p.minutes), x, y);
      g.fillStyle = "#fde047";
      g.fillText(pointsText(p.minutes), x, y);
    }
    g.globalAlpha = 1;
    g.fillStyle = "rgba(0,0,0,.2)";
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.4);
  };
  const tick = (ms: number) => {
    const dt = Math.min(3, (ms - last) / 16.7 || 1);
    last = ms;
    const to = s?.edge ?? [];
    pos = pos.map((p, i) => (Math.abs(to[i] - p) < 0.01 ? to[i] : p + (to[i] - p) * Math.min(1, 0.28 * dt)));
    open = open.map((o) => Math.max(0, o - 0.05 * dt));
    for (const c of crumbs) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 0.24 * dt;
      c.t += 0.035 * dt;
    }
    crumbs = crumbs.filter((c) => c.t < 1);
    for (const p of points) p.t += 0.022 * dt;
    points = points.filter((p) => p.t < 1);
    draw(ms / 1000);
    frame = requestAnimationFrame(tick);
  };
  if (!still) frame = requestAnimationFrame(tick);

  return {
    /** The board as it is now, and what was just eaten on it. */
    set(next: Scene, bites: Bite[] = []) {
      const size = [COLS * W, next.rows * W];
      if (small.width !== size[0] / PX || small.height !== size[1] / PX) {
        [canvas.width, canvas.height] = [size[0] * SCALE, size[1] * SCALE];
        [small.width, small.height] = [size[0] / PX, size[1] / PX];
      }
      // another board (more time in all): there at once
      if (still || pos.length !== next.edge.length || pos[pos.length - 1] !== next.edge[next.edge.length - 1]) pos = [...next.edge];
      if (open.length !== next.names.length) open = next.names.map(() => 0);
      s = next;
      if (still) return draw(0);
      for (const b of bites) {
        const [x, y] = xy(b.head ? next.edge[b.who + 1] - 1 : next.edge[b.who]);
        open[b.who] = 1;
        // bites in a row add up, as points do
        const going = points.find((p) => p.who === b.who && p.t < 0.6);
        if (going) Object.assign(going, { x, y, minutes: going.minutes + b.minutes, t: 0 });
        else points.push({ who: b.who, x, y, minutes: b.minutes, t: 0 });
        for (let j = 0; j < 9; j++) crumbs.push({ x, y, vx: (Math.random() - 0.5) * 4.5, vy: -Math.random() * 3.6, t: 0, color: next.colors[b.from] });
      }
    },
    stop: () => cancelAnimationFrame(frame),
  };
}
