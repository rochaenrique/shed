import { addDays, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "@/core/dates";
import { toClock } from "@/core/events";
import { byWeeks, DAY_PARTS, HABIT_DAYS, HABIT_KINDS, habitInsights, moreInsights, type HabitInsights, type HabitKind, type MoreInsights, type MoreTime, type RoutineKept } from "@/core/insights-more";
import { percent, type Insights } from "@/core/insights";
import { fmtH } from "@/core/schedule";
import { dayText, daysText, type InsightsOf } from "./insights";
import { ancestry } from "@/core/history";

/**
 * The rest of Review as insight, said (core/insights-more.ts, DESIGN §8.5): each section as its sentences, a grid of
 * squares and tables of rows. Review draws them and `shed_insights` prints them, so both say the same.
 */
export interface MoreRow {
  id: string;
  name: string;
  color?: string;
  below?: string;
  cells: string[];
  /** what's behind the number; `workId`: a task to open */
  behind: { key: string; workId?: string; name: string; text: string }[];
}
/** Squares by row and column, the fuller the darker; what each says is in its title, and the numbers are in the tables. */
export interface MoreGrid {
  label: string;
  cols: string[];
  rows: { label: string; cells: ({ level: number; says: string } | null)[] }[];
}
export interface MoreSection {
  /** its command is `review-` and this */
  part: MorePart;
  title: string;
  /** what the numbers come to, one sentence each */
  says: string[];
  /** why there is nothing to show */
  missing?: string;
  grids: MoreGrid[];
  tables: { label: string; head: string[]; rows: MoreRow[] }[];
}
export const MORE_PARTS = ["ahead", "load", "holding", "more", "routine", "habits", "estimates", "upkeep"] as const;
export type MorePart = (typeof MORE_PARTS)[number];

export const reviewMore = (o: InsightsOf, x: Insights): MoreInsights =>
  moreInsights({ input: o.inputs, sched: o.sched, log: o.log, range: o.range, now: { date: o.today, minute: o.minute }, x, versions: versionsOf(o.tree) });

const versionsOf = (tree: InsightsOf["tree"]) => tree && ancestry(tree, tree.head).map((n) => ({ at: n.createdAt, inputs: n.inputs }));

/** Habits are also said over the last 8 weeks, whatever dates Review covers (user, 1 Jan 2027). */
export const HABIT_WEEKS = 8;
export const reviewWeeks = (o: Pick<InsightsOf, "inputs" | "sched" | "log" | "tree" | "today" | "minute">): MoreSection[] =>
  weeksShown(habitInsights({ input: o.inputs, sched: o.sched, log: o.log, range: { from: addDays(o.today, 1 - 7 * HABIT_WEEKS), to: o.today }, now: { date: o.today, minute: o.minute }, versions: versionsOf(o.tree) }));
/** Those with something to say. Their rows and tables have names of their own, beside those of Review's dates. */
export const weeksShown = (h: HabitInsights): MoreSection[] =>
  // (when each project ends at the pace of late is the same whatever the dates)
  [loadSection(h), routineSection(h), habitsSection(h), estimatesSection({ ...h, forecasts: [] }), upkeepSection(h)]
    .filter((m) => !saysNothing(m))
    .map((m) => ({ ...m, grids: m.grids.map((g) => ({ ...g, label: `${g.label}, last ${HABIT_WEEKS} weeks` })), tables: m.tables.map((t) => ({ ...t, label: `${t.label}, last ${HABIT_WEEKS} weeks`, rows: t.rows.map((r) => ({ ...r, id: `weeks:${r.id}` })) })) }));
export const saysNothing = (m: MoreSection) => !!m.missing && !m.says.length && !m.grids.length && !m.tables.length;
/** The 8 weeks come to the same as Review's dates: a plan that began in them. */
export const saysTheSame = (a: MoreSection, b: MoreSection) => {
  const all = (m: MoreSection) => JSON.stringify([m.says, m.tables.filter((t) => !t.rows[0].id.includes("more:forecast:")).map((t) => t.rows.map((r) => [r.name, r.cells]))]);
  return all(a) === all(b);
};

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const has = (h: number) => h >= 0.01;
const table = (label: string, head: string[], rows: MoreRow[]) => (rows.length ? [{ label, head, rows }] : []);
const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`;
const WEEK_COLS = [...WEEKDAY_SHORT];

function aheadSection(m: MoreInsights): MoreSection {
  const out: MoreSection = { part: "ahead", title: "When there is time ahead", says: [], grids: [], tables: [] };
  if (!m.ahead) return { ...out, missing: "The plan has no days ahead." };
  const days = m.ahead;
  const free = days.reduce((s, d) => s + d.free, 0);
  if (free < 0.25) return { ...out, missing: "Every hour from now to the plan's end has a task." };
  const parts = DAY_PARTS.map((p) => ({ p, hours: days.reduce((s, d) => s + (d.parts?.[p] ?? 0), 0) }));
  const timed = parts.reduce((s, p) => s + p.hours, 0);
  const top = parts.reduce((a, b) => (b.hours > a.hours ? b : a));
  out.says.push(`${fmtH(free)} with nothing planned to the plan's end${timed >= 0.25 ? `, mostly in the ${top.p} (${percent(top.hours, timed)})` : ""}.`);
  const says = (d: (typeof days)[number]) => `${dayText(d.date)}: ${d.capacity < 0.25 ? "no work time" : `${fmtH(d.free)} of ${fmtH(d.capacity)} with nothing planned`}`;
  const weeks = byWeeks(days);
  out.grids.push({ label: "How full each day is", cols: WEEK_COLS, rows: weeks.map((w) => ({ label: formatShort(w.from), cells: w.days.map((d) => d && { level: d.capacity < 0.25 ? 0 : Math.min(1, 1 - d.free / d.capacity), says: says(d) }) })) });
  out.tables = table("Nothing planned, by week", ["Week of", "Nothing planned", "Morning", "Afternoon", "Evening"], weeks.map((w) => {
    const ds = w.days.filter((d) => d !== null);
    const total = (f: (d: (typeof ds)[number]) => number) => ds.reduce((s, d) => s + f(d), 0);
    return {
      id: `more:ahead:${w.from}`,
      name: formatShort(w.from),
      cells: [fmtH(total((d) => d.free)), ...DAY_PARTS.map((p) => (ds.some((d) => d.parts) ? fmtH(total((d) => d.parts?.[p] ?? 0)) : "–"))],
      behind: ds.map((d) => ({ key: d.date, name: dayText(d.date), text: d.capacity < 0.25 ? "no work time" : `${fmtH(d.free)} of ${fmtH(d.capacity)}${d.parts ? DAY_PARTS.filter((p) => d.parts![p] >= 0.25).map((p) => ` · ${p} ${fmtH(d.parts![p])}`).join("") : " · no set times"}` })),
    };
  }));
  return out;
}

