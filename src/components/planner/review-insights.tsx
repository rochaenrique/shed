"use client";

import { Check, ChevronRight, Copy } from "lucide-react";
import { Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatShort, WEEKDAY_SHORT, weekdayIndex, weekStart, type ISODate } from "@/core/dates";
import { ancestry, type VersionTree } from "@/core/history";
import { STAGE_NAMES, STAGE_STEPS, STEP_KEYS, STEP_NAMES, type StagePeriod, type StepKey } from "@/core/capacity-stages";
import { withTime } from "@/core/due-time";
import { insights, keptTasks, percent, roomId, roomWhen, summaryText, type Insights, type KeptDay, type KeptKind, type OffRow, type TaskHours, type WherePeriod } from "@/core/insights";
import type { LogEntry } from "@/core/log";
import type { ReviewRange } from "@/core/review";
import { fmtH, type Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { toggleReviewTogether } from "@/logic/review-together";
import { Asleep } from "./selection-slot";
import { TaskName, type TaskInfo } from "./task-name";
import type { FreeAnswer } from "@/logic/free-check";
import { useNow, useToday } from "./use-now";

/**
 * Review as insight (core/insights.ts, DESIGN §8.5): the summary, where the time went, how much of the plan was
 * kept and the room before deadlines. Every number is a row that opens the tasks or days behind it, and the
 * summary's numbers open those rows. A bar always has its numbers beside it as text.
 */
export function Section({ title, part, list = true, children }: { title: string; /** where the commands scroll to */ part?: string; /** its rows are its children (else it holds lists of its own) */ list?: boolean; children: ReactNode }) {
  return (
    <section className="flex scroll-mt-2 flex-col gap-1.5" data-keylist={list ? true : undefined} data-catchup={part}>
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground/80">{children}</p>;

interface Asked {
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

/** The numbers, worked out only while Review shows (another layout keeps it mounted), and what's open. */
export function useInsights(asked: Omit<Asked, "today" | "minute">) {
  const now = useNow();
  const today = useToday();
  const asleep = useContext(Asleep);
  const live: Asked = { ...asked, today, minute: Math.floor(now / 15) * 15 };
  const [seen, setSeen] = useState(live);
  if (!asleep && (Object.keys(live) as (keyof Asked)[]).some((k) => live[k] !== seen[k])) setSeen(live);
  const x = useMemo(
    () => insights(seen.inputs, seen.sched, seen.log, seen.range, { date: seen.today, minute: seen.minute }, { together: seen.together, check: seen.free?.check, fresh: seen.free?.fresh, versions: seen.tree && ancestry(seen.tree, seen.tree.head).map((n) => ({ at: n.createdAt, inputs: n.inputs })) }),
    [seen],
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  /** from the summary: opens a row and goes to it */
  const go = (key: string) => {
    setOpen((o) => new Set(o).add(key));
    const row = document.querySelector<HTMLElement>(`[data-testid="review-view"] [data-insight="${CSS.escape(key)}"]`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
  };
  return { x, today: seen.today, together: seen.together, open, toggle, go };
}
export type Shown = ReturnType<typeof useInsights>;

const NUMBER = "rounded-xs underline decoration-muted-foreground/60 decoration-dotted underline-offset-3 hover:decoration-solid";

export function InsightSummary({ x, go }: Shown) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText(x.summary));
    } catch {
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Section title="Summary" part="summary" list={false}>
      <p className="text-sm leading-relaxed" data-keylist data-insights data-testid="review-summary">
        {x.summary.map((p, i) =>
          p.go ? (
            <button key={i} type="button" onClick={() => go(p.go!)} title="Show what's behind it" className={cn(NUMBER, "inline text-left")}>
              {p.text}
            </button>
          ) : (
            <Fragment key={i}>{p.text}</Fragment>
          ),
        )}
      </p>
      <Button size="xs" variant="ghost" className="self-start" data-review-copy onClick={() => void copy()} title="Copy the summary as text">
        {copied ? <Check /> : <Copy />} <span aria-live="polite">{copied ? "Copied" : "Copy the summary"}</span>
      </Button>
    </Section>
  );
}

const day = (d: ISODate) => `${WEEKDAY_SHORT[weekdayIndex(d)]} ${formatShort(d)}`;
const span = (p: ReviewRange) => (p.from === p.to ? day(p.from) : `${formatShort(p.from)} – ${formatShort(p.to)}`);
export const daysText = (ds: ISODate[]) => (ds.length <= 3 ? ds.map(day).join(", ") : `${ds.length} days, ${formatShort(ds[0])} – ${formatShort(ds.at(-1)!)}`);

/** One stacked bar: its parts out of `of`, a gap between them. The numbers are in the row's text. */
function Bar({ parts, of }: { parts: { key: string; color: string; value: number }[]; of: number }) {
  return (
    <span aria-hidden className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-xs bg-muted/40">
      {parts.filter((p) => p.value > 0).map((p) => (
        <span key={p.key} className="h-full min-w-px rounded-xs" style={{ width: `${(p.value / of) * 100}%`, background: p.color }} />
      ))}
    </span>
  );
}

const Dot = ({ color }: { color: string }) => <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />;

/** A table whose rows the moving keys go through. */
export function Table({ label, head, children }: { label: string; head: string[]; children: ReactNode }) {
  return (
    <table className="w-full border-collapse text-sm" aria-label={label}>
      <thead>
        <tr className="text-[11px] text-muted-foreground">
          {head.map((h, i) => (
            <th key={h} scope="col" className={cn("pb-0.5 font-normal", i ? "pl-3 text-right whitespace-nowrap" : "w-full text-left")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody data-keylist data-insights>
        {children}
      </tbody>
    </table>
  );
}

/** A number that opens what's behind it: the whole row is the button. `children`: the rows it opens. */
export function NumberRow({ id, s, name, below, cells, children }: { id: string; s: Shown; name: ReactNode; /** a bar, or a line of text, under the name */ below?: ReactNode; cells: ReactNode[]; children: ReactNode }) {
  const open = s.open.has(id);
  return (
    <>
      <tr className="relative border-t border-border/40 align-top hover:bg-muted/40">
        <td className="py-1">
          <button type="button" data-insight={id} aria-expanded={open} onClick={() => s.toggle(id)} className="flex w-full items-center gap-1.5 text-left after:absolute after:inset-0">
            <ChevronRight aria-hidden className={cn("size-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">{name}</span>
          </button>
          {below && <div className="mt-1 pl-4.5 text-xs text-muted-foreground">{below}</div>}
        </td>
        {cells.map((c, i) => (
          <td key={i} className={cn("py-1 pl-3 text-right whitespace-nowrap tabular-nums", i > 0 && "text-xs leading-5 text-muted-foreground")}>
            {c}
          </td>
        ))}
      </tr>
      {open && children}
    </>
  );
}

export const Behind = ({ children }: { children: ReactNode }) => (
  <tr>
    <td colSpan={9} className="py-0.5 pl-4.5 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 border-l border-border pl-2">{children}</div>
    </td>
  </tr>
);
export const Note = ({ children }: { children: ReactNode }) => <span className="text-xs text-muted-foreground tabular-nums">{children}</span>;

interface Look {
  info: (id: string, name?: string) => TaskInfo;
  onOpen?: (workId: string) => void;
}

function Task({ t, look, children }: { t: Pick<TaskHours, "workId" | "name" | "gone">; look: Look; children: ReactNode }) {
  return (
    <Behind>
      <span className="min-w-0 flex-1 basis-40">
        <TaskName info={look.info(t.workId, t.name)} onOpen={look.onOpen && !t.gone ? () => look.onOpen!(t.workId) : undefined} />
      </span>
      <Note>{children}</Note>
    </Behind>
  );
}
const Tasks = ({ tasks, look, dates = true }: { tasks: TaskHours[]; look: Look; dates?: boolean }) =>
  tasks.map((t) => (
    <Task key={t.workId} t={t} look={look}>
      {fmtH(t.hours)}
      {dates && ` · ${daysText(t.dates)}`}
    </Task>
  ));

const KINDS: { kind: KeptKind; name: string; short: string; color: string }[] = [
  { kind: "asPlanned", name: "Done as planned", short: "as planned", color: "#009966" },
  { kind: "another", name: "Done at another time that day, or logged without one", short: "at another time", color: "#0084d1" },
  { kind: "skipped", name: "Skipped or cut short", short: "skipped", color: "#e17100" },
  { kind: "untouched", name: "Not checked in", short: "not checked in", color: "var(--muted-foreground)" },
];
const LEFT_OUT = { kind: "notNeeded" as const, name: "No longer needed: the task was finished", short: "no longer needed", color: "transparent" };
const kindsText = (t: Record<KeptKind, number>) => [...KINDS, LEFT_OUT].filter((k) => t[k.kind] >= 0.01).map((k) => `${fmtH(t[k.kind])} ${k.short}`).join(", ");
const keptOf = (d: Record<KeptKind, number>) => KINDS.reduce((s, k) => s + d[k.kind], 0);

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

export function InsightSections({ look, ...s }: Shown & { look: Look }) {
  const { x, today, together } = s;
  return (
    <>
      <Section title="Where my time went" part="where" list={false}>
        <Where x={x} s={s} look={look} together={together} />
      </Section>
      <Section title="How much of the plan was kept" part="kept" list={false}>
        <Kept x={x} s={s} look={look} />
      </Section>
      <Section title="Where the hours ahead go" part="stages" list={false}>
        <Stages x={x} s={s} look={look} today={today} />
      </Section>
      <Section title="Room before deadlines" part="free" list={false}>
        <Room x={x} s={s} look={look} today={today} />
      </Section>
      <Section title="What if I take it off?" part="off" list={false}>
        <TimeOffs x={x} s={s} look={look} />
      </Section>
    </>
  );
}

function Where({ x, s, look, together }: { x: Insights; s: Shown; look: Look; together: boolean }) {
  const w = x.where;
  const rowOf = new Map(w.rows.map((r) => [r.id, r]));
  const most = Math.max(0.01, ...w.periods.map((p) => p.hours));
  const parts = (p: WherePeriod) => p.parts.map((a) => ({ key: a.id, color: rowOf.get(a.id)!.color, value: a.hours, name: rowOf.get(a.id)!.name }));
  if (x.range.from > s.today) return <Empty>These dates haven’t come yet.</Empty>;
  return (
    <>
      {w.logged > 0 ? (
        <>
          <Bar parts={w.rows.map((r) => ({ key: r.id, color: r.color, value: r.hours }))} of={w.logged} />
          <Table label="Logged hours by project" head={["Project", "Logged", "Share"]}>
            {w.rows.map((r) => (
              <NumberRow key={r.id} id={`where:${r.id}`} s={s} name={<><Dot color={r.color} />{r.name}</>} cells={[fmtH(r.hours), percent(r.share, 1)]}>
                <Tasks tasks={r.tasks} look={look} />
                {!r.id && !together && (
                  <Behind>
                    <Button size="xs" variant="ghost" onClick={toggleReviewTogether} title="The same switch as “Count repeating tasks in their areas”, below">
                      Put these in their projects
                    </Button>
                  </Behind>
                )}
              </NumberRow>
            ))}
            <NumberRow id="where:all" s={s} name="All logged time" cells={[fmtH(w.logged), `${w.loggedDays.length} ${w.loggedDays.length === 1 ? "day" : "days"}`]}>
              <Tasks tasks={w.rows.flatMap((r) => r.tasks).sort((a, b) => b.hours - a.hours)} look={look} />
            </NumberRow>
            {w.outside.hours >= 0.01 && (
              <NumberRow id="where:outside" s={s} name="Of it, not in the plan accepted for that day" cells={[fmtH(w.outside.hours), percent(w.outside.hours, w.logged)]}>
                <Tasks tasks={w.outside.tasks} look={look} />
              </NumberRow>
            )}
          </Table>
        </>
      ) : (
        <Empty>Not enough logged yet: tick blocks in Today, and the hours show here.</Empty>
      )}
      {w.periods.some((p) => p.hours > 0 || p.events > 0) && (
        <Table label={`Hours by ${w.unit}`} head={[w.unit === "day" ? "Day" : "Week", "Logged", "In events"]}>
          {w.periods.map((p) => (
            <NumberRow
              key={p.from}
              id={`day:${p.from}`}
              s={s}
              name={span(p)}
              below={
                p.hours > 0 && (
                  <>
                    <Bar parts={parts(p)} of={most} />
                    <span className="tabular-nums">{parts(p).map((a) => `${a.name} ${fmtH(a.value)}`).join(" · ")}</span>
                  </>
                )
              }
              cells={[p.hours > 0 ? fmtH(p.hours) : "–", p.events > 0 ? fmtH(p.events) : "–"]}
            >
              {p.tasks.length ? <Tasks tasks={p.tasks} look={look} dates={p.from !== p.to} /> : <Behind><Note>Nothing logged.</Note></Behind>}
            </NumberRow>
          ))}
        </Table>
      )}
      {w.events.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground tabular-nums">
            {fmtH(w.eventHours)} in events, {fmtH(w.eventHours / w.days)} a day, before any task got a minute. From the calendar, not from what was logged; an overlap counts once.
          </p>
          <Table label="Hours in events" head={["Kind of event", "Hours", "A day"]}>
            {w.events.map((e) => (
              <NumberRow key={e.category} id={`event:${e.category}`} s={s} name={e.category} cells={[fmtH(e.hours), fmtH(e.hours / w.days)]}>
                {e.titles.map((t) => (
                  <Behind key={t.title}>
                    <span className="min-w-0 flex-1 basis-40 break-words">{t.title}</span>
                    <Note>
                      {fmtH(t.hours)} · {t.days} {t.days === 1 ? "day" : "days"}
                    </Note>
                  </Behind>
                ))}
              </NumberRow>
            ))}
          </Table>
        </>
      )}
    </>
  );
}

function Kept({ x, s, look }: { x: Insights; s: Shown; look: Look }) {
  const { kept: k, changed: c, where } = x;
  const silent = k.days.filter((d) => d.silent && keptOf(d) > 0);
  const missing = {
    future: "These dates haven’t come yet.",
    "no-log": "Not enough logged yet: tick blocks in Today, and this compares them with the plan you accepted.",
    "no-plan": "No plan was accepted for these days. Accept the plan (at the end of Review, or in the status bar): the days from then on are compared with it.",
    "nothing-planned": "The accepted plan had nothing to compare on these days yet.",
  };
  return (
    <>
      {k.missing ? (
        <Empty>{missing[k.missing]}</Empty>
      ) : (
        <>
          <Bar parts={KINDS.map((d) => ({ key: d.kind, color: d.color, value: k[d.kind] }))} of={k.planned} />
          <Table label="Planned hours, and what became of them" head={[`Of ${fmtH(k.planned)} planned`, "Hours", "Share"]}>
            {[...KINDS, LEFT_OUT]
              .filter((d) => d.kind === "asPlanned" || k[d.kind] >= 0.01)
              .map((d) => (
                <NumberRow key={d.kind} id={`kept:${d.kind}`} s={s} name={<><Dot color={d.color} />{d.name}</>} cells={[fmtH(k[d.kind]), d.kind === "notNeeded" ? "not counted" : percent(k[d.kind], k.planned)]}>
                  {k[d.kind] >= 0.01 ? <Tasks tasks={keptTasks(k.days, d.kind)} look={look} /> : <Behind><Note>None.</Note></Behind>}
                </NumberRow>
              ))}
          </Table>
          <Table label={`Plan kept by ${where.unit}`} head={[where.unit === "day" ? "Day" : "Week", "As planned", "Share"]}>
            {keptPeriods(k.days, where.unit).map((p) => (
              <NumberRow
                key={p.key}
                id={`keptday:${p.key}`}
                s={s}
                name={span(p)}
                below={
                  <>
                    {keptOf(p) > 0 && <Bar parts={KINDS.map((d) => ({ key: d.kind, color: d.color, value: p[d.kind] }))} of={keptOf(p)} />}
                    <span className="tabular-nums">{kindsText(p)}</span>
                  </>
                }
                cells={[`${fmtH(p.asPlanned)} of ${fmtH(keptOf(p))}`, percent(p.asPlanned, keptOf(p))]}
              >
                {p.days.flatMap((d) =>
                  d.tasks.map((t) => (
                    <Task key={`${d.date} ${t.workId}`} t={t} look={look}>
                      {p.days.length > 1 && `${day(d.date)}: `}
                      {kindsText(t)}
                    </Task>
                  )),
                )}
              </NumberRow>
            ))}
          </Table>
          {silent.length > 0 && <Empty>Nothing at all was logged on {daysText(silent.map((d) => d.date))}; the hours planned there count as not checked in.</Empty>}
        </>
      )}
      {k.noPlan.length > 0 && k.missing !== "no-plan" && k.missing !== "no-log" && <Empty>Not counted, with no accepted plan of their own: {daysText(k.noPlan)}.</Empty>}
      {(c.replans.length > 0 || !!c.since?.tasks.length) && (
        <Table label="Changes to the accepted plan" head={["Plan changed", "Moved", "Other"]}>
          {c.replans.map((r) => (
            <NumberRow
              key={r.id}
              id={`replan:${r.id}`}
              s={s}
              name={`Accepted ${day(r.date)}`}
              below={r.why.length > 0 && `In between: ${r.why.join(", ")}`}
              cells={[fmtH(r.moved), [r.more >= 0.25 && `+${fmtH(r.more)}`, r.less >= 0.25 && `−${fmtH(r.less)}`].filter(Boolean).join(" ") || "–"]}
            >
              <Behind>
                <Note>Against the plan accepted {day(r.before)}.{r.back > 0 && ` ${fmtH(r.back)} moved because it wasn’t done on its day.`}</Note>
              </Behind>
              {r.tasks.map((t) => (
                <Task key={t.workId} t={t} look={look}>
                  {[
                    t.moved > 0 && `${fmtH(t.moved)} moved${t.from.length ? ` from ${daysText(t.from)}` : ""}${t.to.length ? ` to ${daysText(t.to)}` : ""}`,
                    t.more > 0 && (t.kind === "new" ? `new, ${fmtH(t.more)}` : `${fmtH(t.more)} longer`),
                    t.less > 0 && (t.kind === "finished" ? `finished, ${fmtH(t.less)} freed` : t.kind === "removed" ? `out of the plan, ${fmtH(t.less)}` : `${fmtH(t.less)} less left`),
                  ]
                    .filter(Boolean)
                    .join("; ")}
                </Task>
              ))}
            </NumberRow>
          ))}
          {!!c.since?.tasks.length && (
            <NumberRow id="replan:since" s={s} name={`Now, since the plan accepted ${day(c.since.date)}`} cells={[`${c.since.tasks.length} ${c.since.tasks.length === 1 ? "task" : "tasks"}`, "–"]}>
              <Tasks tasks={c.since.tasks} look={look} />
            </NumberRow>
          )}
        </Table>
      )}
    </>
  );
}

/** the parts of a day's bar, in the order the time goes */
const AHEAD: { key: string; name: string; color: string; of: (p: StagePeriod) => number }[] = [
  { key: "events", name: "events and changes", color: "var(--muted-foreground)", of: (p) => Math.max(0, p.set - p.toPlan) },
  { key: "fixed", name: "fixed", color: "#7f22fe", of: (p) => -p.steps.fixed },
  { key: "due", name: "with a deadline", color: "#e17100", of: (p) => -p.steps.due },
  { key: "other", name: "other work", color: "#0084d1", of: (p) => -p.steps.other },
  { key: "free", name: "free", color: "#009966", of: (p) => p.free },
];
const signed = (h: number) => (Math.abs(h) < 0.01 ? "0m" : `${h < 0 ? "−" : "+"}${fmtH(Math.abs(h))}`);

/** Capacity by planning stage (core/capacity-stages.ts): from the hours set to the ones no task has. */
function Stages({ x, s, look, today }: { x: Insights; s: Shown; look: Look; today: ISODate }) {
  const st = x.stages;
  if (!st) return <Empty>No plan yet to say where the hours go.</Empty>;
  const b = st.bottleneck;
  const by = b?.date && (b.date === today ? (b.time ? `${b.time} today` : "today") : withTime(day(b.date), b.time));
  const most = Math.max(0.01, ...st.periods.map((p) => Math.max(p.set, AHEAD.reduce((t, a) => t + a.of(p), 0))));
  const step = (key: StepKey) => {
    const t = st.steps.find((q) => q.key === key);
    return (
      t && (
        <NumberRow key={key} id={`step:${key}`} s={s} name={<span className="text-muted-foreground">{STEP_NAMES[key]}</span>} cells={["", signed(t.hours)]}>
          {t.parts.map((p) =>
            p.workId ? (
              <Task key={p.workId} t={{ workId: p.workId, name: p.name }} look={look}>
                {fmtH(Math.abs(p.hours))} · {daysText(p.dates)}
              </Task>
            ) : (
              <Behind key={p.name}>
                <span className="min-w-0 flex-1 basis-40 break-words">{p.name}</span>
                <Note>
                  {signed(p.hours)} · {daysText(p.dates)}
                </Note>
              </Behind>
            ),
          )}
        </NumberRow>
      )
    );
  };
  return (
    <>
      {st.dates ? (
        <>
          <Empty>
            {span(st.dates)}
            {st.today === "from-now" ? ", from now on" : st.today ? ", today as a whole: “Re-plan from now” counts only what is left of it" : ""}
            {x.range.to > st.planEnd ? `. The plan ends ${formatShort(st.planEnd)}` : ""}.
          </Empty>
          <Table label="Hours ahead, stage by stage" head={["Stage", "Left", "Takes"]}>
            <tr className="border-t border-border/40">
              <th scope="row" className="py-1 pl-4.5 text-left font-normal">Hours you set</th>
              <td className="py-1 pl-3 text-right tabular-nums">{fmtH(st.set)}</td>
              <td />
            </tr>
            {st.stages.map((g) => (
              <Fragment key={g.key}>
                {STAGE_STEPS[g.key].map(step)}
                {/* a stage that took nothing stays, dimmed: the number is the one above */}
                <tr className={cn("border-t border-border/40", !STAGE_STEPS[g.key].some((k) => st.steps.some((q) => q.key === k)) && "text-muted-foreground")} data-stage={g.key}>
                  <th scope="row" className="py-1 pl-4.5 text-left font-medium">{STAGE_NAMES[g.key]}</th>
                  <td className="py-1 pl-3 text-right font-medium tabular-nums">{fmtH(g.hours)}</td>
                  <td />
                </tr>
              </Fragment>
            ))}
          </Table>
        </>
      ) : (
        <Empty>{x.range.to < today ? "These dates are over: pick a range that reaches past today to see where its hours go." : x.range.to < st.planStart ? `These dates are before the plan starts, ${formatShort(st.planStart)}.` : `These dates are after the plan ends, ${formatShort(st.planEnd)}.`}</Empty>
      )}
      {b && (
        <Table label="Where the plan runs out of time" head={["In the whole plan", "Hours"]}>
          <NumberRow
            id="stage:bottleneck"
            s={s}
            name={b.kind === "short" ? (by ? `Too much by ${by}` : "Doesn’t fit") : `Tight until ${by}`}
            below={
              <>
                {b.kind === "short" && b.date && x.short && x.short.hours >= b.hours + 0.25 && `${fmtH(x.short.hours)} short in the whole plan. `}
                {b.date && b.after >= 0.25 ? `${fmtH(b.after)} free after it${b.next ? `, from ${day(b.next)}` : ""}. That time comes too late for what is due by then.` : b.date ? "Nothing free after it either." : `${fmtH(b.after)} free in the plan all the same, on days that work can’t use.`}
              </>
            }
            cells={[b.kind === "short" ? <span key="short" className="text-red-300">{fmtH(b.hours)} over</span> : `${fmtH(b.hours)} free`]}
          >
            {(b.kind === "short" ? (x.short?.tasks ?? []) : (x.rooms.find((r) => r.critical)?.tasks ?? [])).map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {fmtH(t.hours)} {b.kind === "short" ? "short" : "left"} · due {withTime(day(t.dates[0]), t.time)}
              </Task>
            ))}
          </NumberRow>
        </Table>
      )}
      {st.periods.length > 0 && (
        <Table label={`Hours ahead by ${st.unit}`} head={[st.unit === "day" ? "Day" : "Week", "Free", "To plan"]}>
          {st.periods.map((p) => {
            const shown = AHEAD.map((a) => ({ ...a, value: a.of(p) })).filter((a) => a.value >= 0.01);
            return (
              <NumberRow
                key={p.from}
                id={`ahead:${p.from}`}
                s={s}
                name={
                  <>
                    {span(p)}
                    {p.full.length > 0 && <span className="rounded bg-amber-500/15 px-1 text-[11px] text-amber-200">{p.days.length > 1 ? `${p.full.length} full ${p.full.length === 1 ? "day" : "days"}` : "full"}</span>}
                    {b?.date && b.date >= p.from && b.date <= p.to && <span className="text-[11px] text-muted-foreground">{b.kind === "short" ? "runs out here" : "tight until here"}</span>}
                  </>
                }
                below={
                  shown.length > 0 && (
                    <>
                      <Bar parts={shown} of={most} />
                      <span className="flex flex-wrap items-center gap-x-2 tabular-nums">
                        {shown.map((a) => (
                          <span key={a.key} className="flex items-center gap-1">
                            <Dot color={a.color} />
                            {fmtH(a.value)} {a.name}
                          </span>
                        ))}
                      </span>
                    </>
                  )
                }
                cells={[fmtH(p.free), fmtH(p.toPlan)]}
              >
                {p.days.length > 1
                  ? p.days.map((d) => (
                      <Behind key={d.date}>
                        <span className="min-w-0 flex-1">{day(d.date)}</span>
                        <Note>
                          {fmtH(d.free)} free{p.full.includes(d.date) ? " · full" : ""}
                        </Note>
                      </Behind>
                    ))
                  : STEP_KEYS.filter((k) => Math.abs(p.steps[k]) >= 0.01).map((k) => (
                      <Behind key={k}>
                        <span className="min-w-0 flex-1 basis-40">{STEP_NAMES[k]}</span>
                        <Note>{signed(p.steps[k])}</Note>
                      </Behind>
                    ))}
              </NumberRow>
            );
          })}
        </Table>
      )}
    </>
  );
}

function Room({ x, s, look, today }: { x: Insights; s: Shown; look: Look; today: ISODate }) {
  if (!x.rooms.length && !x.free) return <Empty>No plan yet to say what room is left.</Empty>;
  const critical = x.rooms.find((r) => r.critical);
  const about = (checked: boolean) => (checked ? "" : "≈");
  return (
    <>
      <Empty>
        How much you can take off from now to each deadline, spread where it fits best, with every deadline and weekly goal still met.
        {x.time && !x.time.checked && " An estimate for now: the solver is checking it."}
      </Empty>
      {critical && (
        <p className="text-xs" data-testid="critical">
          <span className="text-amber-200">Your critical deadline is {critical.exam ? `${critical.exam.title}, ${day(critical.exam.date)}` : withTime(day(critical.date), critical.time)}.</span> The time before it is the fullest: {percent(critical.full, 1)} of your {fmtH(critical.have)} is needed, so {fmtH(critical.room)} is what you can take off until then.
        </p>
      )}
      <Table label="Room before deadlines" head={["Deadline", "Free", "Due by then"]}>
        {x.time?.today && x.time.today.of >= 0.25 && <NumberRow id="room:today" s={s} name="Today, from now" cells={[`${about(x.time.checked)}${fmtH(x.time.today.free)}`, `${fmtH(x.time.today.of - x.time.today.free)} needed of ${fmtH(x.time.today.of)}`]}>
            <Behind>
              <Note>{x.time.today.of - x.time.today.free >= 0.25 ? `The ${fmtH(x.time.today.of - x.time.today.free)} needed can’t wait: it is due today, you fixed it there, or the days after have no room for it.` : "Nothing has to be done today: later days have room for all of it."}</Note>
            </Behind>
          </NumberRow>}
        {x.rooms.map((r) => (
          <NumberRow
            key={roomId(r)}
            id={roomId(r)}
            s={s}
            name={
              <>
                <span className="first-letter:uppercase">{roomWhen(r, today)}</span>
                {r.exam && <span className="text-muted-foreground">{r.exam.title}</span>}
                {r.critical && <span className="rounded bg-amber-500/15 px-1 text-[11px] text-amber-200" title="The time before it is the fullest: the one the status bar names">critical</span>}
                {!r.inRange && <span className="text-[11px] text-muted-foreground">outside these dates</span>}
              </>
            }
            below={
              <>
                <Bar parts={[{ key: "due", color: r.critical ? "#e17100" : "var(--muted-foreground)", value: Math.min(r.due, r.have) }]} of={Math.max(r.have, 0.01)} />
                {r.later && "The rest is needed: for work due later, a weekly goal, or because a day has a limit."}
              </>
            }
            cells={[r.over >= 0.25 ? <span key="over" className="text-red-300">{fmtH(r.over)} over</span> : `${about(r.checked)}${fmtH(r.room)}`, `${fmtH(r.due)} in ${fmtH(r.have)}`]}
          >
            {r.tasks.map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {fmtH(t.hours)} left · due {withTime(day(t.dates[0]), t.time)}
              </Task>
            ))}
          </NumberRow>
        ))}
        {x.short && (
          <NumberRow id="room:short" s={s} name="Doesn’t fit in the plan" cells={[<span key="short" className="text-red-300">{fmtH(x.short.hours)}</span>, x.short.by ? `first by ${withTime(formatShort(x.short.by), x.short.time)}` : ""]}>
            {x.short.tasks.map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {fmtH(t.hours)} short · due {day(t.dates[0])}
              </Task>
            ))}
          </NumberRow>
        )}
        {x.free && (
          <NumberRow id="room:free" s={s} name="With no task in the next 7 days" cells={[fmtH(x.free.hours), ""]}>
            {x.free.days.map((d) => (
              <Behind key={d.date}>
                <span className="min-w-0 flex-1">{day(d.date)}</span>
                <Note>{fmtH(d.hours)}</Note>
              </Behind>
            ))}
          </NumberRow>
        )}
      </Table>
      {!x.rooms.length && <Empty>No deadline ahead.</Empty>}
    </>
  );
}

const OFF_NAMES: Record<OffRow["key"], string> = { today: "Today, from now", tomorrow: "Tomorrow", weekend: "The weekend" };
const MISS_WORDS: Record<OffRow["misses"][number]["kind"], string> = { short: "short", goal: "under its weekly goal", less: "less than planned, still over its minimum", review: "less review time", fixed: "you fixed there" };

/** Days with no work at all, and what wouldn't get its time then (core/free-check.ts). */
function TimeOffs({ x, s, look }: { x: Insights; s: Shown; look: Look }) {
  if (!x.off) return <Empty>{x.time ? "The solver is checking it." : "No plan yet to try it on."}</Empty>;
  return (
    <>
      <Empty>No work at all on those days, and everything else moved to fit. Nothing changes in your plan.</Empty>
      <Table label="What if I take it off?" head={["Off", "Hours", "What happens"]}>
        {x.off.map((o) => {
          const fixed = o.misses.filter((m) => m.kind === "fixed");
          const lost = o.misses.filter((m) => m.kind !== "fixed");
          const hours = lost.reduce((t, m) => t + m.hours, 0);
          const says = lost.length ? <span key="lost" className="text-red-300">{fmtH(hours)} doesn’t fit</span> : fixed.length ? <span key="fixed" className="text-amber-200">fits, but for what you fixed</span> : <span key="fits" className="text-emerald-300">fits</span>;
          return (
            <NumberRow key={o.key} id={`off:${o.key}`} s={s} name={`${OFF_NAMES[o.key]} · ${o.dates.map(day).join(", ")}`} cells={[fmtH(o.hours), o.hours < 0.25 ? "nothing to take" : says]}>
              {!o.misses.length && (
                <Behind>
                  <Note>Every deadline and weekly goal is still met.</Note>
                </Behind>
              )}
              {o.misses.map((m) => (
                <Task key={`${m.kind}|${m.workId}`} t={m} look={look}>
                  {fmtH(m.hours)} {MISS_WORDS[m.kind]}
                  {m.kind === "short" && m.due && ` by ${withTime(day(m.due), m.time)}`}
                </Task>
              ))}
            </NumberRow>
          );
        })}
      </Table>
    </>
  );
}
