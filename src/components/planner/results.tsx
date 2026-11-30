"use client";

import { AlertTriangle, Info, XCircle } from "lucide-react";
import { useState } from "react";
import { formatShort, WEEKDAY_SHORT } from "@/core/dates";
import type { Fix } from "@/core/overcommit";
import { fmtH, type Schedule } from "@/core/schedule";
import { entry, viewLog, type LogEntry } from "@/core/log";
import { cn } from "@/lib/utils";
import { NumField } from "./fields";
import type { RecordLog } from "./use-planner";

export function IssuesBanner({ sched, solveError, onFix }: { sched: Schedule | null; solveError: string | null; onFix?: (fix: Fix) => void }) {
  const [open, setOpen] = useState(false);
  const all = [...(solveError ? [{ severity: "error" as const, message: `Could not schedule: ${solveError}` }] : []), ...(sched?.issues ?? [])];
  const oc = sched?.overcommit ?? null;
  const folded = oc ? all.filter((i) => "folded" in i && i.folded) : [];
  const issues = oc ? all.filter((i) => !("folded" in i && i.folded)) : all;
  if (issues.length === 0 && !oc)
    return sched ? <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">Everything fits.</div> : null;
  return (
    <div className="flex flex-col gap-1">
      {oc && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" data-testid="overcommit">
          <div className="flex items-start gap-2 font-medium text-red-300">
            <XCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              {fmtH(oc.total)} more than you have{oc.byWhen ? `, first by ${formatShort(oc.byWhen)} (${fmtH(oc.gapByWhen)} short then)` : ""}.
            </span>
          </div>
          <ul className="mt-1 ml-6 flex flex-col gap-0.5 text-xs text-red-200/90">
            {oc.groups.slice(0, 5).map((g) => (
              <li key={g.id}>
                <span className="tabular-nums">{fmtH(g.short)}</span> from {g.name}
                {g.items.length > 0 && <span className="text-red-200/60"> ({g.items.slice(0, 4).map((i) => `${i.name} ${fmtH(i.short)}`).join(", ")}{g.items.length > 4 ? ", …" : ""})</span>}
              </li>
            ))}
            {oc.groups.length > 5 && <li className="text-red-200/60">and {oc.groups.length - 5} more groups</li>}
          </ul>
          {oc.suggestions.length > 0 && (
            <div className="mt-2 ml-6 flex flex-col gap-1">
              <span className="text-xs text-red-200/70">Ways to fit it:</span>
              {oc.suggestions.map((sg, k) => (
                <div key={k} className="flex items-center gap-2 text-xs">
                  <span className="flex-1">{sg.text}.</span>
                  {onFix && (
                    <button type="button" onClick={() => onFix(sg.fix)} className="rounded border border-red-300/30 px-2 py-0.5 hover:bg-red-300/10">
                      Apply
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {folded.length > 0 && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="mt-2 ml-6 text-xs text-red-200/70 underline-offset-2 hover:underline">
              {open ? "Hide" : "Show"} {folded.length} detail{folded.length > 1 ? "s" : ""}
            </button>
          )}
          {open && (
            <ul className="mt-1 ml-6 flex flex-col gap-0.5 text-xs text-red-200/80">
              {folded.map((i, k) => (
                <li key={k}>{i.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {issues.map((i, k) => {
        const Icon = i.severity === "error" ? XCircle : i.severity === "warning" ? AlertTriangle : Info;
        return (
          <div
            key={k}
            className={cn(
              "flex items-start gap-2 rounded-md border px-3 py-1.5 text-sm",
              i.severity === "error" && "border-red-500/30 bg-red-500/10 text-red-300",
              i.severity === "warning" && "border-amber-500/30 bg-amber-500/10 text-amber-200",
              i.severity === "info" && "border-border bg-muted/40 text-muted-foreground",
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" />
            {i.message}
          </div>
        );
      })}
    </div>
  );
}

export function WeeklyBars({ sched }: { sched: Schedule }) {
  const max = Math.max(1, ...sched.weeks.map((w) => Math.max(w.capacity, w.hours.reduce((a, b) => a + b, 0))));
  const H = 180;
  const fixed = sched.buckets.map((b, i) => ({ b, i })).filter(({ b }) => b.mode === "fixed");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-3 overflow-x-auto pb-1">
        {sched.weeks.map((w) => {
          const total = w.hours.reduce((a, b) => a + b, 0);
          return (
            <div key={w.start} className="flex w-24 shrink-0 flex-col items-center gap-1">
              <span className="text-xs tabular-nums">{fmtH(total)}</span>
              <div className="relative w-full" style={{ height: H }}>
                <div className="absolute inset-x-0 bottom-0 rounded-t-md border border-dashed border-muted-foreground/50" style={{ height: (w.capacity / max) * H }} title={`capacity ${fmtH(w.capacity)}`} />
                <div className="absolute inset-x-2 bottom-0 flex flex-col-reverse overflow-hidden rounded-t-sm">
                  {w.hours.map((h, i) =>
                    h > 0 ? (
                      <div key={i} style={{ height: (h / max) * H, background: sched.buckets[i].color }} title={`${sched.buckets[i].name}: ${fmtH(h)}`} className="flex items-center justify-center overflow-hidden text-[10px] font-medium text-black/70">
                        {(h / max) * H > 14 ? fmtH(h) : ""}
                      </div>
                    ) : null,
                  )}
                </div>
              </div>
              <span className="text-xs text-muted-foreground">wk of {formatShort(w.start)}</span>
              <span className="text-[10px] text-muted-foreground/70 tabular-nums">cap {fmtH(w.capacity)}</span>
              {w.slack >= 0.25 && (
                <span className="text-[10px] text-muted-foreground/70 tabular-nums" title="Range-estimate time this week that could still be cut before anything is short">
                  slack {fmtH(w.slack)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {fixed.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 pr-3 text-left font-normal">Done by end of week</th>
                {sched.weeks.map((w) => (
                  <th key={w.start} className="px-2 py-1 text-right font-normal">
                    {formatShort(w.start)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fixed.map(({ b, i }) => (
                <tr key={b.id} className="border-t border-border/50">
                  <td className="py-1 pr-3">
                    <span className="mr-2 inline-block size-2 rounded-full" style={{ background: b.color }} />
                    {b.name}
                  </td>
                  {sched.weeks.map((w) => {
                    const p = w.progress[i];
                    return (
                      <td key={w.start} className={cn("px-2 py-1 text-right", w.start > b.to && "text-muted-foreground/40")}>
                        {p === null ? "–" : `${Math.round(p * 100)}%`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Heatmap({ sched, onSelect, selected }: { sched: Schedule; onSelect: (d: string) => void; selected: string | null }) {
  const max = Math.max(0.25, ...sched.alloc.flat());
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-[2px] text-xs">
        <tbody>
          {sched.buckets.map((b, bi) => (
            <tr key={b.id}>
              <td className="sticky left-0 z-10 bg-background pr-2 whitespace-nowrap">
                <span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: b.color }} />
                {b.name}
              </td>
              {sched.days.map((d, di) => {
                const h = sched.alloc[bi][di];
                const inWindow = d.date >= b.from && d.date <= b.to;
                return (
                  <td
                    key={d.date}
                    onClick={() => onSelect(d.date)}
                    title={`${b.name} · ${formatShort(d.date)}: ${fmtH(h)}`}
                    className={cn("size-5 min-w-5 cursor-pointer rounded-[3px]", !inWindow && "opacity-30", selected === d.date && "ring-1 ring-foreground")}
                    style={{ background: h > 0 ? withAlpha(b.color, 0.25 + 0.75 * (h / max)) : "var(--muted)" }}
                  />
                );
              })}
            </tr>
          ))}
          <tr>
            <td />
            {sched.days.map((d) => (
              <td key={d.date} className="text-center text-[9px] text-muted-foreground">
                {d.weekday === 0 ? Number(d.date.slice(8)) : ""}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function DayDetail({ sched, date, log, record }: { sched: Schedule; date: string; log: LogEntry[]; record: RecordLog }) {
  const di = sched.days.findIndex((d) => d.date === date);
  if (di < 0) return <p className="text-sm text-muted-foreground">Pick a day on the timeline.</p>;
  const day = sched.days[di];
  const total = Math.max(day.capacity, day.allocated, 0.25);
  const actuals = viewLog(log).actuals;
  const actualOf = (bucketId: string) => actuals.find((a) => a.workId === bucketId && a.date === date)?.hours;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium">
          {WEEKDAY_SHORT[day.weekday]} {formatShort(day.date)}
        </h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {fmtH(day.allocated)} planned · {fmtH(day.capacity)} available
        </span>
      </div>

      {/* 15-minute session strip */}
      <div className="relative h-8 w-full overflow-hidden rounded-md bg-muted/40">
        {day.sessions.map((s, i) => (
          <div
            key={i}
            className="absolute inset-y-0 flex items-center justify-center overflow-hidden border-r border-background text-[10px] font-medium text-black/70"
            style={{ left: `${(s.start / total) * 100}%`, width: `${(s.duration / total) * 100}%`, background: sched.buckets[s.bucketIndex].color }}
            title={`${sched.buckets[s.bucketIndex].name}: ${fmtH(s.duration)}`}
          >
            {fmtH(s.duration)}
          </div>
        ))}
        {Array.from({ length: Math.floor(total * 4) }, (_, q) => (
          <div key={q} className={cn("pointer-events-none absolute inset-y-0 w-px", q % 4 === 0 ? "bg-background/60" : "bg-background/20")} style={{ left: `${((q / 4) / total) * 100}%` }} />
        ))}
      </div>
      <ol className="flex flex-col gap-0.5 text-sm">
        {day.sessions.map((s, i) => (
          <li key={i} className="flex items-center gap-2 tabular-nums">
            <span className="w-24 text-xs text-muted-foreground">
              +{fmtH(s.start) === "0m" ? "0h" : fmtH(s.start)} → +{fmtH(s.start + s.duration)}
            </span>
            <span className="inline-block size-2 rounded-full" style={{ background: sched.buckets[s.bucketIndex].color }} />
            {sched.buckets[s.bucketIndex].name}
            <span className="ml-auto text-muted-foreground">{fmtH(s.duration)}</span>
          </li>
        ))}
        {day.sessions.length === 0 && <li className="text-muted-foreground">Nothing planned.</li>}
      </ol>

      <div className="flex flex-col gap-1.5 border-t border-border/60 pt-3">
        <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Log what actually happened</h4>
        {sched.buckets.map((b, bi) => {
          const actual = actualOf(b.id);
          return (
            <div key={b.id} className="flex items-center gap-2 text-sm">
              <span className="inline-block size-2 rounded-full" style={{ background: b.color }} />
              <span className="flex-1 truncate">{b.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">plan {fmtH(sched.alloc[bi][di])}</span>
              <NumField
                className="w-20"
                value={actual ?? sched.alloc[bi][di]}
                min={0}
                max={24}
                step={0.25}
                suffix="h"
                aria-label={`${b.name} actual hours`}
                onChange={(v) => record([entry({ kind: "checkin", workId: b.id, date, hours: v, block: "day" })], { coalesce: true })}
              />
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">Logged hours count once you re-plan from a later date (header → Re-plan).</p>
      </div>
    </div>
  );
}

export function Explanation({ sched }: { sched: Schedule }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-muted-foreground">
      {sched.explanation.map((l, i) => (
        <li key={i}>{l}</li>
      ))}
    </ul>
  );
}

function withAlpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a.toFixed(2)})`;
}