function loadSection(m: Pick<MoreInsights, "load">): MoreSection {
  const out: MoreSection = { part: "load", title: "When the work happens", says: [], grids: [], tables: [] };
  const l = m.load;
  const busy = l.days.filter((d) => has(d.done + d.planned));
  if (!busy.length) return { ...out, missing: "Nothing done or planned on these dates." };
  if (l.peak) out.says.push(`Most of it is done between ${hourText(l.peak.hour)} and ${hourText((l.peak.hour + 1) % 24)} (${percent(l.peak.share, 1)}).`);
  if (l.late.length) out.says.push(`${many(l.late.length, "day")} past 23:00.`);
  if (l.stretch && l.stretch.to - l.stretch.from >= 90) out.says.push(`The longest without a break: ${fmtH((l.stretch.to - l.stretch.from) / 60)}, ${dayText(l.stretch.date)} ${toClock(l.stretch.from)}–${toClock(l.stretch.to)}.`);
  if (l.most && busy.length > 1) out.says.push(`The fullest day, ${dayText(l.most.date)}, has ${fmtH(l.most.done + l.most.planned)}; the average is ${fmtH(l.average)}.`);
  if (l.focus) out.says.push(`A day of work has ${one(l.focus.blocks)} blocks in ${one(l.focus.areas)} projects, ${fmtH(l.focus.stretch)} on a task before another.`);
  const rows = l.byDay ? l.byDay.map((d) => ({ label: `${WEEKDAY_SHORT[weekdayIndex(d.date)]} ${Number(d.date.slice(8))}`, hours: d.hours })) : l.hours.map((hours, i) => ({ label: WEEKDAY_SHORT[i], hours }));
  const used = Array.from({ length: 24 }, (_, h) => h).filter((h) => rows.some((r) => has(r.hours[h])));
  if (used.length) {
    const cols = Array.from({ length: used.at(-1)! - used[0] + 1 }, (_, i) => used[0] + i);
    const top = Math.max(...rows.flatMap((r) => r.hours));
    out.grids.push({ label: l.byDay ? "Hours by day and time" : "Hours by weekday and time", cols: cols.map(String), rows: rows.map((r) => ({ label: r.label, cells: cols.map((h) => ({ level: r.hours[h] / top, says: `${r.label} ${hourText(h)}: ${fmtH(r.hours[h])}` })) })) });
  }
  if (!l.byDay) {
    const top = Math.max(...l.days.map((d) => d.done + d.planned));
    out.grids.push({ label: "Hours by date", cols: WEEK_COLS, rows: byWeeks(l.days).map((w) => ({ label: formatShort(w.from), cells: w.days.map((d) => d && { level: (d.done + d.planned) / top, says: `${dayText(d.date)}: ${fmtH(d.done)} done${has(d.planned) ? `, ${fmtH(d.planned)} planned` : ""}` }) })) });
  }
  const days = (ds: ISODate[]) => ds.map((d) => ({ key: d, name: dayText(d), text: "" }));
  out.tables = table("What the days look like", ["Days", "How many"], [
    { id: "more:load:busy", name: "With work", cells: [String(busy.length)], behind: busy.map((d) => ({ key: d.date, name: dayText(d.date), text: `${fmtH(d.done)} done${has(d.planned) ? `, ${fmtH(d.planned)} planned` : ""}` })) },
    ...(l.empty.length ? [{ id: "more:load:empty", name: "Gone by with nothing logged", cells: [String(l.empty.length)], behind: days(l.empty) }] : []),
    ...(l.late.length ? [{ id: "more:load:late", name: "Past 23:00", cells: [String(l.late.length)], behind: days(l.late) }] : []),
  ]);
  if (l.untimed >= 0.25) out.says.push(`${fmtH(l.untimed)} was logged without a time of day, so it isn't in the squares.`);
  return out;
}
const one = (n: number) => String(+n.toFixed(1));

