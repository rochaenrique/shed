"use client";

import { Check, ChevronRight, Copy } from "lucide-react";
import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ISODate } from "@/core/dates";
import type { Insights, TaskHours } from "@/core/insights";
import { fmtH, fmtLogged } from "@/core/schedule";
import { cn } from "@/lib/utils";
import { changesShown, copiedSummary, daysOffShown, daysText, dayText, keptShown, reviewInsights, roomsShown, spanText, stagesShown, whereShown, type InsightsOf } from "@/logic/insights";
import { moreShown, reviewMore, reviewWeeks } from "@/logic/insights-more";
import { insightRows, type Named, type ReviewFound } from "@/logic/review-find";
import { openPartOf } from "@/logic/review-parts";
import { isSection, type ReviewSection } from "@/logic/review-sections";
import { reviewStale } from "@/logic/stale";
import { toggleReviewTogether } from "@/logic/review-together";
import { Lit } from "./lit";
import { Asleep } from "./selection-slot";
import type { TaskInfo } from "@/logic/task-info";
import { TaskName } from "./task-name";
import { useNow, useToday } from "./use-now";

/**
 * Review as insight (core/insights.ts, DESIGN §8.5): the summary, where the time went, how much of the plan was
 * kept and the room before deadlines. Every number is a row that opens the tasks or days behind it, and the
 * summary's numbers open those rows. A bar always has its numbers beside it as text.
 */
export function Section({ title, part, list = true, children }: { title: string; /** where the commands scroll to, and what the search finds it as (logic/review-sections.ts) */ part: ReviewSection; /** its rows are its children (else it holds lists of its own) */ list?: boolean; children: ReactNode }) {
  return (
    <Part part={part} list={list}>
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        <Lit text={title} />
      </h3>
      {children}
    </Part>
  );
}

/** What Review's search leaves (logic/review-find.ts); null: nothing is searched. */
export const Searched = createContext<ReviewFound | null>(null);
/** The sections with nothing to say, left out (logic/review-empty.ts); a search finds them all the same. */
export const LeftOut = createContext<ReadonlySet<ReviewSection>>(new Set());
/** In a section found only by something in it, which shows just that. */
const OnlyFound = createContext(false);
/** In a row open for what was found behind it, which shows just that. */
const OnlyBehind = createContext(false);

/** A section as the search sees it: gone when nothing of it was found, a match itself when its name or its words were. `whole`: it can't show a part of itself. */
export function Part({ part, list, whole = false, className, children }: { part: ReviewSection; list?: boolean; whole?: boolean; className?: string; children: ReactNode }) {
  const found = useContext(Searched);
  const by = found?.part(part);
  const leftOut = useContext(LeftOut).has(part);
  if (found ? !by : leftOut) return null;
  const only = by === "rows" && !whole;
  return (
    // the first match is one by name; globals.css hides what is no row of a section that shows only some
    <section className={cn("mb-2 flex flex-col gap-1.5 rounded-sm border bg-card p-3 focus-within:border-(--part)", className)} tabIndex={-1} data-review-section data-keylist={list ? true : undefined} data-catchup={part} data-found={by && !only ? (by === "words" ? "" : "ahead") : undefined} data-only-found={only || undefined}>
      <OnlyFound value={only}>{children}</OnlyFound>
    </section>
  );
}

