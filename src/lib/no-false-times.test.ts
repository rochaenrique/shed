import { expect, it } from "vitest";
import { acceptEntry } from "@/core/accept";
import { freeTime } from "@/core/free-time";
import { emptyPlan } from "@/core/examples";
import { landing } from "@/core/landing";
import { entry, type LogEntry } from "@/core/log";
import { planToText } from "@/core/plan-text";
import { schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { createNodeSolver } from "@/core/solver-node";
import { planToIcs } from "@/core/ics";
import { marksOf } from "@/core/block-marks";
import { taskRows } from "@/core/task-rows";
import { nextBlock, peekData, trayText, listStatus } from "@/lib/desktop-status";
import { days, explain, searchTasks, today } from "@/logic/assistant";
import { dayDetail } from "@/logic/day-detail";
import { nextBlockLabel, shortBlockLabel } from "@/logic/labels";
import { blocksFrom } from "@/logic/task-facts";
import { endedUp, endedUpAt } from "@/logic/task-details";
import { nextText } from "@/logic/task-list";
import { timelineDay } from "@/logic/timeline";
import { dayAgenda } from "@/logic/today-rows";
import { weekBlocks, weekDays, weekLists } from "@/logic/week";

const D = "2026-12-07"; // Monday
const w = (id: string, hours: number, extra: Partial<Work> = {}): Work => ({ id, name: id.toUpperCase(), color: "#ffffff", demand: { kind: "fixed", hours }, ...extra });

/** Everything the app says of a plan of List days, as text. */
async function saysOf(change: (p: PlanInput) => void = () => {}, log: LogEntry[] = [], first = 0): Promise<string> {
  const p = emptyPlan(D);
  p.horizon.end = "2026-12-20";
  p.capacity.weekday = [4, 4, 4, 4, 4, 0, 0];
  p.dayKind = "list";
  p.work = [w("essay", 6, { deadline: "2026-12-10" }), w("slides", 3, { after: ["essay"], when: "morning" }), w("read", 12), w("walk", 1, { repeat: { every: 7 } })];
  change(p);
  const minute = 16 * 60 + 5;
  const s = await schedule(p, createNodeSolver(), log, { now: { date: D, minute } });
  expect(s.days.every((d) => d.list && d.windows.length === 0)).toBe(true);
  expect(s.days[0].list!.length).toBeGreaterThan(0);
  const all = [...log, acceptEntry(s, D)];
  const rows = taskRows(p, s, all, D, { minute });
  const blocks = p.work.flatMap((x) => blocksFrom(s, p.work, x.id, D));
  const now = { date: D, minute, ms: 0 };
  return JSON.stringify([
    planToText(p).split("# work")[1],
    planToIcs(p, s, all, { from: D, to: "2026-12-20", events: false, blocks: true, alarmMinutes: null, markers: false }).replace(/^(DTSTAMP|UID).*$/gm, ""),
    today(p, s, all, D, now).replace("now 16:05", ""),
    days(s, D, 14),
    explain(s),
    searchTasks(p, s, all, "", D),
    p.work.map((x) => landing(p, s, x.id, D, minute)),
    rows.map((r) => r.next && nextText(r.next, D)),
    blocks.map((b) => [nextBlockLabel([b], D), shortBlockLabel(b, D)]),
    endedUp(blocks).map((x) => endedUpAt(x, D)),
    weekBlocks(s, all, D).map((b) => b.about),
    weekDays(p, s, D),
    [...weekLists(p, s, all, D)],
    dayDetail(p, s, D, all)!.rows,
    s.days.map((_, i) => timelineDay(s, i, []).about),
    trayText(nextBlock(p, s, all, D, minute), listStatus(p, s, all, D, minute)),
    peekData(p, s, all, D, minute).rest,
    dayAgenda(p, s, all, D, minute, D).rows,
    marksOf(p, s, { kind: "task", id: "essay" }).blocks.filter((b) => !b.list),
    all.flatMap((e) => (e.kind === "accept" ? e.alloc.filter((a) => a.start) : [])),
    freeTime(p, s, new Map(), { date: D, minute }).today,
    first,
  ]);
}
const clocks = (t: string) => [...new Set(t.match(/\d{1,2}:\d{2}|T\d{6}/g) ?? [])].sort();

it("no view, text, export or tool says a clock time of a List day", async () => {
  expect(clocks(await saysOf())).toEqual([]);
  // with time logged from the timer, too
  expect(clocks(await saysOf(() => {}, [entry({ kind: "checkin", workId: "essay", date: D, hours: 1, block: "s:1", free: true, outcome: "partial" })]))).toEqual([]);
});

it("only an event's time and one you set are said", async () => {
  const said = await saysOf((p) => {
    p.events = [{ id: "e", title: "Cookout", category: "", date: D, start: "19:00", end: "22:00" }];
    p.locks = [{ workId: "read", date: D, hours: 1, start: "17:30" }];
  });
  // the task's own end, 18:30, is of the time you set
  expect(clocks(said).filter((c) => !c.startsWith("T"))).toEqual(["17:30", "18:30", "19:00", "22:00"]);
});