function holdingSection(m: MoreInsights, today: ISODate): MoreSection {
  const h = m.holding;
  const ago = (d: ISODate | null) => (d ? (d === today ? "since today" : `since ${formatShort(d)}`) : "for longer than the plan's history goes");
  const rows: MoreRow[] = [
    { id: "risk", name: "Short of time before their deadline", below: "Add time, make them shorter, or move the deadline.", list: h.risk.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: `${fmtH(t.hours)} short · due ${dayText(t.due)}` })) },
    { id: "waiting", name: "Waiting for another task", below: "Do the last of the chain first.", list: h.waiting.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: `waits for ${t.chain.map((c) => `${c.name || "unnamed"}${c.skipped ? ` (skipped ${c.skipped === 1 ? "once" : `${c.skipped} times`})` : ""}`).join(", which waits for ")}${t.others ? ` and ${t.others} more` : ""}${t.since ? `, ${ago(t.since)}` : ""}` })) },
    { id: "early", name: "Fixed to a day before what they wait for", below: "Move the block, or what it waits for.", list: h.early.map((t) => ({ key: `${t.workId} ${t.date}`, workId: t.workId, name: t.name, text: `fixed on ${dayText(t.date)}, before ${t.before}` })) },
    { id: "drifting", name: "Moved again and again by the re-plans of these dates", below: "Fix a day for them, make them smaller, or let them go.", list: h.drifting.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: `${t.times} times, ${fmtH(t.hours)} in all` })) },
    { id: "inbox", name: "In the inbox, waiting to be sorted", below: "Plan them, park them or drop them.", list: h.inbox.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: t.since ? ago(t.since) : "" })) },
  ].flatMap(({ list, ...r }) => (list.length ? [{ ...r, id: `more:holding:${r.id}`, cells: [String(list.length)], behind: list }] : []));
  return { part: "holding", title: "What holds work up", says: [], ...(!rows.length && { missing: "Nothing: no task waits for another, is short of time or keeps moving." }), grids: [], tables: table("What holds work up", ["Why", "Tasks"], rows) };
}

