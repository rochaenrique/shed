"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { LogEntry } from "@/core/log";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { addPaceTime, paceOf, pacesOf, type PaceShown } from "@/logic/pace";
import { runCommandOn } from "@/logic/commands";
import type { Update } from "@/logic/session";
import { paceLine, paceSpeeds, type Switch } from "@/logic/switches";
import type { TaskInfo } from "@/logic/task-info";
import { Behind, Empty, Note, NumberRow, Section, Table, type Shown } from "./review-insights";
import { Lit } from "./lit";
import { TaskName } from "./task-name";
import { useSwitch } from "./use-stores";

/**
 * The pace of a task or a project (logic/pace.ts, DESIGN §8.12), in its panel and in Review: a line of words and its
 * graphs. It is only shown, never asked about; adding the time it needs is a small button beside the words.
 */
export function PacePart({ inputs, log, update, id, color, wrap }: { inputs: PlanInput; log: LogEntry[]; update: Update; id: string; color: string; wrap: (x: ReactNode) => ReactNode }) {
  const pace = paceOf(inputs, log, id);
  return pace && wrap(<PaceBody pace={pace} list={pace.group} color={color} log={log} update={update} />);
}

function PaceBody({ pace, list, color, log, update }: { pace: PaceShown; /** a project's in its panel: its tasks, not the graph (Review has it) */ list?: boolean; color: string; log: LogEntry[]; update: Update }) {
  const [word, ...rest] = pace.state ? pace.says.split(/(?<=^[^:]*):/) : ["", pace.says];
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="pace">
      <p className="leading-relaxed">
        <span className="text-muted-foreground tabular-nums">{pace.so}</span> {word && <span className={cn("font-medium", pace.state === "behind" ? "text-amber-300" : "text-emerald-300")}>{word}:</span>}
        {rest.join(":")}
        {pace.add && (
          <Button size="xs" variant="outline" className="ml-1.5 h-5 px-1.5 align-baseline" title={`${pace.add.name} gets that much more time in the plan`} onClick={() => update((d) => addPaceTime(d, log, pace.add!))}>
            {pace.add.label}
          </Button>
        )}
      </p>
      {list ? (
        <ul className="flex flex-col" aria-label="Pace of its tasks" data-keylist>
          {pace.tasks.map((t) => (
            <li key={t.id} className="flex items-baseline gap-2">
              <button type="button" className="min-w-0 flex-1 truncate py-0.5 text-left hover:underline" title={`Open ${t.name}`} onClick={() => runCommandOn("task-open", t.id)}>
                {t.name}
              </button>
              <span className={cn("shrink-0 tabular-nums", t.behind ? "text-amber-300" : "text-muted-foreground")}>{t.short}</span>
            </li>
          ))}
        </ul>
      ) : (
        <PaceLine line={pace.line} color={color} />
      )}
      {pace.speeds && <PaceSpeeds speeds={pace.speeds} color={color} />}
      {pace.note && <p className="text-muted-foreground">{pace.note}</p>}
    </div>
  );
}

// ---- the graphs. In pixels of a box 320 wide, which grows with the panel up to 420

const [W, LEFT, RIGHT, TOP] = [320, 34, 310, 12];
const Words = ({ x, y, at = "middle", strong, children }: { x: number; y: number; at?: "start" | "middle" | "end"; strong?: boolean; children: ReactNode }) => (
  <text x={x} y={y} textAnchor={at} fontSize={10} fill={strong ? "var(--foreground)" : "var(--muted-foreground)"} className="tabular-nums">
    {children}
  </text>
);
const hours = (h: number) => (h < 1 && h > 0 ? `${Math.round(h * 60)}m` : `${Math.round(h * 100) / 100}h`);