/** Whether a row stays, in a section that shows only what was found (`useRows()(id)`). */
export function useRows() {
  const found = useContext(Searched);
  return (part: ReviewSection, id: string) => !found || found.part(part) !== "rows" || !!found.row(`${part}:${id}`);
}
/** Marks a row that is one thing as a match. */
export function useHit() {
  const found = useContext(Searched);
  return (x: Named) => (found?.hit(x) ? "ahead" : undefined);
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground/80">{children}</p>;

/** The numbers, worked out only while Review shows (another layout keeps it mounted), and what's open. */
export function useInsights(asked: Omit<InsightsOf, "today" | "minute">) {
  const now = useNow();
  const today = useToday();
  const asleep = useContext(Asleep);
  const live: InsightsOf = { ...asked, today, minute: Math.floor(now / 15) * 15 };
  const [seen, setSeen] = useState(live);
  if (!asleep && (Object.keys(live) as (keyof InsightsOf)[]).some((k) => live[k] !== seen[k])) setSeen(live);
  const x = useMemo(() => reviewInsights(seen), [seen]);
  const more = useMemo(() => moreShown(reviewMore(seen, x), seen.today), [seen, x]);
  // the same whatever dates are picked
  const { inputs, sched, log, tree, minute } = seen;
  const day = seen.today;
  const weeks = useMemo(() => reviewWeeks({ inputs, sched, log, tree, today: day, minute }), [inputs, sched, log, tree, day, minute]);
  const stale = useMemo(() => reviewStale(seen), [seen]);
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
    const at = () => document.querySelector<HTMLElement>(`[data-testid="review-view"] [data-insight="${CSS.escape(key)}"]`);
    const take = () => {
      const row = at();
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    };
    if (at()) return take();
    // in a part that is folded
    const section = Object.entries(insightRows({ x, more, weeks, today: seen.today })).find(([, rows]) => rows.some((r) => r.id === key))?.[0] ?? key.split(":")[0];
    if (!isSection(section)) return;
    openPartOf(section);
    requestAnimationFrame(take);
  };
  return { x, more, weeks, stale, today: seen.today, together: seen.together, open, toggle, go };
}
export type Shown = ReturnType<typeof useInsights>;

const NUMBER = "rounded-xs underline decoration-muted-foreground/60 decoration-dotted underline-offset-3 hover:decoration-solid";

export function InsightSummary({ x, go }: Shown) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copiedSummary(x.summary));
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

export const Dot = ({ color }: { color: string }) => <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: color }} />;

/** A table whose rows the moving keys go through. */
export function Table({ label, head, children }: { label: string; head: string[]; children: ReactNode }) {
  return (
    // in a narrow panel a table with many columns scrolls by itself, not the whole view
    <div className="@max-md:overflow-x-auto @max-md:overflow-y-hidden">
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
    </div>
  );
}