const MORE_NAMES: Record<MoreTime["key"], [name: string, below: string]> = {
  events: ["If repeating events gave way", "Set which may, and how much, in “If events gave way”."],
  changes: ["Days with fewer hours than usual", "Changes to your hours on these dates."],
  reserve: ["Hours kept back", "The buffer and the approximate rules, in Settings."],
  ranges: ["Tasks that can take their least", "Those with a length “from … to …” that are planned above the least."],
  low: ["Tasks with no deadline, skipped twice or more", "For the backlog, perhaps."],
};

function moreSection(m: MoreInsights): MoreSection {
  const rows = m.more.map((t): MoreRow => ({ id: `more:more:${t.key}`, name: MORE_NAMES[t.key][0], below: MORE_NAMES[t.key][1], cells: [`up to ${fmtH(t.hours)}`], behind: t.behind.map((b, i) => ({ key: b.workId ?? `${i}`, workId: b.workId, name: b.name, text: `${fmtH(b.hours)}${b.dates?.length ? ` · ${daysText(b.dates)}` : ""}${b.skipped ? ` · skipped ${b.skipped} times` : ""}` })) }));
  return { part: "more", title: "Where more time could come from", says: rows.length ? ["Each on its own, the most first. Nothing changes in your plan."] : [], ...(!rows.length && { missing: "Nothing found: no event, buffer or estimate has hours to give." }), grids: [], tables: table("Where more time could come from", ["From", "Hours"], rows) };
}

function routineSection(m: Pick<MoreInsights, "routine">): MoreSection {
  const rows = m.routine.filter((r) => r.asSet < r.due || r.edited).map((r): MoreRow => {
    const list = ([["moved", r.moved], ["shorter", r.shorter], ["longer", r.longer], ["didn't happen", r.cancelled], ["worked during", r.during]] as [string, ISODate[]][]).filter(([, ds]) => ds.length);
    return { id: `more:routine:${r.eventId}`, name: r.title, below: hint(r), cells: [`${r.asSet} of ${r.due}`, percent(r.asSet, r.due)], behind: [...list.map(([k, ds]) => ({ key: k, name: `${k[0].toUpperCase()}${k.slice(1)}`, text: `${many(ds.length, "time")} · ${daysText(ds)}` })), ...(r.edited ? [{ key: "edited", name: "Changed in the routine", text: many(r.edited, "time") }] : [])] };
  });
  const steady = m.routine.length - rows.length;
  return {
    part: "routine",
    title: "How the routine holds",
    says: rows.length && steady ? [`${many(steady, "other event")} always happened as set.`] : [],
    ...(!rows.length && { missing: m.routine.length ? "Every repeating event happened as set, as far as the calendar says." : "No repeating event on the days so far." }),
    grids: [],
    tables: table("Repeating events, as set or not", ["Event", "As set", "Share"], rows),
  };
}
/** What would make the routine true: only for what changes often. */
function hint(r: RoutineKept): string | undefined {
  const often = (n: number) => n >= 3 && n >= r.due / 3;
  if (often(r.moved.length) && r.shift) return `Moved on ${r.moved.length} of ${r.due} days, usually ${fmtH(Math.abs(r.shift) / 60)} ${r.shift > 0 ? "later" : "earlier"}: its time in the routine may be off.`;
  if (often(r.cancelled.length)) return `Didn't happen on ${r.cancelled.length} of ${r.due} days: maybe not every week.`;
  if (often(r.shorter.length)) return `Shorter on ${r.shorter.length} of ${r.due} days: its length in the routine may be off.`;
  if (often(r.longer.length)) return `Longer on ${r.longer.length} of ${r.due} days: its length in the routine may be off.`;
  if (often(r.during.length)) return `Worked during on ${r.during.length} of ${r.due} days: it can be set so for good.`;
  return undefined;
}