/** A graph under its title, which folds it: the same way for every task. */
function Graph({ title, open, children }: { title: string; open: Switch; children: ReactNode }) {
  const on = useSwitch(open);
  return (
    <details className="max-w-[420px]" open={on} onToggle={(e) => e.currentTarget.open !== open.on() && open.set(e.currentTarget.open)}>
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{title}</summary>
      {on && <div className="mt-1 flex flex-col gap-0.5">{children}</div>}
    </details>
  );
}
/** Done against time: as planned (dashed), so far (whole), and on from there at the same pace (dotted). */
function PaceLine({ line, color }: { line: PaceShown["line"]; color: string }) {
  const [over, setOver] = useState<number | null>(null);
  const [low, H] = [108, 136];
  const X = (h: number) => LEFT + (h / line.max) * (RIGHT - LEFT);
  const Y = (part: number) => low - part * (low - TOP);
  const last = line.points.at(-1)!;
  const seen = over === null ? null : line.points[over];
  const path = [line.from, ...line.points].map((p) => `${X(p.x)},${Y(p.y)}`).join(" ");
  // the point nearest to the pointer, wherever it is over the graph
  const nearest = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    setOver(line.points.reduce((best, p, i) => (Math.abs(X(p.x) - x) < Math.abs(X(line.points[best].x) - x) ? i : best), 0));
  };
  return (
    <Graph title="Done, by the time worked" open={paceLine}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Done, by the time worked. ${line.points.map((p) => p.says).join(". ")}. All of it after ${line.endText} at this pace${line.planned === null ? "" : `, ${line.plannedText} planned`}.`} onPointerMove={nearest} onPointerLeave={() => setOver(null)}>
        {[0, 0.5, 1].map((p) => (
          <g key={p}>
            <line x1={LEFT} x2={RIGHT} y1={Y(p)} y2={Y(p)} stroke="var(--border)" />
            <Words x={LEFT - 5} y={Y(p) + 3.5} at="end">
              {p * 100}%
            </Words>
          </g>
        ))}
        {line.ticks.map((h) => (
          <Words key={h} x={X(h)} y={low + 13}>
            {hours(h)}
          </Words>
        ))}
        {line.planned !== null && <line x1={X(0)} y1={Y(0)} x2={X(line.planned)} y2={Y(1)} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />}
        <line x1={X(last.x)} y1={Y(last.y)} x2={X(line.end)} y2={Y(1)} stroke={color} strokeWidth={2} strokeDasharray="1.5 4.5" strokeLinecap="round" />
        <polyline points={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {seen && <line x1={X(seen.x)} x2={X(seen.x)} y1={TOP} y2={low} stroke="var(--muted-foreground)" strokeWidth={1} />}
        {line.points.map((p, i) => (
          <circle key={p.date} cx={X(p.x)} cy={Y(p.y)} r={i === over ? 5 : 4} fill={color} stroke="var(--background)" strokeWidth={2} />
        ))}
      </svg>
      <div className="flex min-h-4 flex-wrap gap-x-3 text-[11px] text-muted-foreground tabular-nums" aria-hidden>
        {seen ? (
          <span className="text-foreground">{seen.says}</span>
        ) : (
          <>
            <Key color={color}>so far</Key>
            <Key color={color} dash="1.5 4.5">
              at this pace: {line.endText}
            </Key>
            {line.planned !== null && (
              <Key color="var(--muted-foreground)" dash="6 4">
                planned: {line.plannedText}
              </Key>
            )}
          </>
        )}
      </div>
    </Graph>
  );
}
const Key = ({ color, dash, children }: { color: string; dash?: string; children: ReactNode }) => (
  <span className="flex items-center gap-1">
    <svg width={18} height={6}>
      <line x1={1} x2={17} y1={3} y2={3} stroke={color} strokeWidth={2} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
    {children}
  </span>
);

/** How many an hour, each day it was worked on, and what the time left needs. */
function PaceSpeeds({ speeds, color }: { speeds: NonNullable<PaceShown["speeds"]>; color: string }) {
  const [over, setOver] = useState<number | null>(null);
  const [low, H, top] = [78, 96, 20];
  const wide = (RIGHT - LEFT) / speeds.days.length;
  const bar = Math.min(24, wide - 6);
  const Y = (v: number) => low - (v / speeds.max) * (low - top);
  return (
    <Graph title={`${speeds.name} an hour, each day you worked on it`} open={paceSpeeds}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${speeds.name} an hour. ${speeds.days.map((d) => d.says).join(". ")}.${speeds.needed ? ` The time left needs ${speeds.needed.text}.` : ""}`} onPointerLeave={() => setOver(null)}>
        <line x1={LEFT} x2={RIGHT} y1={low} y2={low} stroke="var(--border)" />
        {speeds.days.map((d, i) => {
          const x = LEFT + wide * i + (wide - bar) / 2;
          const r = Math.min(4, low - Y(d.value));
          return (
            <g key={d.date} onPointerEnter={() => setOver(i)} opacity={over === null || over === i ? 1 : 0.6}>
              <rect x={LEFT + wide * i} y={top} width={wide} height={H - top} fill="transparent" />
              <path d={`M${x} ${low}V${Y(d.value) + r}q0 ${-r} ${r} ${-r}H${x + bar - r}q${r} 0 ${r} ${r}V${low}Z`} fill={color} />
              {/* on a full row only the last has its number, and the one under the pointer */}
              {(speeds.days.length <= 5 || i === speeds.days.length - 1 || i === over) && (
                <Words x={x + bar / 2} y={Y(d.value) - 4} strong>
                  {d.text}
                </Words>
              )}
              {(speeds.days.length <= 5 || i % 2 === (speeds.days.length - 1) % 2) && (
                <Words x={x + bar / 2} y={low + 13}>
                  {d.label}
                </Words>
              )}
            </g>
          );
        })}
        {speeds.needed && <line x1={LEFT} x2={RIGHT} y1={Y(speeds.needed.value)} y2={Y(speeds.needed.value)} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />}
      </svg>
      <div className="flex min-h-4 text-[11px] text-muted-foreground tabular-nums" aria-hidden>
        {over !== null ? (
          <span className="text-foreground">{speeds.days[over]?.says}</span>
        ) : (
          speeds.needed && (
            <Key color="var(--muted-foreground)" dash="6 4">
              the time left needs {speeds.needed.text} an hour
            </Key>
          )
        )}
      </div>
    </Graph>
  );
}

