import { weekStart } from "@/core/dates";
import { classWeeksExample, holidayExample } from "@/core/examples";
import { freeCheck } from "@/core/free-check";
import { createTree } from "@/core/history";
import { exportPlanJSON, importPlanJSON, type PlanFile } from "@/core/plan-file";
import type { ReplanRequest } from "@/core/replan";
import { fmtH, fmtLogged, schedule, type Schedule } from "@/core/schedule";
import { createNodeSolver } from "@/core/solver-node";
import { archiveList } from "@/logic/archive";
import { blockActions } from "@/logic/blocks";
import { changeBlockTime, clockNow, longerBy, type BlockTime } from "@/logic/block-time";
import { branchNames, branchRows } from "@/logic/branches";
import { calendarBase, calendarSpan, calendarWeeks } from "@/logic/calendar";
import { catchUp } from "@/logic/catch-up";
import { VIEWS, type SetViewId } from "@/logic/dock";
import type { Clock, SessionHost } from "@/logic/host";
import { reviewInsights } from "@/logic/insights";
import { keyActionsShown } from "@/logic/keys-view";
import { keymapNow } from "@/logic/keymap";
import { nextBlocksOf, outlineOf, outlineRow } from "@/logic/outline";
import { headText, listView } from "@/logic/list-day";
import { noteBlock } from "@/logic/marks";
import { planText } from "@/logic/plan-as-text";
import { endChoices } from "@/logic/plan-end";
import { travelRows } from "@/logic/places";
import { blockToStart } from "@/logic/pomodoro-view";
import type { AskFor } from "@/logic/questions";
import { reviewLists } from "@/logic/review";
import { routineRows } from "@/logic/routines";
import { carryOut, type Screen } from "@/logic/run-command";
import { selectTask } from "@/logic/selection";
import { createSession, type SessionView } from "@/logic/session";
import { changeRows, eventRows, holidayRows, markerRows } from "@/logic/setup-lists";
import { planStatus } from "@/logic/status";
import { taskDetails } from "@/logic/task-details";
import { onTimer, timerRun, timerText, timerView } from "@/logic/timer";
import { rangePanel } from "@/logic/time-range-panel";
import { deadlinesOf, finishesOf } from "@/logic/timeline";
import { dayAgenda, progressText, rowToFocus, type SessionRow } from "@/logic/today-rows";
import { showMode, showing } from "@/logic/views";
import { weekBlocks, weekDays } from "@/logic/week";
import { repeatingEvents, routineDay } from "@/logic/weekly-routine";
import { graphOf } from "@/logic/work-graph";

/**
 * The app with no UI (docs/app-layer-plan.md, step 6): opens an example plan, goes through a morning by commands and
 * reads what every view shows. `npm run day` does it in plain Node; logic/a-day.test.ts says what has to come out.
 * It runs on Wednesday 9 Dec 2026, 10:05: whoever calls it sets the clock (`DAY_AT`).
 */
export const DAY_AT = "2026-12-09T10:05:00";

const clock: Clock = {
  after: (ms, f) => ((h) => () => clearTimeout(h))(setTimeout(f, ms)),
  every: (ms, f) => ((h) => () => clearInterval(h))(setInterval(f, ms)),
  idle: (f) => clock.after(0, () => f(() => true)),
};

/** What a session needs, in Node: a plan kept as text, the solver in this process. */
function nodeHost(file: { text: string }): SessionHost {
  const solver = createNodeSolver();
  const plan = (r: ReplanRequest) => schedule(r.inputs, solver, r.log, { now: r.now, ...(r.solve && { solve: r.solve }), ...(r.coarse && { coarse: r.coarse }) });
  return {
    storage: async () => ({
      kind: "file",
      load: async () => importPlanJSON(file.text),
      save: async (f: PlanFile) => ((file.text = exportPlanJSON(f)), null),
      watch: async () => () => {},
    }),
    engine: { cached: () => undefined, run: plan, dispose() {}, takeProf: () => ({}) },
    freeChecker: () => ({ run: ({ req, plan: p, today, asks }) => freeCheck(req.inputs, solver, req.log, p, today, asks, { now: req.now, ...(req.coarse && { coarse: req.coarse }) }), dispose() {} }),
    clock,
    saver(save, settle) {
      let waiting: PlanFile | null = null;
      return {
        change: (f) => void (waiting = f),
        stop() {
          settle();
          if (waiting) void save(waiting);
        },
      };
    },
    solve: () => undefined,
  };
}

type Shown = { v: SessionView & { inputs: NonNullable<SessionView["inputs"]>; tree: NonNullable<SessionView["tree"]>; sched: Schedule }; today: string; minute: number };
const agenda = ({ v, today, minute }: Shown) => dayAgenda(v.inputs, v.sched, v.log, today, minute, today);
const listOf = ({ v, today, minute }: Shown) => listView(v.inputs, v.sched, v.log, today, minute, "best", onTimer(timerRun(), v.log, today, Date.now()));
const sessionsOf = (s: Shown) => agenda(s).rows.filter((r): r is SessionRow => r.kind === "session");

