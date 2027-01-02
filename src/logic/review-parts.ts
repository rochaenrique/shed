import { fmtH } from "@/core/schedule";
import type { Insights } from "@/core/insights";
import type { ISODate } from "@/core/dates";
import { createListeners, kept } from "./device";
import { roomsShown, whereShown } from "./insights";
import type { MoreSection } from "./insights-more";
import type { reviewLists } from "./review";
import type { ReviewIndex } from "./review-find";
import { partOf, REVIEW_PARTS, type ReviewPartId, type ReviewSection } from "./review-sections";

/**
 * Review's four parts (user, 2 Jan 2027; DESIGN §8.5): which are folded, the line each begins with, and the bar on top,
 * whose four pieces fill as you go down.
 */

// ---- folded parts: they stay so, on this device

const KEY = "shed-review-folded";
const { subscribe, changed } = createListeners();
export const onFoldedParts = subscribe;
/** Their ids as one text, which is the same until it changes. */
export const foldedParts = () => kept.get(KEY) ?? "";
export const isFolded = (folded: string, part: ReviewPartId) => folded.split(" ").includes(part);
export function foldPart(part: ReviewPartId, on = !isFolded(foldedParts(), part)) {
  const next = REVIEW_PARTS.map((p) => p.id).filter((p) => (p === part ? on : isFolded(foldedParts(), p))).join(" ");
  if (next === foldedParts()) return;
  if (next) kept.set(KEY, next);
  else kept.remove(KEY);
  changed();
}
/** Going to a section opens the part it is in. */
export const openPartOf = (section: ReviewSection) => foldPart(partOf(section), false);

// ---- what each begins with

export interface PartLine {
  text: string;
  /** something there needs you */
  warn?: boolean;
}
export function partLines({ x, more, weeks, today, lists, asks, stale, caughtUp }: { x: Insights; more: MoreSection[]; weeks: MoreSection[]; today: ISODate; lists: Pick<ReturnType<typeof reviewLists>, "overdue" | "inbox" | "total" | "backlog">; /** times to pick */ asks: number; stale: number; caughtUp: boolean }): Record<ReviewPartId, PartLine> {
  const late = lists.overdue.length;
  const decide = [late && `${late} overdue`, lists.inbox.length && `${lists.inbox.length} in the inbox`, asks && `${asks} with no time yet`, stale && `${stale} going stale`].filter(Boolean).join(", ");
  const rooms = roomsShown(x, today);
  const where = whereShown(x, today);
  const { planned, actual } = lists.total;
  const top = where && where.logged > 0 ? where.rows[0] : undefined;
  // the blocks that stand out, else the hours most is done in
  const says = (part: MoreSection["part"]) => (weeks.find((m) => m.part === part) ?? more.find((m) => m.part === part && !m.missing))?.says[0];
  const habit = says("habits");
  return {
    decide: decide ? { text: `${decide}.`, warn: late > 0 } : { text: caughtUp ? "Nothing to decide now." : "Today is off the plan, or there is time now for something due later." },
    ahead: !rooms
      ? { text: "No plan yet." }
      : rooms.short
        ? { text: `${fmtH(rooms.short.hours)} doesn’t fit${rooms.short.by && `, ${rooms.short.by}`}.`, warn: true }
        : { text: rooms.critical ? `Everything fits, with ${rooms.estimate ? "≈" : ""}${fmtH(rooms.critical.room)} free before ${rooms.critical.what}.` : "Everything fits, and no deadline is ahead." },
    went: { text: planned + actual > 0 ? `${fmtH(actual)} done of ${fmtH(planned)} planned${top ? `, most of it on ${top.id ? top.name : "repeating tasks and what events make"}` : ""}.` : "Nothing planned or done on these dates." },
    habits: { text: (habit && !habit.startsWith("No kind") ? habit : says("load")) ?? "Not enough logged yet to say." },
  };
}

// ---- the bar

/** A part on the page: where its top is from the top of what is in sight, and its height. */
export interface PartAt {
  top: number;
  height: number;
}
/**
 * How full each piece is (0 to 1), and the part being read. The reading line goes from the top of what is in sight to
 * its bottom as the page goes to its end, so at the end all four are full.
 */
export function barAt(parts: (PartAt | null)[], { scrolled, most, height }: { scrolled: number; /** the furthest it scrolls */ most: number; height: number }): { fill: number[]; at: number } {
  const line = height * (most > 0 ? Math.min(1, scrolled / most) : 1);
  const fill = parts.map((p) => (p && p.height > 0 ? Math.min(1, Math.max(0, (line - p.top) / p.height)) : 0));
  let at = -1;
  // (a little under the line: a part gone to has its top right there)
  parts.forEach((p, i) => p && (at < 0 || p.top <= line + 24) && (at = i));
  return { fill, at };
}

/** About how tall each section is as a tile, from what it has to show: only to share them out between two columns. */
export function tileHeights(ids: readonly ReviewSection[], { index, x, more, weeks }: { index: ReviewIndex; x: Insights; more: MoreSection[]; weeks: MoreSection[] }): number[] {
  const SAYS: Partial<Record<ReviewSection, number>> = { summary: 150, stages: 200, free: 110, give: 130, areas: 60, off: 60, overdue: 70 };
  return ids.map((id) => {
    const said = [...more, ...weeks].filter((m) => m.part === id);
    const days = id === "stages" ? (x.stages?.periods.length ?? 0) * 55 : id === "free" ? x.rooms.length * 18 : 0;
    return 60 + (SAYS[id] ?? 0) + days + (index[id]?.length ?? 0) * 32 + said.reduce((s, m) => s + 30 + m.says.length * 36 + m.grids.reduce((g, q) => g + 40 + q.rows.length * 16, 0) + m.tables.length * 22, 0);
  });
}

/** Two columns as even as they get without moving a tile out of its order: the tile the second one begins with. */
export function secondColumn(heights: number[]): number {
  const all = heights.reduce((s, h) => s + h, 0);
  let best = heights.length;
  let least = all;
  let left = 0;
  heights.forEach((h, i) => {
    if (i && Math.max(left, all - left) < least) {
      least = Math.max(left, all - left);
      best = i;
    }
    left += h;
  });
  return best;
}