// ---- in Review

export function PaceSection({ s, inputs, log, update, info, onOpen }: { s: Shown; inputs: PlanInput; log: LogEntry[]; update: Update; info: (id: string, name?: string) => TaskInfo; onOpen?: (id: string) => void }) {
  const rows = useMemo(() => pacesOf(inputs, log), [inputs, log]);
  return (
    <Section title="Pace" part="pace" list={false}>
      {!rows.length ? (
        <Empty>Mark how far a task is as you work on it (its Checklist), and how fast it goes shows here.</Empty>
      ) : (
        <Table label="Pace" head={["Project or task", "Against its time"]}>
          {rows.map((r) => (
            <NumberRow key={r.id} id={`pace:${r.id}`} s={s} name={<><span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: r.color }} /><Lit text={r.name} /></>} cells={[<span key="s" className={cn(r.pace.state === "behind" && "text-amber-300")}>{r.pace.short || "no length"}</span>]}>
              <tr data-has-found>
                <td colSpan={9} className="py-1 pl-4.5">
                  <div className="border-l border-border pl-2">
                    <PaceBody pace={r.pace} color={r.color} log={log} update={update} />
                  </div>
                </td>
              </tr>
              {(r.pace.group ? r.pace.tasks : [{ id: r.id, name: r.name, short: r.pace.short }]).map((t) => (
                <Behind key={t.id} of={{ workId: t.id, name: t.name }}>
                  <span className="min-w-0 flex-1 basis-40">
                    <TaskName info={info(t.id, t.name)} onOpen={onOpen && (() => onOpen(t.id))} />
                  </span>
                  <Note>{t.short}</Note>
                </Behind>
              ))}
            </NumberRow>
          ))}
        </Table>
      )}
    </Section>
  );
}
