import type { CarLook } from "@/logic/car-look";
import { LIVERIES, WALLS } from "@/logic/car-look";
import { MAT, PAINT } from "./mesh";

/** What a look (logic/car-look.ts) is on the graphics card: every material's colour, the livery and the colour of its stripes, and the parts on the wall that show. */
export type Dress = { colours: Float32Array; livery: number[]; show: Record<string, number> };

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
/** a plan can say any text for a colour: grey, when it is none */
const read = (colour: string) => rgb(/^#[0-9a-f]{6}$/i.test(colour) ? colour : "#7f8c96");
/** hue in degrees, how much colour there is and how light it is, both 0 to 1 */
function hsl([r, g, b]: Rgb): Rgb {
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo,
    l = (hi + lo) / 2;
  if (d < 1e-6) return [0, 0, l];
  const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function toRgb([h, s, l]: Rgb): Rgb {
  const a = s * Math.min(l, 1 - l),
    f = (n: number) => {
      const k = (n + h / 30) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
  return [f(0), f(8), f(4)];
}

/** Marker on dark paper: the app's colours are too loud for it, so the paint keeps the hue and gives up some of the rest. */
export function paintOf(colour: string): Rgb {
  const [h, s, l] = hsl(read(colour));
  // (a dark yellow is brown)
  const yellow = Math.max(0, 1 - Math.abs(h - 50) / 22);
  return toRgb([h, s * 0.52, Math.min(0.56, Math.max(0.4, l * 0.8)) + 0.08 * yellow]);
}

/** A garage goes with the hue of the car in it: dark walls of about the opposite colour, and tools of a third. */
type Room = { hue: number; painted: { wall: string; floor: string; red: string; chest: string; wood: string; shirt: string } };
const ROOMS: Room[] = [
  { hue: 27, painted: { wall: "#1f383e", floor: "#1b282d", red: "#3d958d", chest: "#1f5f5e", wood: "#4d4a42", shirt: "#c4b9a2" } },
  { hue: 43, painted: { wall: "#263150", floor: "#1f2638", red: "#4a80b8", chest: "#2b4a78", wood: "#4a4544", shirt: "#a9adab" } },
  { hue: 83, painted: { wall: "#332d48", floor: "#252335", red: "#8c74c4", chest: "#4c3d80", wood: "#4a4248", shirt: "#b3a9b8" } },
  { hue: 158, painted: { wall: "#3f2938", floor: "#2b2029", red: "#c2566a", chest: "#752c44", wood: "#51423e", shirt: "#bfb0a4" } },
  { hue: 188, painted: { wall: "#44291f", floor: "#2c211e", red: "#cf5a2e", chest: "#8a3c24", wood: "#54443a", shirt: "#a9adab" } },
  { hue: 213, painted: { wall: "#3b3027", floor: "#28231f", red: "#cf8c2e", chest: "#85561f", wood: "#56483a", shirt: "#b8ad98" } },
  { hue: 255, painted: { wall: "#34372a", floor: "#25271f", red: "#bfa038", chest: "#66632a", wood: "#4e4a3a", shirt: "#a8a58f" } },
  { hue: 330, painted: { wall: "#223a31", floor: "#1d2a26", red: "#d0a03c", chest: "#2a5c49", wood: "#4c4a3e", shirt: "#c4bba6" } },
];
/** null: a grey car stands in the garage as it was drawn first (mesh.ts). */
export function roomOf(colour: string): Room | null {
  const [h, s] = hsl(read(colour));
  if (s < 0.15) return null;
  const off = (r: Room) => Math.abs(((r.hue - h + 540) % 360) - 180);
  return ROOMS.reduce((a, b) => (off(b) < off(a) ? b : a));
}

const RIM = { chrome: "#b9c3c9", gold: "#b8924c", graphite: "#4c555c" };
const CREAM: Rgb = [0.86, 0.84, 0.77],
  NIGHT: Rgb = [0.13, 0.16, 0.19];

function make(look: CarLook): Dress {
  const colours = new Float32Array(PAINT.flat()),
    set = (name: string, c: Rgb) => colours.set(c, MAT[name] * 4);
  const paint = paintOf(look.colour);
  set("body", paint);
  set("swatch", paint.map((v) => v * 0.8) as Rgb);
  set("rim", rgb(RIM[look.rims]));
  for (const [name, hex] of Object.entries(roomOf(look.colour)?.painted ?? {})) set(name, rgb(hex));
  // light stripes on a dark car, dark ones on a light car
  const light = paint[0] * 0.3 + paint[1] * 0.59 + paint[2] * 0.11;
  return { colours, livery: [...(light > 0.53 ? NIGHT : CREAM), LIVERIES.indexOf(look.livery)], show: Object.fromEntries(WALLS.map((w) => [`wall:${w}`, w === look.wall ? 1 : 0])) };
}
const made = new Map<string, Dress>();
export const keyOf = (l: CarLook) => `${l.colour} ${l.livery} ${l.rims} ${l.wall}`;
/** Made once for each look, and few are ever asked for. */
export function dress(look: CarLook): Dress {
  const key = keyOf(look);
  let d = made.get(key);
  if (!d) made.set(key, (d = make(look)));
  return d;
}