/** A number that opens what's behind it: the whole row is the button. The search opens it on what it found there. `children`: the rows it opens. */
export function NumberRow({ id, s, name, below, cells, children }: { id: string; s: Shown; name: ReactNode; /** a bar, or a line of text, under the name */ below?: ReactNode; cells: ReactNode[]; children: ReactNode }) {
  const found = useContext(Searched);
  const onlyFound = useContext(OnlyFound);
  const row = found?.row(id);
  // opened by the search, until it is pressed
  const [shut, setShut] = useState<ReviewFound | null>(null);
  if (onlyFound && !row) return null;
  const byFind = !!row?.behind && shut !== found;
  const open = byFind || s.open.has(id);
  const press = () => {
    if (!row?.behind) return s.toggle(id);
    setShut(byFind ? found : null);
    if (byFind && s.open.has(id)) s.toggle(id);
  };
  return (
    <>
      <tr className="relative border-t border-border/40 align-top hover:bg-muted/40" data-found={row?.own ? "ahead" : undefined} data-has-found={row ? true : undefined}>
        <td className="py-1">
          <button type="button" data-insight={id} aria-expanded={open} onClick={press} className="flex w-full items-center gap-1.5 text-left after:absolute after:inset-0">
            <ChevronRight aria-hidden className={cn("size-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">{typeof name === "string" ? <Lit text={name} /> : name}</span>
          </button>
          {below && <div className="mt-1 pl-4.5 text-xs text-muted-foreground">{below}</div>}
        </td>
        {cells.map((c, i) => (
          <td key={i} className={cn("py-1 pl-3 text-right whitespace-nowrap tabular-nums", i > 0 && "text-xs leading-5 text-muted-foreground")}>
            {c}
          </td>
        ))}
      </tr>
      {open && <OnlyBehind value={onlyFound && !!row?.behind && !row.own}>{children}</OnlyBehind>}
    </>
  );
}

/** One thing behind a number. `of`: what it is, for the search to find. */
export function Behind({ of, children }: { of?: Named; children: ReactNode }) {
  const found = useContext(Searched);
  const only = useContext(OnlyBehind);
  const hit = !!of && !!found?.hit(of);
  if (only && !hit) return null;
  return (
    <tr data-found={hit ? "ahead" : undefined} data-has-found={found ? true : undefined}>
      <td colSpan={9} className="py-0.5 pl-4.5 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-2 border-l border-border pl-2">{children}</div>
      </td>
    </tr>
  );
}
export const Note = ({ children }: { children: ReactNode }) => <span className="text-xs text-muted-foreground tabular-nums">{children}</span>;

interface Look {
  info: (id: string, name?: string) => TaskInfo;
  onOpen?: (workId: string) => void;
}

function Task({ t, look, children }: { t: Pick<TaskHours, "workId" | "name" | "gone">; look: Look; children: ReactNode }) {
  return (
    <Behind of={{ workId: t.workId, name: t.name }}>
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

/** The sections the numbers of insights.ts are in, each by its id (review-view.tsx puts them in their parts). */
export function insightSections({ look, ...s }: Shown & { look: Look }) {
  const { x, today, together } = s;
  return {
    where: (
      <Section title="Where my time went" part="where" list={false}>
        <Where x={x} s={s} look={look} together={together} />
      </Section>
    ),
    kept: (
      <Section title="How much of the plan was kept" part="kept" list={false}>
        <Kept x={x} s={s} look={look} />
      </Section>
    ),
    stages: (
      <Section title="Where the hours ahead go" part="stages" list={false}>
        <Stages x={x} s={s} look={look} today={today} />
      </Section>
    ),
    free: (
      <Section title="Room before deadlines" part="free" list={false}>
        <Room x={x} s={s} look={look} today={today} />
      </Section>
    ),
    off: (
      <Section title="What if I take it off?" part="off" list={false}>
        <TimeOffs x={x} s={s} look={look} />
      </Section>
    ),
  };
}

function Where({ x, s, look, together }: { x: Insights; s: Shown; look: Look; together: boolean }) {
  const w = whereShown(x, s.today);
  if (!w) return <Empty>These dates haven’t come yet.</Empty>;
  return (
    <>
      {w.logged > 0 ? (
        <>
          <Bar parts={w.parts} of={w.logged} />
          <Table label="Logged hours by project" head={["Project", "Logged", "Share"]}>
            {w.rows.map((r) => (
              <NumberRow key={r.id} id={`where:${r.id}`} s={s} name={<><Dot color={r.color} /><Lit text={r.name} /></>} cells={[fmtLogged(r.hours), r.share]}>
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
            <NumberRow id="where:all" s={s} name="All logged time" cells={[fmtLogged(w.logged), `${w.loggedDays.length} ${w.loggedDays.length === 1 ? "day" : "days"}`]}>
              <Tasks tasks={w.tasks} look={look} />
            </NumberRow>
            {w.outside.hours >= 0.01 && (
              <NumberRow id="where:outside" s={s} name="Of it, not in the plan accepted for that day" cells={[fmtLogged(w.outside.hours), w.outside.share]}>
                <Tasks tasks={w.outside.tasks} look={look} />
              </NumberRow>
            )}
          </Table>
        </>
      ) : (
        <Empty>Not enough logged yet: tick blocks in Today, and the hours show here.</Empty>
      )}
      {w.byPeriod && (
        <Table label={`Hours by ${w.unit}`} head={[w.unit === "day" ? "Day" : "Week", "Logged", "In events"]}>
          {w.periods.map((p) => (
            <NumberRow
              key={p.from}
              id={`day:${p.from}`}
              s={s}
              name={spanText(p)}
              below={
                p.hours > 0 && (
                  <>
                    <Bar parts={p.parts} of={w.most} />
                    <span className="tabular-nums">{p.parts.map((a) => `${a.name} ${fmtH(a.value)}`).join(" · ")}</span>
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
                  <Behind key={t.title} of={{ name: t.title }}>
                    <span className="min-w-0 flex-1 basis-40 break-words">
                      <Lit text={t.title} />
                    </span>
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
  const k = keptShown(x);
  const { replans, since } = changesShown(x);
  return (
    <>
      {k.missing ? (
        <Empty>{k.missing}</Empty>
      ) : (
        <>
          <Bar parts={k.parts} of={k.planned} />
          <Table label="Planned hours, and what became of them" head={[`Of ${fmtH(k.planned)} planned`, "Hours", "Share"]}>
            {k.kinds.map((d) => (
              <NumberRow key={d.kind} id={`kept:${d.kind}`} s={s} name={<><Dot color={d.color} /><Lit text={d.name} /></>} cells={[fmtH(d.hours), d.share]}>
                {d.hours >= 0.01 ? <Tasks tasks={d.tasks} look={look} /> : <Behind><Note>None.</Note></Behind>}
              </NumberRow>
            ))}
          </Table>
          <Table label={`Plan kept by ${k.unit}`} head={[k.unit === "day" ? "Day" : "Week", "As planned", "Share"]}>
            {k.periods.map((p) => (
              <NumberRow
                key={p.key}
                id={`keptday:${p.key}`}
                s={s}
                name={p.when}
                below={
                  <>
                    {p.of > 0 && <Bar parts={p.parts} of={p.of} />}
                    <span className="tabular-nums">{p.text}</span>
                  </>
                }
                cells={[`${fmtH(p.asPlanned)} of ${fmtH(p.of)}`, p.share]}
              >
                {p.tasks.map((t) => (
                  <Task key={t.key} t={t} look={look}>
                    {t.text}
                  </Task>
                ))}
              </NumberRow>
            ))}
          </Table>
          {k.silent.length > 0 && <Empty>Nothing at all was logged on {daysText(k.silent)}; the hours planned there count as not checked in.</Empty>}
        </>
      )}
      {k.noPlan.length > 0 && <Empty>Not counted, with no accepted plan of their own: {daysText(k.noPlan)}.</Empty>}
      {(replans.length > 0 || since) && (
        <Table label="Changes to the accepted plan" head={["Plan changed", "Moved", "Other"]}>
          {replans.map((r) => (
            <NumberRow key={r.id} id={`replan:${r.id}`} s={s} name={`Accepted ${dayText(r.date)}`} below={r.why.length > 0 && `In between: ${r.why.join(", ")}`} cells={[fmtH(r.moved), r.other]}>
              <Behind>
                <Note>Against the plan accepted {dayText(r.before)}.{r.back > 0 && ` ${fmtH(r.back)} moved because it wasn’t done on its day.`}</Note>
              </Behind>
              {r.tasks.map((t) => (
                <Task key={t.workId} t={t} look={look}>
                  {t.text}
                </Task>
              ))}
            </NumberRow>
          ))}
          {since && (
            <NumberRow id="replan:since" s={s} name={`Now, since the plan accepted ${dayText(since.date)}`} cells={[`${since.tasks.length} ${since.tasks.length === 1 ? "task" : "tasks"}`, "–"]}>
              <Tasks tasks={since.tasks} look={look} />
            </NumberRow>
          )}
        </Table>
      )}
    </>
  );
}

/** Capacity by planning stage (core/capacity-stages.ts): from the hours set to the ones no task has. */
function Stages({ x, s, look, today }: { x: Insights; s: Shown; look: Look; today: ISODate }) {
  const st = stagesShown(x, today);
  if (!st) return <Empty>No plan yet to say where the hours go.</Empty>;
  const b = st.bottleneck;
  return (
    <>
      {st.dates ? (
        <>
          <Empty>{st.dates}</Empty>
          <Table label="Hours ahead, stage by stage" head={["Stage", "Left", "Takes"]}>
            <tr className="border-t border-border/40">
              <th scope="row" className="py-1 pl-4.5 text-left font-normal">Hours you set</th>
              <td className="py-1 pl-3 text-right tabular-nums">{fmtH(st.set)}</td>
              <td />
            </tr>
            {st.stages.map((g) => (
              <Fragment key={g.key}>
                {g.steps.map((t) => (
                  <NumberRow key={t.key} id={`step:${t.key}`} s={s} name={<span className="text-muted-foreground"><Lit text={t.name} /></span>} cells={["", t.takes]}>
                    {t.parts.map((p) =>
                      p.workId ? (
                        <Task key={p.workId} t={{ workId: p.workId, name: p.name }} look={look}>
                          {p.text}
                        </Task>
                      ) : (
                        <Behind key={p.name} of={{ name: p.name }}>
                          <span className="min-w-0 flex-1 basis-40 break-words">
                            <Lit text={p.name} />
                          </span>
                          <Note>{p.text}</Note>
                        </Behind>
                      ),
                    )}
                  </NumberRow>
                ))}
                {/* a stage that took nothing stays, dimmed: the number is the one above */}
                <tr className={cn("border-t border-border/40", !g.steps.length && "text-muted-foreground")} data-stage={g.key}>
                  <th scope="row" className="py-1 pl-4.5 text-left font-medium">{g.name}</th>
                  <td className="py-1 pl-3 text-right font-medium tabular-nums">{fmtH(g.hours)}</td>
                  <td />
                </tr>
              </Fragment>
            ))}
          </Table>
        </>
      ) : (
        <Empty>{st.none}</Empty>
      )}
      {b && (
        <Table label="Where the plan runs out of time" head={["In the whole plan", "Hours"]}>
          <NumberRow id="stage:bottleneck" s={s} name={b.name} below={b.after} cells={[b.short ? <span key="short" className="text-red-300">{fmtH(b.hours)} over</span> : `${fmtH(b.hours)} free`]}>
            {b.tasks.map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {t.text}
              </Task>
            ))}
          </NumberRow>
        </Table>
      )}
      {st.periods.length > 0 && (
        <Table label={`Hours ahead by ${st.unit}`} head={[st.unit === "day" ? "Day" : "Week", "Nothing planned", "To plan"]}>
          {st.periods.map((p) => (
            <NumberRow
              key={p.from}
              id={`ahead:${p.from}`}
              s={s}
              name={
                <>
                  {p.when}
                  {p.full && <span className="rounded bg-amber-500/15 px-1 text-[11px] text-amber-200">{p.full}</span>}
                  {p.runsOut && <span className="text-[11px] text-muted-foreground">{p.runsOut}</span>}
                </>
              }
              below={
                p.parts.length > 0 && (
                  <>
                    <Bar parts={p.parts} of={st.most} />
                    <span className="flex flex-wrap items-center gap-x-2 tabular-nums">
                      {p.parts.map((a) => (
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
              {p.days
                ? p.days.map((d) => (
                    <Behind key={d.date}>
                      <span className="min-w-0 flex-1">{dayText(d.date)}</span>
                      <Note>{d.text}</Note>
                    </Behind>
                  ))
                : p.steps.map((k) => (
                    <Behind key={k.key}>
                      <span className="min-w-0 flex-1 basis-40">{k.name}</span>
                      <Note>{k.text}</Note>
                    </Behind>
                  ))}
            </NumberRow>
          ))}
        </Table>
      )}
    </>
  );
}

function Room({ x, s, look, today }: { x: Insights; s: Shown; look: Look; today: ISODate }) {
  const r = roomsShown(x, today);
  if (!r) return <Empty>No plan yet to say what room is left.</Empty>;
  return (
    <>
      <Empty>
        How much you can take off from now to each deadline, spread where it fits best, with every deadline and weekly goal still met.
        {r.estimate && " An estimate for now: the solver is checking it."}
      </Empty>
      {r.critical && (
        <p className="text-xs" data-testid="critical">
          <span className="text-amber-200">Your critical deadline is {r.critical.what}.</span> The time before it is the fullest: {r.critical.needed} of your {fmtH(r.critical.have)} is needed, so {fmtH(r.critical.room)} is what you can take off until then.
        </p>
      )}
      <Table label="Room before deadlines" head={["Deadline", "Free", "Due by then"]}>
        {r.today && (
          <NumberRow id="room:today" s={s} name="Today, from now" cells={[r.today.free, r.today.needed]}>
            <Behind>
              <Note>{r.today.why}</Note>
            </Behind>
          </NumberRow>
        )}
        {r.rooms.map((d) => (
          <NumberRow
            key={d.id}
            id={d.id}
            s={s}
            name={
              <>
                <span className="first-letter:uppercase">{d.when}</span>
                {d.exam !== undefined && <span className="text-muted-foreground"><Lit text={d.exam} /></span>}
                {d.critical && <span className="rounded bg-amber-500/15 px-1 text-[11px] text-amber-200" title="The time before it is the fullest: the one the status bar names">critical</span>}
                {!d.inRange && <span className="text-[11px] text-muted-foreground">outside these dates</span>}
              </>
            }
            below={
              <>
                <Bar parts={d.parts} of={d.of} />
                {d.later && "The rest is needed: for work due later, a weekly goal, or because a day has a limit."}
              </>
            }
            cells={[d.over ? <span key="over" className="text-red-300">{d.over} over</span> : d.free, d.due]}
          >
            {d.tasks.map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {t.text}
              </Task>
            ))}
          </NumberRow>
        ))}
        {r.short && (
          <NumberRow id="room:short" s={s} name="Doesn’t fit in the plan" cells={[<span key="short" className="text-red-300">{fmtH(r.short.hours)}</span>, r.short.by]}>
            {r.short.tasks.map((t) => (
              <Task key={t.workId} t={t} look={look}>
                {t.text}
              </Task>
            ))}
          </NumberRow>
        )}
        {r.free && (
          <NumberRow id="room:free" s={s} name="With no task in the next 7 days" cells={[fmtH(r.free.hours), ""]}>
            {r.free.days.map((d) => (
              <Behind key={d.date}>
                <span className="min-w-0 flex-1">{dayText(d.date)}</span>
                <Note>{fmtH(d.hours)}</Note>
              </Behind>
            ))}
          </NumberRow>
        )}
      </Table>
      {!r.rooms.length && <Empty>No deadline ahead.</Empty>}
    </>
  );
}

/** Days with no work at all, and what wouldn't get its time then (core/free-check.ts). */
function TimeOffs({ x, s, look }: { x: Insights; s: Shown; look: Look }) {
  const off = daysOffShown(x);
  if (!off) return <Empty>{x.time ? "The solver is checking it." : "No plan yet to try it on."}</Empty>;
  return (
    <>
      <Empty>No work at all on those days, and everything else moved to fit. Nothing changes in your plan.</Empty>
      <Table label="What if I take it off?" head={["Off", "Hours", "What happens"]}>
        {off.map((o) => {
          const says =
            o.says === "none" ? "nothing to take" : o.says === "lost" ? <span key="lost" className="text-red-300">{fmtH(o.lost)} doesn’t fit</span> : o.says === "fixed" ? <span key="fixed" className="text-amber-200">fits, but for what you fixed</span> : <span key="fits" className="text-emerald-300">fits</span>;
          return (
            <NumberRow key={o.key} id={`off:${o.key}`} s={s} name={o.name} cells={[fmtH(o.hours), says]}>
              {!o.misses.length && (
                <Behind>
                  <Note>Every deadline and weekly goal is still met.</Note>
                </Behind>
              )}
              {o.misses.map((m) => (
                <Task key={m.key} t={m} look={look}>
                  {m.text}
                </Task>
              ))}
            </NumberRow>
          );
        })}
      </Table>
    </>
  );
}