/** What each view shows, in a line. A new view needs one here, or the types don't pass. */
const READS: Record<SetViewId, (s: Shown) => string> = {
  today(s) {
    const list = listOf(s);
    if (list) return `${headText(list)}; ${list.rows.map((t) => `${t.label} ${fmtLogged(t.left)}`).join(", ")}`;
    const { o, rows, progress } = agenda(s);
    const late = catchUp(s.v.inputs, s.v.sched, s.v.log, o.rows, s.today, s.minute);
    return `${rows.length} rows, ${fmtH(o.planned)} planned, ${fmtH(o.done)} done; ${late.overdue.length} overdue; ${[...progress.values()].map((t) => `${t.name} ${progressText(t)}`).join("; ")}`;
  },
  focus(s) {
    const r = rowToFocus(sessionsOf(s), s.minute);
    return r ? s.v.sched.buckets[r.bucketIndex].label : "nothing left to do";
  },
  pomodoro({ v, today, minute }) {
    const b = blockToStart(v.inputs, v.sched, v.log, today, minute);
    return b ? `${b.when}: ${b.fill.minutes} minutes` : "no block";
  },
  selection({ v, today, minute }) {
    const t = taskDetails(v.inputs, v.sched, v.log, v.inputs.work[0].id, today, minute);
    return `${t.name}: ${t.facts.map((f) => ("text" in f ? `${f.label} ${f.text}` : f.label)).join("; ")}`;
  },
  range({ v, today }) {
    const p = rangePanel(v.inputs, v.sched, v.log, { id: "r", date: today, start: 14 * 60, end: 18 * 60 });
    return `${p.freeMin} minutes free, ${p.shown.size} tasks here, ${p.ranked.size} others`;
  },
  tasks({ v, today }) {
    const o = outlineOf(v.inputs.work, v.sched.buckets, v.sched, v.log);
    const next = nextBlocksOf(v.sched, v.inputs.work, today);
    const rows = o.ordered.map((w) => outlineRow(o, w, next));
    return `${rows.length} rows, ${o.doneRows.size} done; ${next.size} with a next block`;
  },
  week({ v, today }) {
    const monday = weekStart(today);
    return `${weekDays(v.inputs, v.sched, monday).length} days, ${weekBlocks(v.sched, v.log, monday).length} blocks`;
  },
  timeline: ({ v }) => `${[...deadlinesOf(v.inputs)].length} deadlines, ${[...finishesOf(v.sched)].length} finishes`,
  graph({ v }) {
    const g = graphOf(v.inputs.work, v.sched, new Set(), true);
    return `${g.nodes.length} tasks, ${g.edges.length} links`;
  },
  routine({ v }) {
    const events = repeatingEvents(v.inputs);
    return `${events.length} events; ${[0, 1, 2, 3, 4, 5, 6].map((d) => Object.keys(routineDay(v.inputs, events, d)).length > 0).filter(Boolean).length} days`;
  },
  calendar({ v, today }) {
    const days = calendarWeeks(v.inputs, [weekStart(today)], calendarBase(v.inputs, undefined, today, ...calendarSpan(v.inputs)))[0];
    return days.map((d) => `${d.date} ${d.occurrences.length}`).join(", ");
  },
  events: ({ v }) => `${eventRows("", v.inputs).length} events`,
  markers: ({ v }) => `${markerRows("", v.inputs).length} markers, ${changeRows("", v.inputs).length} changes, ${holidayRows("", v.inputs).length} days off`,
  routines: ({ v }) => `${routineRows(v.inputs).length} routines`,
  text: ({ v }) => `${planText(v.inputs).split("\n").length} lines`,
  places: ({ v }) => `${(v.inputs.places ?? []).length} places, ${travelRows(v.inputs).length} ways between them`,
  "plan-settings": ({ v, today }) => `ends ${v.inputs.horizon.end}, ${Object.values(endChoices(v.inputs, v.inputs.horizon.end, today)).length} things to say of it`,
  review({ v, today, minute }) {
    const range = { from: weekStart(today), to: today };
    const x = reviewInsights({ inputs: v.inputs, sched: v.sched, free: v.free, log: v.log, tree: v.tree, range, together: false, today, minute });
    const r = reviewLists(v.inputs, v.sched, v.log, range, today, false);
    return `${fmtH(x.where.logged)} logged, ${fmtH(r.total.planned)} planned, ${x.rooms.length} deadlines ahead`;
  },
  archived: ({ v, today }) => archiveList(v.allInputs!, v.log, today).empty,
  branches: ({ v }) => branchRows(v.tree, branchNames(v.tree.branches), v.inputs).map((b) => b.name).join(", "),
  keys: () => `${keyActionsShown(keymapNow(), "all", "", false).length} actions with keys`,
};

export interface DayReport {
  /** what was done, and what changed */
  steps: string[];
  views: Record<SetViewId, string>;
  /** the plan and log as the session ended with them, and as they were saved */
  ended: PlanFile;
  saved: PlanFile;
}

