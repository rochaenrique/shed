/**
 * The MCP server's tools (server.ts serves them over stdio).
 *
 * Every call reads the plan fresh; a write reads it again right before
 * saving and applies the change to that copy, so an edit made in the app
 * meanwhile isn't lost.
 */
import { McpServer, type CallToolResult, type ToolAnnotations } from "@modelcontextprotocol/server";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { todayISO, type ISODate } from "../core/dates";
import type { PlanFile } from "../core/plan-file";
import { presetRange, REVIEW_PRESETS, type ReviewPreset } from "../core/review";
import { createNodeSolver } from "../core/solver-node";
import { createGate, mayChange, refusal } from "./gate";
import { readCurrentPlan, readTimer, writePlan, writeTimer } from "./plan-files";
import * as T from "./tools";

const solver = createNodeSolver();
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

function now(): T.Now {
  const t = new Date();
  return { date: todayISO(), minute: t.getHours() * 60 + t.getMinutes(), ms: t.getTime() };
}

const text = (t: string, isError = false): CallToolResult => ({ content: [{ type: "text" as const, text: t }], ...(isError && { isError }) });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD; default today");
const clock = z.string().regex(/^\d{1,2}:\d{2}$/).describe("HH:MM");

/** Reads, solves, runs `fn`; saves what it returns (onto a fresh read of the file). */
async function run(fn: (ctx: { file: PlanFile; n: T.Now } & Awaited<ReturnType<typeof T.solve>>) => T.ToolResult | Promise<T.ToolResult>, opts: { solve?: boolean } = {}) {
  try {
    const n = now();
    const { file } = readCurrentPlan();
    const solved = opts.solve === false ? ({ input: undefined, log: undefined, sched: undefined } as never) : await T.solve(file, n, solver);
    const r = await fn({ file, n, ...solved });
    // the last word before anything is saved, whatever the tool said it was: read only may have been turned on meanwhile
    const no = (r.file || r.timer) && mayChange();
    if (no) return refusal(no);
    if (r.file) {
      // the app may have saved since this read: keep its version, add only what this call did
      const fresh = readCurrentPlan();
      const added = r.file.log.slice(file.log.length);
      const tree = r.file.tree === file.tree ? fresh.file.tree : fresh.file.tree.head === file.tree.head ? r.file.tree : null;
      if (!tree) return text("The plan changed in the app while this ran; nothing was saved. Try again.", true);
      writePlan(fresh.path, { tree, log: [...fresh.file.log, ...added] });
    }
    // after the log it goes with: the app then never shows the timer settled and its time nowhere
    if (r.timer) writeTimer(r.timer);
    return text(r.text);
  } catch (e) {
    return text((e as Error).message, true);
  }
}

