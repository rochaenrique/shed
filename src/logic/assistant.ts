/**
 * What an assistant can do with a plan: the local MCP server's tools (src/mcp).
 * Each function takes the plan as stored (tree + log) and the time, and
 * returns text for Claude, plus the plan to save when it changed something.
 * There is no session: every call reads the file anew, and the app may be
 * writing it meanwhile.
 *
 * Writes go where the app's own go: setup edits are commits in the version
 * tree (Undo in the app takes them back), check-ins and done marks are log
 * entries (as ticking them in Today makes them).
 * What the timer's tools do is in assistant-timer.ts.
 */
import { archivedIds, logWithoutArchived, withoutArchived } from "../core/archive";
import { coarseFor } from "../core/coarse";
import { resolveHorizon } from "../core/horizon";
import { branchLog } from "../core/branches";
import { applyCapture, describeCapture, findParent, parseCapture } from "../core/capture";
import { addDays, formatShort, WEEKDAY_SHORT, weekdayIndex, type ISODate } from "../core/dates";
import { occurrenceLabel, rangeLabel, toClock, toMinutes } from "../core/events";
import { freeCheck, type FreeCheck, type TimeOffMiss } from "../core/free-check";
import { doneOn, freeAsks, freeTime } from "../core/free-time";
import { blocksOf, fixBlock, unfixBlock } from "../core/fixed";
import * as H from "../core/history";
import { entry, viewLog, type LogEntry } from "../core/log";
import type { PlanFile } from "../core/plan-file";
import { STAGE_NAMES, STAGE_STEPS, STEP_NAMES } from "../core/capacity-stages";
import { moreInsights } from "../core/insights-more";
import { moreShown, moreText } from "./insights-more";
import { staleTasks } from "../core/stale";
import { untouched } from "./stale";
import { insights as readInsights, keptTasks, percent, roomWhen, summaryText, todayFree, type KeptKind, type TaskHours } from "../core/insights";
import { doneToday, remindersOn, toggleDoneToday } from "../core/reminders";
import { rangeTitle, type ReviewRange } from "../core/review";
import { beforeWhat, fmtH, fmtLogged, schedule, type Schedule } from "../core/schedule";
import { parseScheduleCommand } from "../core/schedule-command";
import { applyEdit, describeEdit } from "../core/schedule-edits";
import { overText, sureShort } from "../core/overcommit";
import { isProject } from "../core/projects";
import type { DayKind, PlanInput } from "../core/schema";
import { skipBlock, skipChanges, skipEntries } from "../core/skip";
import type { LPSolver } from "../core/solver";
import { withTime } from "../core/due-time";
import { matches, taskRows, type TaskRow } from "../core/task-rows";
import { isListDay, kindOn, setDayKind } from "../core/day-kind";
import { dayRows } from "../core/list-day";
import { dayOverview } from "../core/today";
import { PALETTE, uid } from "./ids";
import { editedPlan } from "./live-plan";
import { blockProgress } from "./block-progress";
import { daysAsUsual, giveDayHours, hoursToOffer, makeTimelineDays, rowProgress } from "./list-day";
import { toggleDone } from "./log-edits";

export interface Now {
  date: ISODate;
  /** minutes since midnight */
  minute: number;
  /** ms timestamp, for versions and log entries */
  ms: number;
}

export interface ToolResult {
  text: string;
  /** the plan to save, when the tool changed it */
  file?: PlanFile;
  /** what the timer's file should say, when the tool changed that */
  timer?: string;
}

const day = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const hm = (hours: number) => toClock(Math.round(hours * 60));

/** The plan as the app shows it: without what was finished long ago (core/archive.ts). */
function livePlan(file: PlanFile, now: Now): PlanInput {
  const p = resolveHorizon(H.headNode(file.tree).inputs, now.date);
  return withoutArchived(p, archivedIds(p, branchLog(file.tree, file.log), now.date));
}

/** What the solver is given besides the plan: the log without what was archived, now, and far days by week for a long plan (coarse.ts coarseFor). */
function asked(file: PlanFile, input: PlanInput, log: LogEntry[], now: Now) {
  const coarse = coarseFor(input, now.date);
  return { log: logWithoutArchived(log, archivedIds(H.headNode(file.tree).inputs, log, now.date)), opts: { now: { date: now.date, minute: now.minute }, ...(coarse && { coarse }) } };
}

