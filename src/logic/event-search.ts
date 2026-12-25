import { addDays, formatShort, type ISODate } from "@/core/dates";
import { eventCategories, findEvents, type EventFilter, type EventPlan, type Hit } from "@/core/event-query";
import { isProject } from "@/core/projects";

/** The lister of events and markers: the search's language in a box (core/event-query.ts), with filters beside it. */

/** The date filter's choices: the same days the words "this week", "next month"… give. */
export const WHEN = [
  { key: "", label: "From today" },
  { key: "this week", label: "This week" },
  { key: "next week", label: "Next week" },
  { key: "this month", label: "This month" },
  { key: "next month", label: "Next month" },
  { key: "past", label: "Past" },
  { key: "all", label: "All dates" },
];

function whenFilter(key: string, today: ISODate): { words: string; filter: EventFilter; limit: number } {
  if (key === "past") return { words: "", filter: { from: "1900-01-01", to: addDays(today, -1) }, limit: 1000 };
  if (key === "all") return { words: "", filter: { from: "1900-01-01" }, limit: 1000 };
  return { words: key, filter: {}, limit: 200 };
}

/** What a search finds: its words, a category, a project (its id) and one of WHEN's keys; "" is any. */
export function searchEvents(q: string, category: string, project: string, when: string, plan: EventPlan, today: ISODate) {
  const w = whenFilter(when, today);
  return findEvents(`${q} ${w.words}`, plan, today, { limit: w.limit, filter: { ...w.filter, ...(category && { category }), ...(project && { projectId: project }) } });
}

/** What the filters offer. */
export const categoriesIn = (plan: EventPlan) => eventCategories(plan);
export const projectsIn = (work: EventPlan["work"]) => work.filter((x) => isProject(work, x));

/** Why a date can't follow this one, or null: what doesn't happen has no date. */
export const cantFollow = (h: Hit) => (h.off ? `${h.title} doesn't happen on ${formatShort(h.date)} (${h.note}).` : null);
