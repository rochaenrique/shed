/**
 * Durations typed as text, for every length field in the app: "1h", "20min",
 * "1h20m", "1h20", "1:30", "1.5h", "1,5 h", "2d", "1w 2d", "90" (a bare number
 * is in the field's own unit). Spanish words work too ("2 horas", "3 días").
 * Everything is read into minutes; fields convert to the unit they store.
 */

export type DurationUnit = "m" | "h" | "d" | "w";

export const MINUTES: Record<DurationUnit, number> = { m: 1, h: 60, d: 60 * 24, w: 60 * 24 * 7 };

const UNIT_WORDS: [RegExp, DurationUnit][] = [
  [/^(m|min|mins|minute|minutes|minuto|minutos)$/, "m"],
  [/^(h|hr|hrs|hour|hours|hora|horas)$/, "h"],
  [/^(d|day|days|dia|dias|día|días)$/, "d"],
  [/^(w|wk|wks|week|weeks|semana|semanas)$/, "w"],
];

const NAMES: Record<DurationUnit, string> = { m: "minutes", h: "hours", d: "days", w: "weeks" };

export type DurationResult = { ok: true; minutes: number } | { ok: false; error: string };

/**
 * Reads a duration into minutes. `unit` is what a bare number means; `allow`
 * limits the units accepted (a minutes field doesn't take weeks).
 */
export function parseDuration(raw: string, unit: DurationUnit = "h", allow: DurationUnit[] = ["m", "h", "d", "w"]): DurationResult {
  const s = raw.trim().toLowerCase().replace(/,/g, ".");
  if (!s) return { ok: false, error: "Type a length, like 1h20m or 45m." };
  const hint = `Try ${example(unit, allow)}.`;

  // 1:30 = hours and minutes
  const clock = s.match(/^(\d+):([0-5]\d)$/);
  if (clock) return checked(Number(clock[1]) * 60 + Number(clock[2]), allow, "h");

  // a bare number is in the field's unit
  if (/^\d+(\.\d+)?$/.test(s)) return { ok: true, minutes: Number(s) * MINUTES[unit] };

  // number+unit pieces: "1h20m", "1 h 20 min", "1w 2d", "1h20" (minutes after hours)
  const parts = [...s.matchAll(/(\d+(?:\.\d+)?)\s*([a-zíá]*)\s*/g)];
  if (parts.map((m) => m[0]).join("") !== s) return { ok: false, error: `Can't read "${raw.trim()}". ${hint}` };
  let total = 0;
  const used: DurationUnit[] = [];
  for (let i = 0; i < parts.length; i++) {
    const [, n, word] = parts[i];
    let u: DurationUnit | undefined;
    if (word) u = UNIT_WORDS.find(([re]) => re.test(word))?.[1];
    // a trailing bare number continues the previous unit downwards: 1h20 → 20m, 2d4 → 4h
    else if (i === parts.length - 1 && i > 0) u = { w: "d", d: "h", h: "m", m: undefined }[used[used.length - 1]] as DurationUnit | undefined;
    if (!u) return { ok: false, error: word ? `"${word}" isn't a unit. Use m, h, d or w.` : `Can't read "${raw.trim()}". ${hint}` };
    if (used.includes(u)) return { ok: false, error: `${NAMES[u]} given twice.` };
    if (!allow.includes(u)) return { ok: false, error: `This field takes ${allow.map((a) => NAMES[a]).join(" or ")}.` };
    used.push(u);
    total += Number(n) * MINUTES[u];
  }
  return { ok: true, minutes: total };
}

function checked(minutes: number, allow: DurationUnit[], needs: DurationUnit): DurationResult {
  return allow.includes(needs) || allow.includes("m") ? { ok: true, minutes } : { ok: false, error: `This field takes ${allow.map((a) => NAMES[a]).join(" or ")}.` };
}

function example(unit: DurationUnit, allow: DurationUnit[]): string {
  if (unit === "d" || unit === "w") return allow.includes("w") ? "3d or 1w 2d" : "3d";
  return allow.includes("h") ? "1h20m, 45m or 1.5h" : "45m";
}

/**
 * Short, readable and parseable: 80 → "1h20m", 45 → "45m", 120 → "2h",
 * 2880 → "2d", 10080 → "1w", 0 → "0m". `largest` caps the units used (hours
 * fields show 30h, not 1d6h).
 */
export function formatDuration(minutes: number, largest: DurationUnit = "h"): string {
  if (!Number.isFinite(minutes)) return "";
  if (minutes === 0) return largest === "d" || largest === "w" ? "0d" : "0m";
  const sign = minutes < 0 ? "-" : "";
  let left = Math.abs(minutes);
  const order: DurationUnit[] = (["w", "d", "h", "m"] as DurationUnit[]).filter((u) => MINUTES[u] <= MINUTES[largest]);
  const out: string[] = [];
  for (const u of order) {
    const n = u === "m" ? left : Math.floor(left / MINUTES[u] + 1e-9);
    if (n > 0) {
      out.push(`${u === "m" ? +n.toFixed(2) : n}${u}`);
      left -= n * MINUTES[u];
    }
    if (left < 1e-9) break;
  }
  // a fraction smaller than a minute in a days field: say it in decimal days
  if (!out.length) return `${+(minutes / MINUTES[largest]).toFixed(2)}${largest}`;
  return sign + out.join(largest === "d" || largest === "w" ? " " : "");
}