/** The current branch's plan and log, solved as the app solves it. */
export async function solve(file: PlanFile, now: Now, solver: LPSolver): Promise<{ input: PlanInput; log: LogEntry[]; sched: Schedule }> {
  // a rolling end computed from today (core/horizon.ts)
  const log = branchLog(file.tree, file.log);
  const input = livePlan(file, now);
  const q = asked(file, input, log, now);
  const sched = await schedule(input, solver, q.log, q.opts);
  return { input, log, sched };
}

/** A task by id, exact name, "Project · name", or a search that finds exactly one. */
export function findTask(input: PlanInput, sched: Schedule | null, log: LogEntry[], ref: string, today: ISODate): { row: TaskRow } | { error: string } {
  const all = taskRows(input, sched, log, today, { generated: true, projects: true });
  // a project with hours of its own is a task here too, by its id or its whole name: words go to what is in it
  const rows = all.filter((r) => !isProject(input.work, r.w));
  const label = (r: TaskRow) => (r.project && r.project.id !== r.w.id ? `${r.project.name} · ${r.w.name}` : r.w.name);
  const q = ref.trim().toLowerCase();
  const byId = all.find((r) => r.w.id === ref.trim());
  if (byId) return { row: byId };
  for (const pick of [(r: TaskRow) => r.w.name.toLowerCase() === q, (r: TaskRow) => label(r).toLowerCase() === q]) {
    const hit = rows.filter(pick);
    if (hit.length === 1) return { row: hit[0] };
  }
  const own = all.filter((r) => !rows.includes(r) && r.w.name.toLowerCase() === q);
  if (own.length === 1) return { row: own[0] };
  const found = rows.filter((r) => !r.done && matches(r, ref, "words", today));
  if (found.length === 1) return { row: found[0] };
  if (!found.length) return { error: `No open task matches "${ref}". Search with shed_search_tasks.` };
  return { error: `"${ref}" matches ${found.length} tasks; give its id:\n${found.slice(0, 10).map((r) => `- ${label(r)} (id ${r.w.id})`).join("\n")}` };
}

// ───────────── reading ─────────────

/** The day as Today shows it: events, planned blocks with check-ins, reminders, what's behind. */
export function today(input: PlanInput, sched: Schedule, log: LogEntry[], date: ISODate, now: Now): string {
  const o = dayOverview(input, sched, log, date, date === now.date ? now.minute : null, now.date);
  const name = (r: (typeof o.rows)[number]) => (r.kind === "event" ? r.event.title : r.kind === "session" ? sched.buckets[r.bucketIndex].label : r.name);
  const listed = sched.days.find((d) => d.date === date);
  // how far it takes each task with a length, whatever the app's % switch says
  const percents = (t: string | undefined) => (t?.includes("%") ? `, ${t} of the task` : "");
  const far = blockProgress(input, sched, log, date, date === now.date ? now.minute : null, o.rows);
  const lines = [
    `${day(date)}${date === now.date ? ` (today, now ${toClock(now.minute)})` : ""}: ${fmtH(o.planned)} planned, ${fmtLogged(o.done)} done, ${fmtH(o.ahead)} ahead`,
    // hours and an order: no times are made up for it
    ...(listed?.list ? [`  List day, about ${fmtH(listed.listHours!.of)}: these in this order, at no set times`, ...dayRows(input, sched, log, date, date === now.date ? now.minute : null).rows.map((r, i) => `  ${i + 1}. ${r.label} ${fmtH(r.left)}${r.done > 0 ? `, ${fmtLogged(r.done)} done` : ""}${percents(rowProgress(r, true)?.text)}${r.why ? ` (${r.why})` : ""} [id ${r.workId}]`)] : []),
  ];
  for (const r of o.rows) {
    const when = r.kind === "event" ? occurrenceLabel(r.event) : rangeLabel(r.start, r.end);
    if (r.kind === "event") lines.push(`  ${when} [${r.event.category}] ${name(r)}${r.event.change ? ` (${r.event.change})` : ""}`);
    else if (r.kind === "logged") lines.push(`  ${when} logged ${name(r)} ${fmtLogged(r.hours)}`);
    else {
      const b = sched.buckets[r.bucketIndex];
      const pinned = b.pinnedEarly.find((x) => x.date === date);
      const notes = [r.status && `${r.status}${r.logged !== undefined ? ` ${fmtLogged(r.logged)}` : ""}`, r.pinned && "fixed time", r.outside && "outside work time", r.overlaps && `on ${r.overlaps}`, r.now && "NOW", pinned && `fixed here before ${beforeWhat(sched, pinned)} is done`].filter(Boolean);
      lines.push(`  ${when} ${name(r)} ${fmtH((r.end - r.start) / 60)}${percents(far.get(r)?.text)}${notes.length ? ` (${notes.join(", ")})` : ""} [id ${r.workId}]`);
    }
  }
  if (!o.rows.length && !listed?.list?.length) lines.push("  nothing planned");
  const rem = remindersOn(input, date, viewLog(log), true);
  if (rem.length) lines.push(`Reminders: ${rem.map((r) => `${r.ticked ? "[x]" : "[ ]"} ${r.work.name}${r.late && r.due ? ` (since ${formatShort(r.due)})` : ""}${r.minutes ? ` ${r.minutes}m` : ""}`).join("; ")}`);
  const prog = o.tasks.filter((t) => t.estimate !== null && t.today > 0);
  if (prog.length) lines.push(`Progress: ${prog.map((t) => `${t.name} ${fmtLogged(t.logged)} of ${fmtH(t.estimate!)}${t.deadline ? ` due ${formatShort(t.deadline)}` : ""}`).join("; ")}`);
  if (o.behind) lines.push(`Behind: ${fmtH(o.behind.hours)} (${o.behind.unchecked} blocks not checked in, ${o.behind.skipped} skipped)`);
  return lines.join("\n");
}

