import { readDay, readMonthDay } from "./capture";
import type { ISODate } from "./dates";
import { readRelative, relativeDay } from "./relative-date";
import { fold, near } from "./task-query";

/**
 * The command palette in the task browser (TODO: command palette). One box
 * finds tasks, projects, events and commands, and takes schedule lines:
 *
 *   undo            commands mixed in with what matches
 *   >undo           commands only (and schedule lines: >no class Dec 8)
 *   /essay          tasks, projects and events only
 *   $priority 2     the current task (or the selected ones): its fields and what can be done to it; ">$" too
 *
 * Tab on a task or project lists what can be done to it.
 */
export type PaletteScope = "all" | "commands" | "results" | "task";

/** The scope a prefix asks for, and the text after it. */
export function readPrefix(q: string): { scope: PaletteScope; text: string } {
  const t = q.trimStart();
  const task = t.match(/^(?:>\s*)?\$([\s\S]*)$/);
  if (task) return { scope: "task", text: task[1].trim() };
  if (t.startsWith(">")) return { scope: "commands", text: t.slice(1).trim() };
  if (t.startsWith("/")) return { scope: "results", text: t.slice(1).trim() };
  return { scope: "all", text: q.trim() };
}

/**
 * How well `q` matches a name (and keywords): 0 is no match. The name's start
 * scores highest, then the start of one of its words, then anywhere in it;
 * every typed word must match (close spellings count, as in task search).
 */
export function score(q: string, name: string, keywords = ""): number {
  const k = fold(q).trim();
  if (!k) return 1;
  const n = fold(name);
  if (n === k) return 100;
  if (n.startsWith(k)) return 90;
  const words = n.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(k))) return 80;
  if (n.includes(k)) return 70;
  const all = [...words, ...fold(keywords).split(/[^a-z0-9]+/).filter(Boolean)];
  const parts = k.split(/\s+/).filter(Boolean);
  const each = parts.map((p) => (all.some((w) => w.startsWith(p)) ? 2 : all.some((w) => near(p, w)) ? 1 : 0));
  if (each.every((s) => s > 0)) return 40 + (each.every((s) => s === 2) ? 10 : 0);
  return 0;
}

/** The best `limit` of `items` for `q`, best first (ties keep their order). */
export function ranked<T>(items: T[], q: string, text: (x: T) => [name: string, keywords?: string], limit = Infinity): T[] {
  return items
    .map((x, i) => ({ x, i, s: score(q, ...text(x)) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.x);
}

/**
 * "Dec 12", "fri", "tomorrow", "2026-12-12", "next friday", "in 3 days", "next week" (relative-date.ts), with an
 * optional "go to" before it: that day, else null. `due`: it's a deadline ("next week" is its Sunday, not its Monday).
 */
export function readDate(text: string, today: ISODate, due = false): ISODate | null {
  const words = text.trim().replace(/^(?:go\s*to|goto|day|ir a)\s+/i, "").split(/\s+/).filter(Boolean);
  const rel = readRelative(words, today);
  if (rel && rel.n === words.length) return relativeDay(rel, due);
  if (words.length === 1) return readDay(words[0], today);
  if (words.length === 2) return readMonthDay(words[0], words[1], today);
  return null;
}