/** What is done: a command, or some minutes that go by ("+25m"). */
const TIMELINE = ["view-plan", "block-done", "block-longer", "block-skip", "task-add-part", "undo-plan", "redo-plan", "task-done", "far-days-off", "replan", "view-review"];
/** The same morning as a List day: switched, worked through with the timer, and back to clock times. */
const LIST = ["day-list", "timer-start", "+25m", "timer-2", "+20m", "timer-unsure", "+5m", "timer-stop", "timer-log", "day-keep-on", "day-timeline", "day-usual", "day-list", "view-review"];

/** `later` moves the clock on (whoever calls it has set it). */
export async function aDay(kind: "timeline" | "list" = "timeline", later: (minutes: number) => void = () => {}): Promise<DayReport> {
  const file = { text: exportPlanJSON({ tree: createTree(kind === "list" ? { ...holidayExample("2026-12-07"), dayKind: undefined } : classWeeksExample("2026-12-07")), log: [] }) };
  const session = createSession(nodeHost(file));
  const steps: string[] = [];
  const stop = session.start();

  /** The plan, once nothing is being worked out. */
  const settled = async (): Promise<Shown> => {
    for (;;) {
      await new Promise((r) => setTimeout(r, 200));
      const v = session.view();
      if (v.solveError) throw new Error(v.solveError);
      const { date: today, minute } = clockNow();
      if (v.inputs && v.tree && v.sched && !v.solving && !v.refining && v.free.fresh) return { v: v as Shown["v"], today, minute };
    }
  };

  // a screen that only notes what it's asked, and a UI that answers every question with its first choice
  const screen = new Proxy({} as Screen, { get: (_, name: string) => () => (steps.push(`  asks the screen: ${name}`), false) });
  // (the timeline's morning cancels every question, the list's takes what is offered)
  const ask: AskFor = async (o) => (kind === "list" ? (steps.push(`  asks: ${o.title} ${o.fields.map((f) => f.value).join(", ")}`), o.fields.map((f) => f.value)) : null);
  let s = await settled();
  const run = async (id: string) => {
    const { inputs, sched, log, tree } = s.v;
    const { update, record, resolve, undo, redo } = session;
    const name = (w: string) => sched.buckets.find((b) => b.id === w)?.label ?? w;
    const change: BlockTime["change"] = (w, from, to) => changeBlockTime(() => ({ inputs, sched, log, update, resolve, name, note: (n) => steps.push(`  ${n.text}`) }), w, from, to);
    const blockTime: BlockTime = { change, by: (w, from, m) => change(w, from, longerBy(from, m)), open() {}, say: (t) => void steps.push(`  ${t}`) };
    // the block on now or next, picked as a click on it does
    const row = rowToFocus(sessionsOf(s), s.minute);
    const list = listOf(s);
    if (!row && list?.rows.length) selectTask(list.rows[0].workId);
    if (row) {
      selectTask(row.workId);
      noteBlock({ workId: row.workId, date: s.today, start: row.start, end: row.end }, true);
    }
    steps.push(`${id}${id.startsWith("block-") && row ? ` (${name(row.workId)} ${row.start}–${row.end})` : ""}`);
    carryOut(id, { planId: tree.planId, inputs, sched, log, update, record, resolve, undo, redo, editing: row?.workId ?? list?.rows[0]?.workId ?? null, blockTime, blockActions: (w, b) => blockActions({ inputs, sched, log, record, update, resolve, name, time: blockTime, ask }, w, b), ask, screen });
    s = await settled();
    steps.push(`  ${s.v.fullLog.length} log entries, ${Object.keys(s.v.tree.nodes).length} versions, ${fmtH(s.v.sched.buckets.reduce((h, b) => h + b.allocated, 0))} planned`);
    const now = listOf(s);
    if (now) steps.push(`  the list: ${headText(now)}: ${now.rows.map((t) => `${t.label} ${fmtLogged(t.left)}`).join(", ") || "nothing left"}`);
  };

  for (const id of kind === "list" ? LIST : TIMELINE) {
    if (!id.startsWith("+")) await run(id);
    else {
      later(Number(id.slice(1, -1)));
      s = await settled();
      steps.push(`${id}: ${timerText(timerView(timerRun(), s.v.log, Date.now())!)}`);
    }
  }
  steps.push(`showing: ${showing().join(", ")}`);
  showMode("today");

  const views = Object.fromEntries(VIEWS.map((v) => [v.id, READS[v.id](s)])) as DayReport["views"];
  const status = planStatus(s.v.inputs, s.v.sched, s.v.log, null, s.today, s.minute);
  steps.push(`the status bar: ${status.issues} to look at, ${status.overdue} overdue`);
  const ended = session.current()!;
  stop();
  // it's saved on leaving, a moment later
  await new Promise((r) => setTimeout(r, 50));
  return { steps, views, ended, saved: importPlanJSON(file.text) };
}