/** Planned hours per day and the blocks, for a range of days. */
export function days(sched: Schedule, from: ISODate, count: number): string {
  const to = addDays(from, count - 1);
  const out = sched.days
    .filter((d) => d.date >= from && d.date <= to)
    .map((d) => {
      const blocks = d.list ? d.list.map((x) => `${x.at !== undefined ? `${toClock(x.at)} ` : ""}${sched.buckets[x.bucketIndex].label} ${fmtH(x.hours)}${x.at !== undefined ? " (fixed)" : ""}`) : d.sessions.map((s) => `${hm(s.start)} ${sched.buckets[s.bucketIndex].label} ${fmtH(s.duration)}${s.pinned ? " (fixed)" : ""}${s.outside ? " (outside work time)" : ""}`);
      return `${day(d.date)}: ${fmtH(d.allocated)} of ${fmtH(d.capacity)}${d.frozen ? " (past)" : ""}${d.list ? " (List day: hours and an order, no clock times)" : ""}${blocks.length ? `\n  ${blocks.join("\n  ")}` : ""}`;
    });
  return out.length ? out.join("\n") : `No days of the plan between ${from} and ${to} (it runs ${sched.days[0]?.date} to ${sched.days.at(-1)?.date}).`;
}

/** Why the plan is as it is: what doesn't fit, warnings, and the planner's own explanation. */
export function explain(sched: Schedule): string {
  const lines: string[] = [`Status: ${sched.status} (solved in ${Math.round(sched.solveMs)} ms)`];
  const oc = sched.overcommit;
  if (oc) {
    const sure = sureShort(oc) > 0;
    lines.push(sure ? `${oc.unsure ? "at least " : ""}${fmtH(sureShort(oc))} more than you have${oc.byWhen ? `, first by ${withTime(oc.byWhen, oc.byTime)}` : ""}:` : `Not known if everything fits: ${overText(oc)}. The plan so far leaves ${fmtH(oc.total)} out, which a better plan may fit.`);
    if (sure) for (const g of oc.groups) lines.push(`  ${fmtH(g.short)} from ${g.name}`);
    if (sure) for (const s of oc.suggestions) lines.push(`  fix: ${s.text}`);
  }
  const issues = sched.issues.filter((i) => !i.folded);
  if (issues.length) lines.push("Issues:", ...issues.map((i) => `  [${i.severity}] ${i.message}`));
  const early = sched.buckets.filter((b) => b.pinnedEarly.length);
  for (const b of early) for (const p of b.pinnedEarly) lines.push(`  [warning] ${b.label} is fixed on ${p.date}, before ${beforeWhat(sched, p)} is done.`);
  if (sched.explanation.length) lines.push("How it was planned:", ...sched.explanation.map((l) => `  ${l}`));
  return lines.join("\n");
}

