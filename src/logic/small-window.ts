import { kept } from "./device";

/**
 * The size of the desktop's small window (now-window.tsx; user, 31 Dec 2026): dragged by its edges, kept on this device,
 * and what it shows at each. Its number grows with it. In CSS pixels, so the same on a screen of another scale. The shell
 * has the same three sizes (src-tauri/src/lib.rs).
 */
export const NOW_SIZE = { usual: [312, 84], least: [160, 48], most: [640, 400] } as const;

const SIZE_KEY = "shed.smallWindowSize";
const within = (v: number, i: 0 | 1) => Math.min(NOW_SIZE.most[i], Math.max(NOW_SIZE.least[i], Math.round(v)));
export const smallWindowSize = {
  /** null: the usual one */
  get(): [number, number] | null {
    try {
      const v = JSON.parse(kept.get(SIZE_KEY) ?? "null");
      return Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x)) ? [within(v[0], 0), within(v[1], 1)] : null;
    } catch {
      return null;
    }
  },
  set(w: number, h: number) {
    // (put away, a window can say it is 0 × 0)
    if (w < NOW_SIZE.least[0] / 2 || h < NOW_SIZE.least[1] / 2) return;
    try {
      kept.set(SIZE_KEY, JSON.stringify([within(w, 0), within(h, 1)]));
    } catch {
      // no storage: it opens at its usual size
    }
  },
  usual() {
    try {
      kept.remove(SIZE_KEY);
    } catch {
      // no storage: there is none to forget
    }
  },
};

export interface SmallLayout {
  /** the number alone; it, its words and buttons in a row under the name; or each on a row of its own */
  shape: "number" | "row" | "tall";
  /** the number's size (px) */
  number: number;
  /** the name over it */
  name: boolean;
  /** what else there is to say, in this many lines */
  lines: number;
  /** what comes next */
  next: boolean;
}
/** the sum of what is around the number: the colour (4), the space above and below (8), the name's row (24) */
const [EDGES, NAME, LINE, BUTTONS] = [12, 24, 16, 26];
/** "left today" beside the number */
const WORDS = 78;
/** a digit of the app's type is this wide for its height */
const DIGIT = 0.62;
/** What fits in a window of this size, with a clock of so many letters: nothing in it is cut. */
export function smallLayout(w: number, h: number, letters: number): SmallLayout {
  const fit = (width: number, height: number) => Math.max(14, Math.floor(Math.min(width / (letters * DIGIT), height / 1.2)));
  // too narrow for the number and five buttons side by side, or too low for a name and a line
  const narrow = w < 250;
  const least = EDGES + NAME + BUTTONS + LINE;
  if (h < 76 || (narrow && h < least + 24)) {
    const name = h >= EDGES + NAME + 24;
    return { shape: "number", number: fit(w - 24, h - EDGES - (name ? NAME : 0)), name, lines: 0, next: false };
  }
  if (!narrow && h < least + 44) return { shape: "row", number: fit(w - 20 - 5 * 26 - WORDS, h - EDGES - NAME - LINE), name: true, lines: 1, next: false };
  const next = h >= least + 24 + 2 * LINE + 8;
  const lines = h >= least + 24 + 2 * LINE + 8 + (next ? 18 : 0) ? 2 : 1;
  return { shape: "tall", number: fit(w - 24, h - EDGES - NAME - BUTTONS - lines * LINE - (next ? 18 : 0) - 6), name: true, lines, next };
}
