import { PALETTE } from "./ids";

/**
 * How a project's car and its garage look, so that no two feel the same (user, 27 Dec 2026). The colour is the project's
 * own, and the garage is painted to go with it; the stripes, the rims and what hangs on the wall come from its id, so they
 * stay for good. What each of them looks like is lib/garage/looks.ts.
 */
export const LIVERIES = ["plain", "twin", "offset", "two-tone", "roof", "band", "roundel"] as const;
export const RIMS = ["chrome", "gold", "graphite"] as const;
export const WALLS = ["pennants", "clock", "trophies", "sign"] as const;
export interface CarLook {
  /** the project's colour, #rrggbb; its paint is a quieter one of the same hue */
  colour: string;
  livery: (typeof LIVERIES)[number];
  rims: (typeof RIMS)[number];
  /** what hangs on the wall over the bench */
  wall: (typeof WALLS)[number];
}

/** A number that is always the same for the same text, and far apart for texts that are nearly the same. */
function numberOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
const pick = <T>(from: readonly T[], id: string, what: string) => from[numberOf(`${what} ${id}`) % from.length];

export const carLook = (id: string, colour: string): CarLook => ({ colour, livery: pick(LIVERIES, id, "livery"), rims: pick(RIMS, id, "rims"), wall: pick(WALLS, id, "wall") });

/** A List day has no colour of its own: the new projects' colours take turns, so a day never has the one of the day before. */
export const dayColour = (date: string): string => PALETTE[Math.floor(Date.parse(date) / 86_400_000) % PALETTE.length];
