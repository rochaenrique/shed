import { demandHours } from "./compile";
import { formatHours, parseHours } from "./text-format";
import type { Work } from "./schema";
import { scheduledIn } from "./work";

/**
 * Waiting for part of a task (Work.afterPart, DESIGN §3.6): how the amount is typed and said. A percentage is a way to
 * type it: it becomes hours right away and stays at them, also when the task's length changes. What was typed is kept
 * beside them, so that a change of length can be asked about (`movedParts`).
 */
export type Part = NonNullable<Work["afterPart"]>[string];

/** What a task, or everything in a group together, takes; null when that has no length to take a part of. */
export function waitTotal(work: Work[], id: string): number | null {
  const byId = new Map(work.map((w) => [w.id, w]));
  let sum = 0;
  for (const x of scheduledIn(work, id)) {
    const d = byId.get(x)!.demand;
    const h = d.kind === "rate" ? null : demandHours(d, 1);
    if (h === null) return null;
    sum += h;
  }
  return sum;
}

/** So many percent of a total, in whole quarters of an hour. */
export const percentHours = (total: number, percent: number) => Math.max(0.25, Math.round(((total * percent) / 100) * 4) / 4);

/** "50%", "half", "2h" as part of `total`; null = all of it; or what's wrong with it. */
export function readPart(raw: string, total: number | null): Part | null | string {
  const s = raw.trim().toLowerCase();
  if (!s || s === "all") return null;
  const pc = s === "half" ? 50 : Number(/^(\d+(?:[.,]\d+)?)\s*%$/.exec(s)?.[1].replace(",", "."));
  if (!Number.isNaN(pc)) {
    if (pc >= 100) return null;
    if (pc <= 0) return "More than 0%: with nothing to wait for, take it off instead.";
    if (!total) return "It has no length of its own to take a percentage of: say it in hours, like 2h.";
    return { hours: percentHours(total, pc), percent: pc };
  }
  const h = parseHours(s.replace(",", "."));
  if (h === null || h <= 0) return `Can’t read “${raw.trim()}”. Try 50% or 2h.`;
  return { hours: Math.max(0.25, Math.round(h * 4) / 4) };
}

/** "2h (50%) of Reading then first", as the plan's text has it. */
export const partText = (p: Part, name: string) => `${formatHours(p.hours)}${p.percent ? ` (${p.percent}%)` : ""} of ${name}${p.first ? " then first" : ""}`;

/** Reads `partText`, and what a person would type: "50% of Reading". Null when it isn't about a part at all. */
export function splitPart(raw: string): { amount: string; percent?: number; name: string; first: boolean } | null {
  const m = /^(half|all|\d+(?:[.,]\d+)?\s*(?:%|h\d{0,2}m?|m(?:in)?))(?:\s*\((\d+(?:\.\d+)?)%\))?\s+of\s+(.+?)(\s+then first)?$/i.exec(raw.trim());
  return m && { amount: m[1], ...(m[2] && { percent: Number(m[2]) }), name: m[3], first: !!m[4] };
}

/** Sets how much of `on` is waited for; null = all of it. */
export function setPart(w: Work, on: string, part: Part | null) {
  const { [on]: _, ...rest } = w.afterPart ?? {};
  void _;
  if (part) w.afterPart = { ...rest, [on]: part };
  else if (Object.keys(rest).length) w.afterPart = rest;
  else delete w.afterPart;
}

export interface MovedPart {
  /** what waits, and for part of what */
  id: string;
  on: string;
  /** the hours it waits for, typed as this percentage */
  hours: number;
  percent: number;
  /** what that percentage is now */
  now: number;
}

/** Waits typed as a percentage whose task has another length since: the hours still count, until you say. */
export function movedParts(work: Work[]): MovedPart[] {
  return work.flatMap((w) =>
    Object.entries(w.afterPart ?? {}).flatMap(([on, p]) => {
      if (p.percent === undefined || !w.after?.includes(on)) return [];
      const total = waitTotal(work, on);
      const now = total ? percentHours(total, p.percent) : p.hours;
      return Math.abs(now - p.hours) < 1e-6 ? [] : [{ id: w.id, on, hours: p.hours, percent: p.percent, now }];
    }),
  );
}
