import type { ISODate } from "@/core/dates";
import type { Insights } from "@/core/insights";
import type { Schedule } from "@/core/schedule";
import { createListeners } from "./device";
import { changesShown, keptShown, roomsShown, stagesShown, whereShown } from "./insights";
import { saysNothing, type MoreSection } from "./insights-more";
import type { reviewLists } from "./review";
import { REVIEW_PARTS, REVIEW_SECTIONS, type ReviewPartId, type ReviewSection } from "./review-sections";

/**
 * Review leaves out the sections with nothing to say, and always says that it does: a line at the end of each part
 * names them (user, 1 Jan 2027). Shown again until the app closes: what is empty changes by the day, so it isn't kept.
 * Never left out: the summary, and "If events gave way", where events are set up. Those there only when they have
 * something (a time to pick, after the plan's end, by routine, the checklist) were never drawn empty.
 */
const NONE: ReadonlySet<ReviewPartId> = new Set();
let shown = NONE;
const { subscribe, changed } = createListeners();
export const onEmptySections = subscribe;
/** The parts that show theirs. */
export const emptySections = () => shown;
/** In one part, or in all of them. */
export function showEmptySections(on: boolean, part?: ReviewPartId) {
  const next = new Set(part ? shown : on ? REVIEW_PARTS.map((p) => p.id) : []);
  if (part && on) next.add(part);
  else if (part) next.delete(part);
  if (next.size === shown.size && [...next].every((p) => shown.has(p))) return;
  shown = next;
  changed();
}

export interface ReviewHas {
  x: Insights;
  /** the rest of its sections (insights-more.ts), and what the last 8 weeks say beside them */
  more: MoreSection[];
  weeks: MoreSection[];
  today: ISODate;
  lists: Pick<ReturnType<typeof reviewLists>, "total" | "areas" | "inbox" | "backlog" | "done" | "nextMarkers">;
  /** how many are going stale, and how many have a pace */
  stale: number;
  paces: number;
  /** nothing behind, overdue or to catch up on */
  caughtUp: boolean;
  sched: Pick<Schedule, "overcommit"> | null;
}

/** The sections with nothing to say, in Review's order, by name. */
export function emptyOnes({ x, more, weeks, today, lists, stale, paces, caughtUp, sched }: ReviewHas): { id: ReviewSection; name: string }[] {
  const where = whereShown(x, today);
  const changes = changesShown(x);
  const stages = stagesShown(x, today);
  const no: Partial<Record<ReviewSection, boolean>> = {
    overdue: caughtUp,
    where: !where || (where.logged <= 0 && !where.events.length),
    kept: !!keptShown(x).missing && !changes.replans.length && !changes.since,
    stages: !stages || (!stages.dates && !stages.bottleneck && !stages.periods.length),
    free: !roomsShown(x, today),
    // (while the solver checks it, it has something to say soon)
    off: !x.off && !x.time,
    pace: !paces,
    areas: lists.total.planned + lists.total.actual <= 0 && !lists.areas.length,
    inbox: !lists.inbox.length,
    backlog: !lists.backlog.length,
    stale: !stale,
    done: !lists.done.length,
    next: !lists.nextMarkers.length && !sched?.overcommit,
  };
  for (const m of more) no[m.part] = saysNothing(m) && !weeks.some((w) => w.part === m.part);
  return REVIEW_SECTIONS.filter(([id]) => no[id]).map(([id, name]) => ({ id, name }));
}

/** "12 sections with nothing to say" */
export const emptyText = (n: number) => `${n} ${n === 1 ? "section" : "sections"} with nothing to say`;