/** Tasks matching a search, in the task browser's query language. */
export function searchTasks(input: PlanInput, sched: Schedule, log: LogEntry[], query: string, today: ISODate, limit = 30, minute?: number): string {
  const rows = taskRows(input, sched, log, today, { generated: true, minute }).filter((r) => matches(r, query, "words", today, input));
  if (!rows.length) return `No tasks match "${query}".`;
  const line = (r: TaskRow) => {
    const bits = [
      r.done ? "done" : r.status !== "next" ? r.status : null,
      r.w.reminder ? "reminder" : null,
      r.left !== null && !r.done ? `${fmtH(r.left)} left` : null,
      r.deadline ? `due ${formatShort(r.deadline)}` : null,
      r.shortfall > 0.01 ? `${fmtH(r.shortfall)} short` : null,
      r.next ? `next ${day(r.next.date)}${r.next.start === null ? "" : ` ${toClock(r.next.start)}`}` : null,
    ].filter(Boolean);
    return `- ${r.path?.length ? `${r.path.join(" › ")} › ` : ""}${r.w.name}${bits.length ? ` (${bits.join(", ")})` : ""} [id ${r.w.id}]`;
  };
  return [`${rows.length} task${rows.length === 1 ? "" : "s"}:`, ...rows.slice(0, limit).map(line), ...(rows.length > limit ? [`…and ${rows.length - limit} more`] : [])].join("\n");
}

const KEPT_WORDS: Record<KeptKind, string> = { asPlanned: "done as planned", another: "done at another time that day, or logged without one", skipped: "skipped or cut short", untouched: "not checked in", notNeeded: "no longer needed (task finished; not counted)" };

const MISS: Record<TimeOffMiss["kind"], string> = { short: "short", goal: "under its weekly goal", less: "less than planned", review: "less review time", fixed: "fixed there" };

/** The solver's answer on free time (core/free-check.ts), as the app asks it; null when it has none. */
export async function checkFree(file: PlanFile, input: PlanInput, sched: Schedule, log: LogEntry[], now: Now, solver: LPSolver): Promise<FreeCheck | null> {
  const q = asked(file, input, log, now);
  const asks = freeAsks(freeTime(input, sched, doneOn(viewLog(log).actuals, now.date), now));
  return freeCheck(input, solver, q.log, sched, now.date, asks, q.opts).catch(() => null);
}

