"use client";

import { Fragment, type ReactNode } from "react";
import { HABIT_WEEKS, saysTheSame, type MoreGrid, type MoreSection as Of } from "@/logic/insights-more";
import type { TaskInfo } from "@/logic/task-info";
import { cn } from "@/lib/utils";
import { Behind, Dot, Empty, Note, NumberRow, Section, Table, type Shown } from "./review-insights";
import { Lit } from "./lit";
import { TaskName } from "./task-name";

/**
 * The rest of Review as insight (logic/insights-more.ts, DESIGN §8.5): each section is its sentences, a grid of
 * squares and tables whose rows open what's behind them. Those of Habits also say the last 8 weeks, over Review's own dates.
 */
export function MoreSection({ m, s, dates, info, onOpen }: { m: Of; s: Shown; /** Review's dates, by name */ dates: string; info: (id: string, name?: string) => TaskInfo; onOpen?: (workId: string) => void }) {
  const weeks = s.weeks.find((w) => w.part === m.part);
  const body = (x: Of) => <Says m={x} s={s} info={info} onOpen={onOpen} />;
  return (
    <Section title={m.title} part={m.part} list={false}>
      {!weeks ? (
        body(m)
      ) : saysTheSame(weeks, m) ? (
        <Span title={`${dates}, and the last ${HABIT_WEEKS} weeks: the same`}>{body(m)}</Span>
      ) : (
        <>
          <Span title={`Last ${HABIT_WEEKS} weeks`}>{body(weeks)}</Span>
          <Span title={dates}>{body(m)}</Span>
        </>
      )}
    </Section>
  );
}

/** What a section says over one stretch of time, under its name. */
const Span = ({ title, children }: { title: string; children: ReactNode }) => (
  <div data-span className="flex flex-col gap-1.5 border-t border-border/60 pt-1.5 first-of-type:border-0 first-of-type:pt-0">
    <h4 className="border-l-2 border-(--part) pl-1.5 text-xs font-medium">{title}</h4>
    {children}
  </div>
);

function Says({ m, s, info, onOpen }: { m: Of; s: Shown; info: (id: string, name?: string) => TaskInfo; onOpen?: (workId: string) => void }) {
  return (
    <>
      {m.missing && <Empty>{m.missing}</Empty>}
      {m.says.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-sm">
          {m.says.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {m.grids.map((g) => (
        <Squares key={g.label} g={g} />
      ))}
      {m.tables.map((t) => (
        <Table key={t.label} label={t.label} head={t.head}>
          {t.rows.map((r) => (
            <NumberRow key={r.id} id={r.id} s={s} name={<>{r.color && <Dot color={r.color} />}<Lit text={r.name} /></>} below={r.below} cells={r.cells}>
              {r.behind.map((b) => (
                <Behind key={b.key} of={b.workId ? { workId: b.workId, name: b.name } : undefined}>
                  <span className="min-w-0 flex-1 basis-40 break-words">{b.workId ? <TaskName info={info(b.workId, b.name)} onOpen={onOpen && (() => onOpen(b.workId!))} /> : b.name}</span>
                  <Note>{b.text}</Note>
                </Behind>
              ))}
            </NumberRow>
          ))}
        </Table>
      ))}
    </>
  );
}

/** Squares, the fuller the brighter. Each says its number on hover; the tables have them as text. */
function Squares({ g }: { g: MoreGrid }) {
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="text-[11px] text-muted-foreground">{g.label}</figcaption>
      <div role="img" aria-label={g.label} className="grid items-center justify-start gap-0.5 text-[10px] text-muted-foreground tabular-nums" style={{ gridTemplateColumns: `auto repeat(${g.cols.length}, minmax(0, ${g.cols.length > 7 ? "1.75rem" : "3rem"}))` }}>
        <span />
        {g.cols.map((c) => (
          <span key={c} className="overflow-hidden text-center">
            {c}
          </span>
        ))}
        {g.rows.map((r) => (
          <Fragment key={r.label}>
            <span className="pr-1.5 whitespace-nowrap">{r.label}</span>
            {r.cells.map((c, i) => (
              <span
                key={i}
                title={c?.says}
                className={cn("h-3.5 rounded-xs", c && "bg-muted/40")}
                style={c && c.level > 0.005 ? { background: `color-mix(in srgb, #0084d1 ${Math.round(15 + 85 * c.level)}%, transparent)` } : undefined}
              />
            ))}
          </Fragment>
        ))}
      </div>
    </figure>
  );
}