const HABIT_NAMES: Record<HabitKind, string> = { project: "By project", length: "By length", time: "By time of day", weekday: "By weekday", ahead: "By how long before the deadline", fixed: "By who chose the time" };
const blocksOf = (kind: HabitKind, name: string) =>
  kind === "project" ? `${name}: blocks` : kind === "length" ? `Blocks of ${name}` : kind === "time" ? `Blocks ${/^\d/.test(name) ? `from ${name}` : name}` : kind === "weekday" ? `Blocks on ${name}` : `Blocks ${name}`;

function habitsSection(m: Pick<MoreInsights, "habits">): MoreSection {
  const h = m.habits;
  const out: MoreSection = { part: "habits", title: "What gets done, and what gets skipped", says: [], grids: [], tables: [] };
  if (!h.enough) return { ...out, missing: `Not enough to say yet: ${many(h.blocks, "planned block")} on ${many(h.days, "day")} with an accepted plan in these dates. It takes about three weeks (${HABIT_DAYS} days): “Last 4 weeks”, above, or the whole plan.` };
  for (const f of h.findings) {
    const rate = f.part / f.of;
    const rest = f.restPart / f.restOf;
    out.says.push(`${blocksOf(f.kind, f.name)} are ${f.what === "skipped" ? "skipped" : "only partly done"} ${rest > 0 ? `${one(rate / rest)}× as often as the others` : "more than the others"} (${f.part} of ${f.of}, against ${f.restPart} of ${f.restOf}).`);
  }
  if (!h.findings.length) out.says.push("No kind of block stands out with enough blocks to go by.");
  out.tables = HABIT_KINDS.flatMap((k) =>
    h.groups[k].length < 2
      ? []
      : table(HABIT_NAMES[k], [HABIT_NAMES[k], "Blocks", "Done", "Skipped"], h.groups[k].map((r) => ({
          id: `more:habits:${k}:${r.key}`,
          name: `${r.name[0].toUpperCase()}${r.name.slice(1)}`,
          cells: [String(r.blocks), percent(r.went.done, r.blocks), percent(r.went.skipped, r.blocks)],
          behind: ([["done", "Done as planned"], ["partly", "Partly done"], ["moved", "Done at another time that day"], ["skipped", "Skipped, or never checked in"]] as const).map(([w, name]) => ({ key: w, name, text: `${r.went[w]} of ${r.blocks}` })),
        }))),
  );
  const t = h.ticking;
  if (t.after !== null) out.says.push(`Blocks are ticked ${Math.abs(t.after) < 5 ? "right as they end" : t.after < 0 ? `${fmtH(-t.after / 60)} before they end` : `${fmtH(t.after / 60)} after they end`}, usually${t.early ? `; ${t.early} before they were over` : ""}.`);
  if (t.never) out.says.push(`${t.never} of ${many(t.of, "block")} ${t.never === 1 ? "was" : "were"} never checked in.`);
  return out;
}