/** Review's insights over a range, with the same numbers: the summary, where the time went, plan kept, room before deadlines. */
export function insights(file: PlanFile, live: PlanInput, sched: Schedule, log: LogEntry[], range: ReviewRange, now: Now, together = false, check: FreeCheck | null = null): string {
  const versions = H.ancestry(file.tree, file.tree.head).map((n) => ({ at: n.createdAt, inputs: n.inputs }));
  // archived work's hours count, by its name; the schedule is the live plan's
  const input = { ...live, work: H.headNode(file.tree).inputs.work };
  const x = readInsights(input, sched, log, range, now, { together, versions, check });
  const { where, kept, changed } = x;
  const dates = (ds: ISODate[]) => (ds.length <= 5 ? ds.map(day).join(", ") : `${ds.length} days, ${formatShort(ds[0])} to ${formatShort(ds.at(-1)!)}`);
  const list = (tasks: TaskHours[]) => tasks.map((t) => `    ${t.name} ${fmtH(t.hours)} (${dates(t.dates)}) [id ${t.workId}]`);
  const out = [summaryText(x.summary), "", `Where the time went, ${rangeTitle(range)}:`];
  if (!where.logged) out.push("  not enough logged yet");
  for (const r of where.rows) out.push(`  ${r.name}: ${fmtH(r.hours)}, ${percent(r.share, 1)}`, ...list(r.tasks));
  if (where.outside.hours >= 0.01) out.push(`  Of it, not in the plan accepted for that day: ${fmtH(where.outside.hours)}`, ...list(where.outside.tasks));
  if (where.logged) for (const p of where.periods) out.push(`  ${p.from === p.to ? day(p.from) : `${formatShort(p.from)} to ${formatShort(p.to)}`}: ${fmtLogged(p.hours)} logged, ${fmtH(p.events)} in events`);
  if (where.events.length) out.push(`  In events (calendar, until now): ${fmtH(where.eventHours)}: ${where.events.map((e) => `${e.category} ${fmtH(e.hours)}`).join(", ")}`);
  out.push("", "How much of the accepted plan was kept:");
  if (kept.missing) out.push(`  ${{ future: "these dates haven't come yet", "no-log": "not enough logged yet", "no-plan": "no plan was accepted for these days", "nothing-planned": "the accepted plan had nothing to compare on these days yet" }[kept.missing]}`);
  else {
    for (const k of Object.keys(KEPT_WORDS) as KeptKind[]) if (kept[k] >= 0.01 || k === "asPlanned") out.push(`  ${fmtH(kept[k])}${k === "notNeeded" ? "" : ` of ${fmtH(kept.planned)}, ${percent(kept[k], kept.planned)},`} ${KEPT_WORDS[k]}`, ...list(keptTasks(kept.days, k)));
    if (kept.noPlan.length) out.push(`  Not counted, no accepted plan: ${dates(kept.noPlan)}`);
  }
  for (const r of changed.replans) out.push(`  Plan accepted ${day(r.date)}, against ${day(r.before)}'s: ${fmtH(r.moved)} moved to other days, ${fmtH(r.more)} more, ${fmtH(r.less)} less${r.why.length ? ` (in between: ${r.why.join(", ")})` : ""}`);
  if (changed.since?.tasks.length) out.push(`  Since the plan accepted ${day(changed.since.date)}: ${changed.since.tasks.length} tasks on other days`);
  const st = x.stages;
  if (st) {
    const signed = (h: number) => `${h < 0 ? "-" : "+"}${fmtH(Math.abs(h))}`;
    out.push("", `Where the hours ahead go${st.dates ? `, ${formatShort(st.dates.from)} to ${formatShort(st.dates.to)}${st.today === "from-now" ? ", from now on" : st.today ? ", today as a whole" : ""}` : ""}:`);
    if (st.dates) {
      out.push(`  Hours set: ${fmtH(st.set)}`);
      for (const g of st.stages) {
        for (const k of STAGE_STEPS[g.key]) {
          const step = st.steps.find((q) => q.key === k);
          if (step) out.push(`    ${STEP_NAMES[k]}: ${signed(step.hours)}`, ...step.parts.map((q) => `      ${q.name} ${signed(q.hours)} (${dates(q.dates)})${q.workId ? ` [id ${q.workId}]` : ""}`));
        }
        out.push(`  ${STAGE_NAMES[g.key]}: ${fmtH(g.hours)}`);
      }
      for (const p of st.periods) out.push(`  ${p.from === p.to ? day(p.from) : `${formatShort(p.from)} to ${formatShort(p.to)}`}: ${fmtH(p.free)} of ${fmtH(p.toPlan)} with nothing planned${p.full.length ? ` (full: ${dates(p.full)})` : ""}`);
    } else out.push("  no day ahead in this range");
    const b = st.bottleneck;
    if (b) out.push(`  In the whole plan: ${fmtH(b.hours)} ${b.kind === "short" ? "too much" : "free"}${b.date ? ` by ${withTime(day(b.date), b.time)}; ${fmtH(b.after)} with nothing planned after it` : ""}${b.next ? `, from ${day(b.next)}` : ""}`);
  }
  out.push("", "What can be taken off with every deadline and weekly goal still met, from now:");
  if (x.time?.today) out.push(`  ${todayFree(x.time.today, x.time.checked ? "" : "about ")}`);
  for (const o of x.off ?? []) out.push(`  With ${o.key} off (${dates(o.dates)}, ${fmtH(o.hours)}): ${o.misses.length ? o.misses.map((m) => `${m.name} ${fmtH(m.hours)} ${MISS[m.kind]} [id ${m.workId}]`).join(", ") : "everything still fits"}`);
  if (x.gives) {
    const g = x.gives;
    const by = withTime(day(g.until), g.time);
    out.push("", `If repeating events gave way (${g.configured ? "those set to give, in their order" : "nothing is set, so each is counted whole"}): ${fmtH(g.total.hours)} more by ${by}, ${fmtH(g.total.today)} of it today`);
    for (const r of g.rows) out.push(`  ${r.title}${r.how === "shorter" ? " shorter" : r.how === "skip" ? " skipped" : g.configured ? " (not set, not in the total)" : ""}: ${fmtH(r.hours)} (${dates(r.dates)})`);
  }
  out.push("", "Room before deadlines, from today:");
  for (const r of x.rooms) out.push(`  ${roomWhen(r, now.date)}${r.exam ? ` (${r.exam.title})` : ""}: ${r.over >= 0.25 ? `${fmtH(r.over)} too much` : `${fmtH(r.room)} free`}, ${fmtH(r.due)} due in ${fmtH(r.have)} available${r.critical ? ` (critical: the fullest, ${percent(r.full, 1)} of the time is needed)` : ""}${r.checked ? "" : " (an estimate)"}${r.later ? "; the rest is needed (later work, weekly goals, daily limits)" : ""}`);
  if (!x.rooms.length) out.push("  no deadline ahead");
  if (x.short) out.push(`  Doesn't fit in the plan: ${fmtH(x.short.hours)}`, ...list(x.short.tasks));
  if (x.free) out.push(`  With no task in the next 7 days: ${fmtH(x.free.hours)}: ${x.free.days.map((d) => `${day(d.date)} ${fmtH(d.hours)}`).join(", ")}`);
  const stale = staleTasks(live, log, versions, now.date);
  if (stale.length) out.push("", "Going stale (open tasks with no edit and no time logged):", ...stale.map((s) => `  ${live.work.find((w) => w.id === s.workId)?.name}: ${untouched(s)} [id ${s.workId}]`));
  out.push(...moreText(moreShown(moreInsights({ input, sched, log, range, now, x, versions }), now.date)));
  return out.join("\n");
}

