import { STAGE_NAMES, STAGE_STEPS, STEP_KEYS, STEP_NAMES, type StagePeriod } from "@/core/capacity-stages";
import { formatShort, WEEKDAY_SHORT, weekdayIndex, weekStart, type ISODate } from "@/core/dates";
import { withTime } from "@/core/due-time";
import { ancestry, type VersionTree } from "@/core/history";
import { insights, keptTasks, percent, roomId, roomWhen, summaryText, type Insights, type KeptDay, type KeptKind, type OffRow, type SummaryPart } from "@/core/insights";
import type { LogEntry } from "@/core/log";
import type { ReviewRange } from "@/core/review";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import type { FreeAnswer } from "./free-check";

/**
 * Review as insight (core/insights.ts, DESIGN §8.5): its numbers, and for each of its sections the rows, words and
 * colours that show them. A row's `parts` are its bar's.
 */
export interface InsightsOf {
  inputs: PlanInput;
  sched: Schedule | null;
  free?: FreeAnswer;
  log: LogEntry[];
  tree?: VersionTree;
  range: ReviewRange;
  together: boolean;
  today: ISODate;
  /** in quarter hours: a plan's blocks start and end on them */
  minute: number;
}
export const reviewInsights = (o: InsightsOf): Insights =>
  insights(o.inputs, o.sched, o.log, o.range, { date: o.today, minute: o.minute }, { together: o.together, check: o.free?.check, fresh: o.free?.fresh, versions: o.tree && ancestry(o.tree, o.tree.head).map((n) => ({ at: n.createdAt, inputs: n.inputs })) });

/** The summary as text, to copy. */
export const copiedSummary = (parts: SummaryPart[]) => summaryText(parts);

// ---- words

export const dayText = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
export const spanText = (p: ReviewRange) => (p.from === p.to ? dayText(p.from) : `${formatShort(p.from)} – ${formatShort(p.to)}`);
export const daysText = (ds: ISODate[]) => (ds.length <= 3 ? ds.map(dayText).join(", ") : `${ds.length} days, ${formatShort(ds[0])} – ${formatShort(ds.at(-1)!)}`);
const signed = (h: number) => (Math.abs(h) < 0.01 ? "0m" : `${h < 0 ? "−" : "+"}${fmtH(Math.abs(h))}`);
/** a deadline of work behind a number */
const dueText = (t: { dates: ISODate[]; time?: string }) => `due ${withTime(dayText(t.dates[0]), t.time)}`;

// ---- where my time went

/** Null for dates that haven't come yet. */
export function whereShown(x: Insights, today: ISODate) {
  if (x.range.from > today) return null;
  const w = x.where;
  const rowOf = new Map(w.rows.map((r) => [r.id, r]));
  return {
    ...w,
    rows: w.rows.map((r) => ({ ...r, share: percent(r.share, 1) })),
    parts: w.rows.map((r) => ({ key: r.id, color: r.color, value: r.hours })),
    /** every task with time logged, the most first */
    tasks: w.rows.flatMap((r) => r.tasks).sort((a, b) => b.hours - a.hours),
    outside: { ...w.outside, share: percent(w.outside.hours, w.logged) },
    /** the longest bar of the periods */
    most: Math.max(0.01, ...w.periods.map((p) => p.hours)),
    periods: w.periods.map((p) => ({ ...p, parts: p.parts.map((a) => ({ key: a.id, color: rowOf.get(a.id)!.color, value: a.hours, name: rowOf.get(a.id)!.name })) })),
    /** something to show by day or week */
    byPeriod: w.periods.some((p) => p.hours > 0 || p.events > 0),
  };
}

// ---- how much of the plan was kept

const KINDS: { kind: KeptKind; name: string; short: string; color: string }[] = [
  { kind: "asPlanned", name: "Done as planned", short: "as planned", color: "#009966" },
  { kind: "another", name: "Done at another time that day, or logged without one", short: "at another time", color: "#0084d1" },
  { kind: "skipped", name: "Skipped or cut short", short: "skipped", color: "#e17100" },
  { kind: "untouched", name: "Not checked in", short: "not checked in", color: "var(--muted-foreground)" },
];
const LEFT_OUT = { kind: "notNeeded" as const, name: "No longer needed: the task was finished", short: "no longer needed", color: "transparent" };
const kindsText = (t: Record<KeptKind, number>) => [...KINDS, LEFT_OUT].filter((k) => t[k.kind] >= 0.01).map((k) => `${fmtH(t[k.kind])} ${k.short}`).join(", ");
const keptOf = (d: Record<KeptKind, number>) => KINDS.reduce((s, k) => s + d[k.kind], 0);
const keptParts = (d: Record<KeptKind, number>) => KINDS.map((k) => ({ key: k.kind, color: k.color, value: d[k.kind] }));