/** The server with its tools. A tool not marked read-only asks you first (gate.ts), a new one too, without having to say so. */
export function build() {
  const server = new McpServer({ name: "shed", version }, { capabilities: { tools: {} } });
  const read = { readOnlyHint: true, openWorldHint: false } as const;
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
  const gated = createGate(server);
  const tool = <S extends z.ZodObject>(name: string, config: { title: string; description: string; inputSchema: S; annotations: ToolAnnotations }, handler: (args: z.infer<S>) => Promise<CallToolResult>) => {
    const h = config.annotations.readOnlyHint === true ? handler : gated(name, config.title, handler);
    const inputSchema: z.ZodObject = config.inputSchema;
    server.registerTool(name, { ...config, inputSchema }, (args, ctx) => h(args as z.infer<S>, ctx));
  };

  tool(
    "shed_today",
    { title: "A day in shed", description: "The day as shed's Today shows it: events, planned blocks (with task ids and check-ins), reminders due, progress, how far each block takes its task in percent, how far behind, and the timer when it's on. Default today.", inputSchema: z.object({ date: date.optional() }), annotations: read },
    ({ date: d }) => run(({ file, input, log, sched, n }) => {
        const timer = (d ?? n.date) === n.date ? T.timerNow({ file, input, log, sched }, readTimer()) : "";
        return { text: [T.today(input, sched, log, d ?? n.date, n), ...(timer && timer !== "The timer isn't on." ? [timer] : [])].join("\n") };
      }),
  );
  tool(
    "shed_days",
    { title: "Planned days", description: "Hours planned of each day's work time, with the blocks at clock times, for a run of days (default: 7 from today).", inputSchema: z.object({ from: date.optional(), days: z.number().int().min(1).max(31).optional() }), annotations: read },
    ({ from, days }) => run(({ sched, n }) => ({ text: T.days(sched, (from as ISODate | undefined) ?? n.date, days ?? 7) })),
  );
  tool(
    "shed_explain",
    { title: "Why the plan is as it is", description: "What doesn't fit (and suggested fixes), warnings (tasks fixed before what they wait for, routines that overlap, …) and how the planner decided.", inputSchema: z.object({}), annotations: read },
    () => run(({ sched }) => ({ text: T.explain(sched) })),
  );
  tool(
    "shed_search_tasks",
    {
      title: "Search tasks",
      description:
        `Tasks matching a search in shed's query language: words (any order, close spellings count), "exact text", #Project, overdue, today / tomorrow / mon / dec 9 / this week / next 7 days (due or planned then), due <when>, planned <when>, by <when>, open, done, inbox, backlog, dropped, short, essential, repeat, reminder, <1h / >=2h (hours left), -word to leave out. Lists each with what's left, deadline, next block and id.`,
      inputSchema: z.object({ query: z.string(), limit: z.number().int().min(1).max(200).optional() }),
      annotations: read,
    },
    ({ query, limit }) => run(({ input, log, sched, n }) => ({ text: T.searchTasks(input, sched, log, query, n.date, limit, n.minute) })),
  );
  tool(
    "shed_insights",
    {
      title: "Where the time went",
      description:
        "What Review says about a range of dates: a short summary; hours logged by project, by day and in events; how much of the accepted plan was kept (as planned, at another time, skipped, not checked in) and how much re-plans moved; where the hours ahead go (from the hours set, through events, fixed blocks and deadlines, to what has nothing planned, with the full days and the bottleneck); how much time can be taken off today, tomorrow, at the weekend and before each deadline ahead, with everything still done in time; how much more there would be if repeating events were shorter or skipped. Give a `range` (default this-week) or `from` and `to`. `together`: count repeating tasks' hours in their projects. Then: hours with nothing planned by week and part of the day; when work happens and late days; what tasks wait for and what keeps moving; open tasks going stale (untouched for 15 days); where more time could come from; how often each repeating event happened as set; what gets skipped, by project, length, time and weekday; what finished tasks took against their estimate and when each project would be done at the pace of the last two weeks.",
      inputSchema: z.object({ range: z.enum(REVIEW_PRESETS.map((p) => p.key) as [ReviewPreset, ...ReviewPreset[]]).optional(), from: date.optional(), to: date.optional(), together: z.boolean().optional() }),
      annotations: read,
    },
    ({ range, from, to, together }) =>
      run(async ({ file, input, log, sched, n }) => {
        const r = from || to ? { from: from ?? to!, to: to ?? n.date } : presetRange(range ?? "this-week", n.date, input.horizon);
        if (r.from > r.to) return { text: `${r.from} is after ${r.to}.` };
        return { text: T.insights(file, input, sched, log, r, n, together, await T.checkFree(file, input, sched, log, n, solver)) };
      }),
  );
  tool(
    "shed_add_task",
    {
      title: "Add a task",
      description:
        'Adds a task from one line, read like the app\'s Add a task: "Call the bank 30m due Fri", "Outline 1h before Essay #SO !", "Change aligners every 10 days reminder", "Gym 1h every mon, thu at 18:00". Undo in the app takes it back.',
      inputSchema: z.object({ text: z.string().min(1) }),
      annotations: write,
    },
    ({ text: line }) => run(({ file, n }) => T.addTask(file, line, n), { solve: false }),
  );
  tool(
    "shed_check_in",
    {
      title: "Check in time on a task",
      description: "Records time spent on a task, as ticking a block in Today. `task`: its id, name, or words that find exactly one. `at`: the planned block's start (HH:MM) to check that block in; without it, it's the day's total for the task. Outcome skipped with `at`: not now, the block's time goes to later and something else is planned there; there must be a block of the task at that time. Reminders have no time: tick them with shed_mark_done.",
      inputSchema: z.object({ task: z.string(), hours: z.number().min(0).max(24), date: date.optional(), at: clock.optional(), outcome: z.enum(["done", "partial", "skipped"]).optional() }),
      annotations: write,
    },
    ({ task, hours, date: d, at, outcome }) =>
      run(({ file, input, log, sched, n }) => {
        const f = T.findTask(input, sched, log, task, n.date);
        if ("error" in f) return { text: f.error };
        return T.checkIn(file, f.row, hours, d ?? n.date, at?.padStart(5, "0"), outcome ?? (hours > 0 ? "done" : "skipped"), sched, n);
      }),
  );
  tool(
    "shed_mark_done",
    { title: "Mark a task done", description: "Marks a task finished whatever its estimate said (undo: open it again). A repeating reminder is ticked for `date` only, and comes back on its next day.", inputSchema: z.object({ task: z.string(), date: date.optional(), undo: z.boolean().optional() }), annotations: write },
    ({ task, date: d, undo }) =>
      run(({ file, input, log, sched, n }) => {
        const f = T.findTask(input, sched, log, task, n.date);
        if ("error" in f) return { text: f.error };
        return T.markDone(file, f.row, d ?? n.date, !!undo);
      }),
  );
  tool(
    "shed_fix_block",
    {
      title: "Fix a block of a task",
      description: "Puts a block of a task at a day and time, fixed (the plan works around it). hours 0 removes that day's fixed blocks of the task (or only the one at `start`). Undo in the app takes it back.",
      inputSchema: z.object({ task: z.string(), date, start: clock.optional(), hours: z.number().min(0).max(12) }),
      annotations: write,
    },
    ({ task, date: d, start, hours }) =>
      run(({ file, input, log, sched, n }) => {
        const f = T.findTask(input, sched, log, task, n.date);
        if ("error" in f) return { text: f.error };
        return T.fixTaskBlock(file, sched, f.row, d, start?.padStart(5, "0"), hours, n);
      }),
  );
  tool(
    "shed_schedule",
    {
      title: "Change the calendar",
      description:
        'A change to events and work time in the words of the app\'s Schedule command box: "cancel IRM Dec 15", "no class Dec 8", "IRM Dec 15 10:00-12:00" (that day only), "away Dec 24 - Dec 26", "only 2h30 Fri", "Dec 12 19:00-23:00 Dinner", "marker Jan 20 SO final". Several with ";". Undo in the app takes it back.',
      inputSchema: z.object({ command: z.string().min(1) }),
      annotations: write,
    },
    ({ command }) => run(({ file, n }) => T.scheduleCommand(file, command, n), { solve: false }),
  );
  tool(
    "shed_set_day",
    {
      title: "Switch a day between List and Timeline",
      description:
        "kind list: the day is about how many hours, and an order, with no clock times; timeline: planned at clock times; usual: as its routine or the plan has it. `hours` (list only): how long to work that day; for today, how much more from now. Without it a List day has the hours its week gives. `to`: every day from `date` to it. Undo in the app takes it back.",
      inputSchema: z.object({ date, to: date.optional(), kind: z.enum(["list", "timeline", "usual"]), hours: z.number().min(0).max(24).optional() }),
      annotations: write,
    },
    ({ date: d, to, kind, hours }) => run(({ file, input, log, sched, n }) => T.setDays(file, input, sched, log, d, to ?? d, kind, hours, n, T.timerHours({ log }, readTimer(), n.date))),
  );
  tool(
    "shed_timer",
    { title: "The timer", description: "What the timer or a pomodoro is on now, since when, and what isn't logged yet. Works with the app closed.", inputSchema: z.object({}), annotations: read },
    () => run(({ file, input, log, sched }) => ({ text: T.timerNow({ file, input, log, sched }, readTimer()) })),
  );
  tool(
    "shed_timer_set",
    {
      title: "Use the timer",
      description:
        "start: time goes to `task` from now on (switching to it when the timer is on already; without `task`, to a task said later). `pomodoro`: with focus and rests, also on a Timeline day, where the plain timer is off by default. add: one more task at the same time. pause, resume. stop: turns it off and logs the time, once, on the tasks it was on. discard: off, nothing logged. The app shows the same timer.",
      inputSchema: z.object({ action: z.enum(T.TIMER_ACTIONS), task: z.string().optional(), pomodoro: z.boolean().optional() }),
      annotations: write,
    },
    ({ action, task, pomodoro }) =>
      run(({ file, input, log, sched, n }) => {
        const f = task && (action === "start" || action === "add") ? T.findTask(input, sched, log, task, n.date) : null;
        if (f && "error" in f) return { text: f.error };
        return T.timerDo({ file, input, log, sched }, readTimer(), action, f?.row ?? null, pomodoro);
      }),
  );
  tool(
    "shed_undo",
    { title: "Undo the last plan change", description: "Takes back the last change to the plan's setup, like Undo in the app (check-ins and done marks are not undone this way).", inputSchema: z.object({}), annotations: write },
    () => run(({ file }) => T.undo(file), { solve: false }),
  );
  return server;
}
