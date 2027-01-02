/**
 * The sections of Review, in its order: the name and the words each is found by, in Review's search
 * (review-find.ts) and as its command (`review-` and its id, commands.ts). A new section goes here too: a test draws
 * Review and holds the two together.
 */
export const REVIEW_SECTIONS = [
  // To decide
  ["overdue", "Behind and overdue", "catch up late missed"],
  ["pick", "Pick a time", "choose later decide when day place"],
  ["inbox", "Inbox", "sort triage undecided later"],
  ["backlog", "Backlog", "someday later ideas parked look through open list"],
  ["stale", "Going stale", "untouched forgotten old tasks archive keep done list"],
  ["after-end", "Not planned: after the plan ends", "beyond horizon due later extend"],
  ["holding", "What holds work up", "insights blocked waiting chain at risk drifting postponed inbox"],
  // Ahead
  ["next", "Coming up", "next week markers exams deadlines dates after"],
  ["stages", "Where the hours ahead go", "insights capacity stages routine events fixed deadline free bottleneck full days"],
  ["pace", "Pace", "insights speed ahead behind checklist bar marked project graph"],
  ["free", "Room before deadlines", "insights free hours exam tight critical left"],
  ["off", "What if I take it off?", "time off free day today tomorrow weekend rest holiday fits"],
  ["give", "If events gave way", "time events can give skip shorter gym meals more free"],
  ["ahead", "When there is time ahead", "insights unplanned weeks full days morning afternoon evening strip"],
  ["more", "Where more time could come from", "insights find hours buffer range least suggestions"],
  // How it went
  ["summary", "Summary", "insights paragraph week stats how did it go"],
  ["where", "Where my time went", "insights hours project share events stats logged"],
  ["kept", "How much of the plan was kept", "insights done as planned skipped moved re-plan changed stats"],
  ["by-routine", "By routine", "hours a day trip week different"],
  ["areas", "Planned vs done, by area", "hours projects bars repeating together"],
  ["done", "Done", "finished completed tasks list ticked"],
  ["checklist", "Checklist", "reminders habits streak ticked daily"],
  // Habits
  ["load", "When the work happens", "insights heatmap hours of the day late nights peak break stretch busiest focus"],
  ["routine", "How the routine holds", "insights events moved cancelled shorter changed often accurate"],
  ["habits", "What gets done, and what gets skipped", "insights habits patterns weekday length time project ticking late"],
  ["estimates", "Estimates and pace", "insights forecast finish accuracy last minute capacity worked"],
  ["upkeep", "Keeping the plan up", "insights accepted re-plans times inbox flow"],
] as const;
export type ReviewSection = (typeof REVIEW_SECTIONS)[number][0];

const WORDS = new Map<string, string>(REVIEW_SECTIONS.map(([id, , words]) => [id, words]));
export const sectionWords = (id: ReviewSection) => WORDS.get(id)!;

/**
 * The four parts Review is read in (user, 2 Jan 2027; docs/simpler.md B), in their order, which is that of their sections
 * above. `short`: the name where there is no room for it.
 */
export const REVIEW_PARTS = [
  { id: "decide", name: "To decide", short: "Decide", words: "now overdue inbox sort triage", sections: ["overdue", "pick", "inbox", "backlog", "stale", "after-end", "holding"] },
  { id: "ahead", name: "Ahead", short: "Ahead", words: "future coming next plan accept", sections: ["next", "stages", "pace", "free", "off", "give", "ahead", "more"] },
  { id: "went", name: "How it went", short: "Went", words: "past dates summary done stats", sections: ["summary", "where", "kept", "by-routine", "areas", "done", "checklist"] },
  { id: "habits", name: "Habits", short: "Habits", words: "weeks patterns routine", sections: ["load", "routine", "habits", "estimates", "upkeep"] },
] as const satisfies readonly { id: string; name: string; short: string; words: string; sections: readonly ReviewSection[] }[];
export type ReviewPartId = (typeof REVIEW_PARTS)[number]["id"];
const PART = new Map<string, ReviewPartId>(REVIEW_PARTS.flatMap((p) => p.sections.map((s) => [s, p.id] as const)));
export const partOf = (section: ReviewSection) => PART.get(section)!;
const NAMES = new Map<string, string>(REVIEW_SECTIONS.map(([id, name]) => [id, name]));
export const sectionName = (id: ReviewSection) => NAMES.get(id)!;
export const isSection = (id: string): id is ReviewSection => NAMES.has(id);