/** The days as the rows show them: one each, or a week together. */
function keptPeriods(days: KeptDay[], unit: "day" | "week") {
  const by = new Map<ISODate, KeptDay[]>();
  for (const d of days) {
    const k = unit === "day" ? d.date : weekStart(d.date);
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  return [...by].map(([key, ds]) => {
    const total = (k: KeptKind) => ds.reduce((s, d) => s + d[k], 0);
    return { key, from: ds[0].date, to: ds.at(-1)!.date, days: ds, asPlanned: total("asPlanned"), another: total("another"), skipped: total("skipped"), untouched: total("untouched"), notNeeded: total("notNeeded") };
  });
}

const MISSING = {
  future: "These dates haven’t come yet.",
  "no-log": "Not enough logged yet: tick blocks in Today, and this compares them with the plan you accepted.",
  "no-plan": "No plan was accepted for these days. Accept the plan (at the end of Review, or in the status bar): the days from then on are compared with it.",
  "nothing-planned": "The accepted plan had nothing to compare on these days yet.",
};

export function keptShown(x: Insights) {
  const { kept: k, where } = x;
  return {
    planned: k.planned,
    /** why there is no share to say; else the rows below */
    missing: k.missing && MISSING[k.missing],
    parts: keptParts(k),
    kinds: k.missing ? [] : [...KINDS, LEFT_OUT].filter((d) => d.kind === "asPlanned" || k[d.kind] >= 0.01).map((d) => ({ kind: d.kind, name: d.name, color: d.color, hours: k[d.kind], share: d.kind === "notNeeded" ? "not counted" : percent(k[d.kind], k.planned), tasks: k[d.kind] >= 0.01 ? keptTasks(k.days, d.kind) : [] })),
    unit: where.unit,
    periods: k.missing
      ? []
      : keptPeriods(k.days, where.unit).map((p) => {
          const of = keptOf(p);
          return {
            key: p.key,
            when: spanText(p),
            of,
            parts: keptParts(p),
            text: kindsText(p),
            asPlanned: p.asPlanned,
            share: percent(p.asPlanned, of),
            tasks: p.days.flatMap((d) => d.tasks.map((t) => ({ key: `${d.date} ${t.workId}`, workId: t.workId, name: t.name, gone: t.gone, text: `${p.days.length > 1 ? `${dayText(d.date)}: ` : ""}${kindsText(t)}` }))),
          };
        }),
    /** days with something planned and nothing at all logged */
    silent: k.days.filter((d) => d.silent && keptOf(d) > 0).map((d) => d.date),
    /** days left out for having no accepted plan, unless that is all there is to say */
    noPlan: k.missing !== "no-plan" && k.missing !== "no-log" ? k.noPlan : [],
  };
}

/** The accepted plans that followed each other, and what differs now from the last. */
export function changesShown(x: Insights) {
  const c = x.changed;
  return {
    replans: c.replans.map((r) => ({
      id: r.id,
      date: r.date,
      before: r.before,
      back: r.back,
      moved: r.moved,
      why: r.why,
      other: [r.more >= 0.25 && `+${fmtH(r.more)}`, r.less >= 0.25 && `−${fmtH(r.less)}`].filter(Boolean).join(" ") || "–",
      tasks: r.tasks.map((t) => ({
        workId: t.workId,
        name: t.name,
        gone: t.gone,
        text: [
          t.moved > 0 && `${fmtH(t.moved)} moved${t.from.length ? ` from ${daysText(t.from)}` : ""}${t.to.length ? ` to ${daysText(t.to)}` : ""}`,
          t.more > 0 && (t.kind === "new" ? `new, ${fmtH(t.more)}` : `${fmtH(t.more)} longer`),
          t.less > 0 && (t.kind === "finished" ? `finished, ${fmtH(t.less)} freed` : t.kind === "removed" ? `out of the plan, ${fmtH(t.less)}` : `${fmtH(t.less)} less left`),
        ]
          .filter(Boolean)
          .join("; "),
      })),
    })),
    since: c.since?.tasks.length ? c.since : null,
  };
}

// ---- where the hours ahead go

/** the parts of a day's bar, in the order the time goes */
const AHEAD: { key: string; name: string; color: string; of: (p: StagePeriod) => number }[] = [
  { key: "events", name: "events and changes", color: "var(--muted-foreground)", of: (p) => Math.max(0, p.set - p.toPlan) },
  { key: "fixed", name: "fixed", color: "#7f22fe", of: (p) => -p.steps.fixed },
  { key: "due", name: "with a deadline", color: "#e17100", of: (p) => -p.steps.due },
  { key: "other", name: "other work", color: "#0084d1", of: (p) => -p.steps.other },
  { key: "free", name: "nothing planned", color: "#009966", of: (p) => p.free },
];

/** Capacity by planning stage (core/capacity-stages.ts): from the hours set to the ones no task has. Null without a plan. */
export function stagesShown(x: Insights, today: ISODate) {
  const st = x.stages;
  if (!st) return null;
  const b = st.bottleneck;
  const by = b?.date && (b.date === today ? (b.time ? `${b.time} today` : "today") : withTime(dayText(b.date), b.time));
  return {
    set: st.set,
    unit: st.unit,
    /** the dates counted; null when none of them is ahead in the plan, and `none` says why */
    dates: st.dates && `${spanText(st.dates)}${st.today === "from-now" ? ", from now on" : st.today ? ", today as a whole: “Re-plan from now” counts only what is left of it" : ""}${x.range.to > st.planEnd ? `. The plan ends ${formatShort(st.planEnd)}` : ""}.`,
    none: x.range.to < today ? "These dates are over: pick a range that reaches past today to see where its hours go." : x.range.to < st.planStart ? `These dates are before the plan starts, ${formatShort(st.planStart)}.` : `These dates are after the plan ends, ${formatShort(st.planEnd)}.`,
    /** each stage with the steps that lead to it; one that took nothing has none */
    stages: st.stages.map((g) => ({
      key: g.key,
      name: STAGE_NAMES[g.key],
      hours: g.hours,
      steps: STAGE_STEPS[g.key].flatMap((key) => {
        const t = st.steps.find((q) => q.key === key);
        return t ? [{ key, name: STEP_NAMES[key], takes: signed(t.hours), parts: t.parts.map((p) => ({ workId: p.workId, name: p.name, text: `${p.workId ? fmtH(Math.abs(p.hours)) : signed(p.hours)} · ${daysText(p.dates)}` })) }] : [];
      }),
    })),
    /** where the plan runs out of time */
    bottleneck: b && {
      short: b.kind === "short",
      hours: b.hours,
      name: b.kind === "short" ? (by ? `Too much by ${by}` : "Doesn’t fit") : `Tight until ${by}`,
      after: `${b.kind === "short" && b.date && x.short && x.short.hours >= b.hours + 0.25 ? `${fmtH(x.short.hours)} short in the whole plan. ` : ""}${b.date && b.after >= 0.25 ? `${fmtH(b.after)} with nothing planned after it${b.next ? `, from ${dayText(b.next)}` : ""}. That time comes too late for what is due by then.` : b.date ? "After it every hour is planned too." : `${fmtH(b.after)} with nothing planned all the same, on days that work can’t use.`}`,
      tasks: (b.kind === "short" ? (x.short?.tasks ?? []) : (x.rooms.find((r) => r.critical)?.tasks ?? [])).map((t) => ({ workId: t.workId, name: t.name, gone: t.gone, text: `${fmtH(t.hours)} ${b.kind === "short" ? "short" : "left"} · ${dueText(t)}` })),
    },
    /** the longest bar of the periods */
    most: Math.max(0.01, ...st.periods.map((p) => Math.max(p.set, AHEAD.reduce((t, a) => t + a.of(p), 0)))),
    periods: st.periods.map((p) => ({
      from: p.from,
      when: spanText(p),
      free: p.free,
      toPlan: p.toPlan,
      full: p.full.length > 0 ? (p.days.length > 1 ? `${p.full.length} full ${p.full.length === 1 ? "day" : "days"}` : "full") : null,
      /** the plan runs out of time in it */
      runsOut: b?.date && b.date >= p.from && b.date <= p.to ? (b.kind === "short" ? "runs out here" : "tight until here") : null,
      parts: AHEAD.map((a) => ({ key: a.key, name: a.name, color: a.color, value: a.of(p) })).filter((a) => a.value >= 0.01),
      /** a week opens on its days, a day on what took its hours */
      days: p.days.length > 1 ? p.days.map((d) => ({ date: d.date, text: `${fmtH(d.free)} with nothing planned${p.full.includes(d.date) ? " · full" : ""}` })) : null,
      steps: p.days.length > 1 ? [] : STEP_KEYS.filter((k) => Math.abs(p.steps[k]) >= 0.01).map((k) => ({ key: k, name: STEP_NAMES[k], text: signed(p.steps[k]) })),
    })),
  };
}

// ---- room before deadlines

/** Null without a plan. "≈" before what the solver hasn't checked. */
export function roomsShown(x: Insights, today: ISODate) {
  if (!x.rooms.length && !x.free) return null;
  const critical = x.rooms.find((r) => r.critical);
  const about = (checked: boolean) => (checked ? "" : "≈");
  const now = x.time?.today;
  const needed = now ? now.of - now.free : 0;
  return {
    estimate: !!x.time && !x.time.checked,
    critical: critical && {
      what: critical.exam ? `${critical.exam.title}, ${dayText(critical.exam.date)}` : withTime(dayText(critical.date), critical.time),
      needed: percent(critical.full, 1),
      have: critical.have,
      room: critical.room,
    },
    today:
      x.time && now && now.of >= 0.25
        ? {
            free: `${about(x.time.checked)}${fmtH(now.free)}`,
            needed: `${fmtH(needed)} needed of ${fmtH(now.of)}`,
            why: needed >= 0.25 ? `The ${fmtH(needed)} needed can’t wait: it is due today, you fixed it there, or the days after have no room for it.` : "Nothing has to be done today: later days have room for all of it.",
          }
        : null,
    rooms: x.rooms.map((r) => ({
      id: roomId(r),
      when: roomWhen(r, today),
      exam: r.exam?.title,
      critical: r.critical,
      inRange: r.inRange,
      later: r.later,
      parts: [{ key: "due", color: r.critical ? "#e17100" : "var(--muted-foreground)", value: Math.min(r.due, r.have) }],
      of: Math.max(r.have, 0.01),
      /** hours too many; else what is free */
      over: r.over >= 0.25 ? fmtH(r.over) : null,
      free: `${about(r.checked)}${fmtH(r.room)}`,
      due: `${fmtH(r.due)} in ${fmtH(r.have)}`,
      tasks: r.tasks.map((t) => ({ workId: t.workId, name: t.name, gone: t.gone, text: `${fmtH(t.hours)} left · ${dueText(t)}` })),
    })),
    /** what doesn't fit in the plan */
    short: x.short && {
      hours: x.short.hours,
      by: x.short.by ? `first by ${withTime(formatShort(x.short.by), x.short.time)}` : "",
      tasks: x.short.tasks.map((t) => ({ workId: t.workId, name: t.name, gone: t.gone, text: `${fmtH(t.hours)} short · due ${dayText(t.dates[0])}` })),
    },
    free: x.free,
  };
}

// ---- what if I take it off?

const OFF_NAMES: Record<OffRow["key"], string> = { today: "Today, from now", tomorrow: "Tomorrow", weekend: "The weekend" };
const MISS_WORDS: Record<OffRow["misses"][number]["kind"], string> = { short: "short", goal: "under its weekly goal", less: "less than planned, still over its minimum", review: "less review time", fixed: "you fixed there" };

/** Days with no work at all, and what wouldn't get its time then (core/free-check.ts). Null until the solver has said. */
export const daysOffShown = (x: Insights) =>
  x.off &&
  x.off.map((o) => {
    const lost = o.misses.filter((m) => m.kind !== "fixed");
    return {
      key: o.key,
      name: `${OFF_NAMES[o.key]} · ${o.dates.map(dayText).join(", ")}`,
      hours: o.hours,
      /** none: no hours there to take off; lost: something doesn't get its time; fixed: only what is fixed there is in the way */
      says: o.hours < 0.25 ? ("none" as const) : lost.length ? ("lost" as const) : o.misses.length ? ("fixed" as const) : ("fits" as const),
      lost: lost.reduce((t, m) => t + m.hours, 0),
      misses: o.misses.map((m) => ({ key: `${m.kind}|${m.workId}`, workId: m.workId, name: m.name, text: `${fmtH(m.hours)} ${MISS_WORDS[m.kind]}${m.kind === "short" && m.due ? ` by ${withTime(dayText(m.due), m.time)}` : ""}` })),
    };
  });
