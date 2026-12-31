import { type ISODate, todayISO } from "@/core/dates";
import type { SpanPlan } from "@/core/date-span";
import { eventLit, type EventPlan, parseEventQuery } from "@/core/event-query";
import { type Lit, litName, litTerms, litWords } from "@/core/lit";
import { parseQuery, type SearchMode } from "@/core/task-query";

/**
 * The letters a search matched, for the names it shows (core/lit.ts; drawn by components/planner/lit.tsx): one for names
 * and one for the projects and groups beside them. Null: nothing is searched. Each search has its own here, as it matches.
 */
export interface Lits {
  name: Lit;
  project: Lit;
}
const both = (lit: Lit): Lits => ({ name: lit, project: lit });

/** A list of tasks (task-list.tsx): the search's text, not its filters. */
export function litTasks(query: string, today: ISODate, mode: SearchMode, plan?: SpanPlan): Lits | null {
  if (!query.trim()) return null;
  const q = parseQuery(query, today, mode, plan);
  return { name: q.lit, project: q.litProject };
}
/** The palette's own rows: commands, projects, what can be done to a task. */
export const litRows = (text: string): Lits | null => (text.trim() ? both(litName(text)) : null);
/** A name to follow, typed in a date ("the day before final"): what comes after the last of its words. */
export const litDayName = (text: string): Lits | null => litRows(text.replace(/^.*\b(?:before|after|of|from|next|marker|event|task)\s+/i, ""));
/** Events and markers, by what is asked of them: the words, the kinds ("exams") and the projects, not the dates (core/event-query.ts). */
export const litEvents = (query: string, plan: EventPlan): Lits | null => (query.trim() ? both(eventLit(parseEventQuery(query, plan, todayISO()))) : null);
/** Words in any order: Find in a view. */
export const litFind = (query: string): Lits | null => (query.trim() ? both(litWords(query)) : null);
/** The text as typed: the tree, the projects, Keyboard shortcuts. */
export const litText = (query: string): Lits | null => (query.trim() ? both(litTerms([{ text: query, exact: true }])) : null);