// ───────────── writing ─────────────

function withInputs(file: PlanFile, now: Now, change: (d: PlanInput) => void, label: string): PlanFile {
  return { ...file, tree: H.commit(file.tree, editedPlan(file.tree, file.log, now.date, change), { now: now.ms, label }) };
}
const withLog = (file: PlanFile, entries: LogEntry[]): PlanFile => ({ ...file, log: [...file.log, ...entries] });

/** Adds a task from one line, as the app's Add a task reads it. */
export function addTask(file: PlanFile, line: string, now: Now): ToolResult {
  const input = livePlan(file, now);
  const c = parseCapture(line, now.date, input.work, { nowMinute: now.minute, plan: input });
  if (!c) return { text: `Couldn't read a task from "${line}".` };
  const parent = findParent(input.work, c.parentRef);
  let made = "";
  const next = withInputs(
    file,
    now,
    (d) => {
      const w = applyCapture(d, c, uid, PALETTE[d.work.filter((x) => !x.parent).length % PALETTE.length], PALETTE, { today: now.date, nowMinute: now.minute });
      made = w.id;
    },
    `Add ${c.name}`,
  );
  return { text: `Added "${c.name}": ${describeCapture(c, parent?.name)} [id ${made}]. Undo in the app takes it back.`, file: next };
}