function estimatesSection(m: Pick<MoreInsights, "finished" | "forecasts" | "lastMinute" | "weekdays">): MoreSection {
  const out: MoreSection = { part: "estimates", title: "Estimates and pace", says: [], grids: [], tables: [] };
  const ratio = (logged: number, estimate: number) => `${one(logged / estimate)}×`;
  out.tables = [
    ...table("Finished tasks against their estimate", ["Finished", "Took", "Of the estimate"], m.finished.map((f) => ({ id: `more:finished:${f.id}`, name: f.name, color: f.color, cells: [`${fmtH(f.logged)} of ${fmtH(f.estimate)}`, ratio(f.logged, f.estimate)], behind: f.tasks.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: `${fmtH(t.logged)} of ${fmtH(t.estimate)}` })) }))),
    ...table("At the pace of the last two weeks", ["Project", "Left", "A week", "Done by"], m.forecasts.map((f) => {
      const late = !!f.due && !!f.finishes && f.finishes > f.due;
      return {
        id: `more:forecast:${f.id}`,
        name: f.name,
        color: f.color,
        below: late ? `Too slow for ${dayText(f.due!)}, its last deadline.` : undefined,
        cells: [fmtH(f.left), f.pace >= 0.25 ? fmtH(f.pace) : "–", f.finishes ? formatShort(f.finishes) : "–"],
        behind: [
          ...(f.finishes ? [] : [{ key: "none", name: "Too little logged lately to say", text: "" }]),
          ...(f.planned ? [{ key: "planned", name: "The plan finishes it", text: dayText(f.planned) }] : []),
          ...(f.due ? [{ key: "due", name: "Its last deadline", text: dayText(f.due) }] : []),
        ],
      };
    })),
    ...table("Work right before its deadline", ["Deadlines gone by", "In the last 2 days", "Share"], m.lastMinute ? [{ id: "more:last", name: `${many(m.lastMinute.tasks.length, "task")} with time logged`, cells: [`${fmtH(m.lastMinute.last)} of ${fmtH(m.lastMinute.hours)}`, percent(m.lastMinute.last, m.lastMinute.hours)], behind: m.lastMinute.tasks.map((t) => ({ key: t.workId, workId: t.workId, name: t.name, text: `${fmtH(t.last)} of ${fmtH(t.hours)} · due ${dayText(t.due)}` })) }] : []),
    ...table("Hours set against hours worked", ["Weekday", "You set", "You worked"], m.weekdays.map((d) => ({ id: `more:weekday:${d.weekday}`, name: WEEKDAY_SHORT[d.weekday], cells: [fmtH(d.set), fmtH(d.worked)], behind: [{ key: "days", name: `On average, over ${many(d.days, "day")}`, text: d.set >= 0.25 ? `${percent(d.worked, d.set)} of the hours set` : "" }] }))),
  ];
  const took = m.finished.reduce((s, f) => s + f.logged, 0);
  const est = m.finished.reduce((s, f) => s + f.estimate, 0);
  const n = m.finished.reduce((s, f) => s + f.tasks.length, 0);
  if (n >= 3) out.says.push(`The ${n} tasks finished took ${ratio(took, est)} their estimate.`);
  if (!out.tables.length) out.missing = "Nothing finished or worked on in these dates, and nothing planned ahead.";
  return out;
}

function upkeepSection(m: Pick<MoreInsights, "upkeep">): MoreSection {
  const u = m.upkeep;
  const says = [
    u.accepts && `The plan was accepted ${many(u.accepts, "time")}${u.when ? `, mostly in the ${u.when.part} (${u.when.times})` : ""}${u.busiest ? `; the most on ${dayText(u.busiest.date)}, ${u.busiest.times} times` : ""}.`,
    u.back >= 0.25 && `${fmtH(u.back)} not done on its day went back into the plan.`,
    u.inbox && (u.inbox.in || u.inbox.out) && `${u.inbox.in} came into the inbox and ${u.inbox.out} left it${u.inbox.days !== null ? `, after ${u.inbox.days < 1 ? "less than a day" : many(Math.round(u.inbox.days), "day")} usually` : ""}.`,
  ].filter((s) => typeof s === "string");
  return { part: "upkeep", title: "Keeping the plan up", says, ...(!says.length && { missing: "The plan wasn't accepted or sorted on these dates." }), grids: [], tables: [] };
}

/** Every section, in the order Review shows them. */
export const moreShown = (m: MoreInsights, today: ISODate): MoreSection[] => [aheadSection(m), loadSection(m), holdingSection(m, today), moreSection(m), routineSection(m), habitsSection(m), estimatesSection(m), upkeepSection(m)];

/** The same as text, for assistants. */
export function moreText(sections: MoreSection[]): string[] {
  return sections.flatMap((s) => [
    "",
    `${s.title}:`,
    ...(s.missing ? [`  ${s.missing}`] : []),
    ...s.says.map((t) => `  ${t}`),
    ...s.tables.flatMap((t) => [`  ${t.head.join(" | ")}`, ...t.rows.flatMap((r) => [`    ${r.name} | ${r.cells.join(" | ")}${r.below ? ` (${r.below})` : ""}`, ...r.behind.map((b) => `      ${b.name}${b.text ? ` ${b.text}` : ""}${b.workId ? ` [id ${b.workId}]` : ""}`)])]),
  ]);
}
