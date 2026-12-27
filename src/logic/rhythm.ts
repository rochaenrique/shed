import { CLASSIC, inLimits, restShare, sameRhythm, setOf, type Rhythm } from "@/core/pomodoro";
import { fmtMin } from "@/core/schedule";
import { kept } from "./device";
import { pomodoroChanged } from "./pomodoro";

/** A pomodoro's lengths (DESIGN.md §8.6): the ones suggested, your own, and what is said of them. Kept on this device, for the next one and the one going. */
export type { Rhythm };
export { CLASSIC, RHYTHM_LIMITS, sameRhythm } from "@/core/pomodoro";

const KEY = "shed.pomodoro.rhythm";

export const PRESETS: { id: "short" | "classic" | "long" | "deep"; name: string; for: string; rhythm: Rhythm }[] = [
  { id: "short", name: "Short", for: "to get going, or for work you put off", rhythm: { focus: 15, rest: 3, long: 10, every: 4 } },
  { id: "classic", name: "Classic", for: "the usual pomodoro", rhythm: CLASSIC },
  { id: "long", name: "Long", for: "study and writing", rhythm: { focus: 50, rest: 10, long: 20, every: 3 } },
  { id: "deep", name: "Deep", for: "one hard thing, undisturbed", rhythm: { focus: 90, rest: 15, long: 30, every: 0 } },
];
export const presetOf = (r: Rhythm) => PRESETS.find((p) => sameRhythm(p.rhythm, r)) ?? null;
/** "25 · 5" */
export const rhythmText = (r: Rhythm) => `${r.focus} · ${r.rest}`;

let read: { raw: string | null; rhythm: Rhythm } | null = null;
/** The lengths for the next pomodoro. */
export function pomodoroRhythm(): Rhythm {
  let raw: string | null = null;
  try {
    raw = kept.get(KEY);
  } catch {
    // no storage: the classic one
  }
  if (read?.raw === raw) return read.rhythm;
  let rhythm = CLASSIC;
  try {
    const v = JSON.parse(raw ?? "null");
    if (v && (["focus", "rest", "long", "every"] as const).every((k) => Number.isFinite(v[k]))) rhythm = inLimits({ focus: v.focus, rest: v.rest, long: v.long, every: v.every });
  } catch {
    // unreadable: the classic one
  }
  read = { raw, rhythm };
  return rhythm;
}
export function keepRhythm(r: Rhythm) {
  const next = inLimits(r);
  try {
    if (sameRhythm(next, CLASSIC)) kept.remove(KEY);
    else kept.set(KEY, JSON.stringify(next));
  } catch {
    // no storage: the classic one next time
  }
  pomodoroChanged();
}

/** Rests longer than this share of the time are too much (25 and 5 is 23%). */
const TOO_MUCH = 1 / 3 + 0.005;
/** What a rhythm comes to, and a word when it rests too much, with the lengths that would be usual. */
export function aboutRhythm(r: Rhythm): { sums: string; warning: { text: string; fix: Rhythm } | null } {
  const set = setOf(r);
  const [focus, all] = [set.reduce((s, p) => s + (p.kind === "focus" ? p.minutes : 0), 0), set.reduce((s, p) => s + p.minutes, 0)];
  const share = restShare(r);
  const rest = Math.max(1, Math.round(r.focus / 5));
  const usual: Rhythm = { ...r, rest: Math.min(r.rest, rest), long: Math.min(r.long, Math.min(3, r.every || 3) * rest) };
  return {
    sums: `${fmtMin(focus)} of focus in every ${fmtMin(all)}`,
    warning:
      share > TOO_MUCH
        ? {
            text: `Too much rest: ${Math.round(share * 100)}% of the time. For ${fmtMin(r.focus)} of focus, ${fmtMin(usual.rest)} is usual${usual.long < r.long && r.every ? `, and ${fmtMin(usual.long)} after ${r.every}` : ""}.`,
            fix: usual,
          }
        : null,
  };
}