/** Time spent on a task: a check-in, as ticking a block in Today. */
export function checkIn(file: PlanFile, row: TaskRow, hours: number, date: ISODate, at: string | undefined, outcome: "done" | "partial" | "skipped", sched: Schedule | null, now: Now): ToolResult {
  // a reminder is ticked, never planned: no time to log, no block to skip
  if (row.w.reminder) return outcome === "done" ? markDone(file, row, date, false) : { text: `Nothing was saved: ${row.w.name} is a reminder, with no time to log or skip. Tick it with shed_mark_done.` };
  // skipping a planned block: as in the app, its time goes to later and something else takes its place (core/skip.ts)
  const start = at ? toMinutes(at) : undefined;
  const block = outcome === "skipped" && start !== undefined ? blocksOf(sched, row.w.id, date).find((b) => b.start === start) : undefined;
  // no block there (the plan changed since the assistant read it): saying it was skipped would be false
  if (sched && outcome === "skipped" && start !== undefined && !block) {
    const listed = sched.days.find((d) => d.date === date)?.list?.filter((x) => sched.buckets[x.bucketIndex].id === row.w.id) ?? [];
    // a List day has blocks only at the times fixed in it
    if (!listed.some((x) => x.at === start)) {
      const starts = [...blocksOf(sched, row.w.id, date).map((b) => b.start), ...listed.flatMap((x) => x.at ?? [])].map(toClock);
      return { text: `Nothing was skipped: ${row.w.name} has no block at ${at} on ${day(date)}${starts.length ? `; it starts at ${starts.join(", ")}` : listed.length ? "; it's a List day, with no set time for it" : ", or at any other time that day"}.` };
    }
  }
  const input = H.headNode(file.tree).inputs;
  const skips = block ? skipEntries(input, row.w.id, date, [block]) : [];
  // a task at a set time can't go later: only logged, below
  if (block && skips.some((e) => e.kind === "checkin" && e.until)) {
    const next = skipChanges(input, row.w.id, date, [block], now.date) ? withInputs(file, now, (d) => skipBlock(d, sched, file.log, row.w.id, date, [block], now.date), `Skip ${row.w.name}`) : file;
    return { text: `Skipped ${row.w.name}, ${day(date)} at ${at}: it's planned for later, and something else goes there.`, file: withLog(next, skips) };
  }
  const e = entry({ kind: "checkin", workId: row.w.id, date, hours, block: at ?? "day", outcome });
  return { text: `Checked in ${fmtH(hours)} on ${row.w.name}, ${day(date)}${at ? ` at ${at}` : ""} (${outcome}).`, file: withLog(file, [e]) };
}

/** Marks a task finished (or not, with `undo`); a repeating reminder is ticked for that day, as in Today, and comes back on its next. */
export function markDone(file: PlanFile, row: TaskRow, date: ISODate, undo: boolean): ToolResult {
  if (row.w.reminder && row.w.repeat) {
    if (doneToday(row.w, date, viewLog(file.log)) !== undo) return { text: `${row.w.name} ${undo ? "wasn't" : "is already"} ticked on ${day(date)}.` };
    return { text: undo ? `${row.w.name} is no longer ticked on ${day(date)}.` : `Ticked ${row.w.name} for ${day(date)}. It repeats, so it comes back on its next day.`, file: withLog(file, toggleDoneToday(file.log, row.w, date)) };
  }
  if (viewLog(file.log).done.has(row.w.id) !== undo) return { text: `${row.w.name} ${undo ? "wasn't marked done" : "is already done"}.` };
  return { text: undo ? `${row.w.name} is open again.` : `Marked ${row.w.name} done (${day(date)}).`, file: withLog(file, toggleDone(file.log, row.w.id, date)) };
}

/** Fixes a block of a task at a day and time (or removes the day's fixed blocks with hours 0). */
export function fixTaskBlock(file: PlanFile, sched: Schedule, row: TaskRow, date: ISODate, start: string | undefined, hours: number, now: Now): ToolResult {
  if (hours <= 0) {
    const next = withInputs(file, now, (d) => unfixBlock(d, row.w.id, date, start, now.date), `Unfix ${row.w.name}`);
    return { text: `Removed ${row.w.name}'s fixed block${start ? ` at ${start}` : "s"} on ${day(date)}; it's planned freely there again.`, file: next };
  }
  if (!start) return { text: "Say when it starts (HH:MM) to fix a block." };
  const next = withInputs(file, now, (d) => fixBlock(d, sched, { workId: row.w.id, date, start, hours }, now.date), `Fix ${row.w.name}`);
  return { text: `Fixed ${fmtH(hours)} of ${row.w.name} on ${day(date)}${start ? ` at ${start}` : ""}. A fixed block wins over the plan (and over waiting for other tasks).`, file: next };
}

