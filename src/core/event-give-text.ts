import type { CalendarEvent } from "./schema";

/** What an event can give, in the plan's text (event-give.ts). */
type Give = NonNullable<CalendarEvent["give"]>;

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
/** "never gives" · "gives down to 30m" · "gives 1st down to 2 a week" */
export function giveText(g: Give, minutes: (m: number) => string): string {
  if (g.how === "never") return "never gives";
  return `gives ${g.rank ? `${ordinal(g.rank)} ` : ""}down to ${g.how === "skip" ? `${g.min ?? 0} a week` : minutes(g.min ?? 5)}`;
}
/** null: not this option; a string: what is wrong with it */
export function parseGive(raw: string, readHours: (s: string) => number | null): Give | string | null {
  const t = raw.trim();
  if (/^never gives?$/i.test(t)) return { how: "never" };
  if (!/^gives?\s/i.test(t)) return null;
  const m = t.match(/^gives?\s+(?:(\d+)(?:st|nd|rd|th)\s+)?down to\s+(.+)$/i);
  const wrong = `can't read "${t}": "gives down to 30m", "gives 1st down to 2 a week" or "never gives".`;
  if (!m) return wrong;
  const rank = m[1] && Number(m[1]) > 0 ? { rank: Number(m[1]) } : {};
  const week = m[2].match(/^(\d+)\s*(?:a|per|\/)\s*week$/i);
  if (week) return Number(week[1]) > 7 ? wrong : { how: "skip", min: Number(week[1]), ...rank };
  const h = readHours(m[2]);
  return h === null || h < 5 / 60 - 1e-6 || h > 24 ? wrong : { how: "shorter", min: Math.round(h * 60), ...rank };
}