/** A change to the calendar in the Schedule command box's words ("cancel IRM Dec 15", "no class Dec 8"). */
export function scheduleCommand(file: PlanFile, text: string, now: Now): ToolResult {
  const input = livePlan(file, now);
  const r = parseScheduleCommand(text, input, now.date);
  if (!r.ok) return { text: r.error };
  if (!r.edits.length) return { text: "Nothing to change." };
  const said = r.edits.map((e) => describeEdit(input, e));
  const next = withInputs(file, now, (d) => r.edits.forEach((e) => applyEdit(d, e, uid)), text);
  return { text: `Done: ${said.join("; ")}. Undo in the app takes it back.`, file: next };
}

/**
 * Days as List days (hours and an order), as Timeline days (clock times), or as their routine or the plan has them.
 * `hours`: a List day's; today's are from now on, as the app asks for them. `onTimer`: hours the timer has not logged yet.
 */
export function setDays(file: PlanFile, input: PlanInput, sched: Schedule, log: LogEntry[], from: ISODate, to: ISODate, kind: DayKind | "usual", hours: number | undefined, now: Now, onTimer = 0): ToolResult {
  const dates: ISODate[] = [];
  for (let d = from; d <= to && dates.length < 366; d = addDays(d, 1)) dates.push(d);
  const outside = dates.filter((d) => !sched.days.some((x) => x.date === d));
  if (!dates.length) return { text: `Nothing was changed: ${from} is after ${to}.` };
  if (outside.length) return { text: `Nothing was changed: ${day(outside[0])} isn't a day of the plan (it runs ${sched.days[0]?.date} to ${sched.days.at(-1)?.date}).` };
  if (dates[0] < now.date) return { text: "Nothing was changed: a day that is over can't be switched." };
  if (hours !== undefined && kind !== "list") return { text: "Nothing was changed: only a List day has hours to say. A Timeline day follows its work time (shed_schedule changes it)." };
  const which = dates.length === 1 ? day(from) : `${day(from)} to ${day(to)}`;
  let next: PlanFile | undefined;
  const p = { inputs: input, sched, log, today: now.date, now: now.minute, onTimer, resolve: () => {}, update: (m: (d: PlanInput) => unknown) => void (next = withInputs(file, now, (d) => void m(d), `${which}: ${kind === "list" ? `List day${dates.length > 1 ? "s" : ""}${hours === undefined ? "" : `, ${fmtH(hours)}`}` : kind === "timeline" ? "with clock times" : "as usual"}`)) };
  if (kind === "timeline") makeTimelineDays(p, dates);
  else if (kind === "usual") daysAsUsual(p, dates);
  else if (hours !== undefined) giveDayHours(p, dates, hours);
  else {
    const others = dates.filter((d) => !isListDay(input, d));
    // today gets what is left of it from now
    if (others.length === 1 && others[0] === now.date) giveDayHours(p, others, hoursToOffer(p, now.date));
    else if (others.length) p.update((d) => (setDayKind(d, others, "list", () => undefined, uid), others.includes(now.date) && (d.replanFrom = now.date)));
  }
  if (!next) return { text: `Nothing to change: ${which} ${dates.length === 1 ? "is" : "are"} ${kind === "list" ? "a List day already; say the hours to change them" : kind === "timeline" ? "with clock times already" : "as usual already"}.` };
  const inputs = H.headNode(next.tree).inputs;
  const is = kindOn(inputs, from);
  const list = is.kind === "list" ? `${dates.length === 1 ? "a List day" : "List days"}${is.hours !== undefined ? `, ${fmtH(is.hours)}${dates.length > 1 ? " each" : ""}${from === now.date && hours !== undefined && is.hours - hours > 0.01 ? ` with the ${fmtLogged(is.hours - hours)} done already` : ""}` : ", with the hours their week gives"}` : `${dates.length === 1 ? "a Timeline day" : "Timeline days"}, planned at clock times`;
  return { text: `${which}: ${list}. Undo in the app takes it back.`, file: next };
}

/** Takes back the last change to the plan's setup (not check-ins), like Undo in the app. */
export function undo(file: PlanFile): ToolResult {
  const t = H.undo(file.tree);
  if (t === file.tree) return { text: "Nothing to undo." };
  return { text: `Undone: ${file.tree.nodes[file.tree.head].label ?? "the last change"}. Redo in the app brings it back.`, file: { ...file, tree: t } };
}
