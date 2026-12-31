"use client";

import { useEffect, useState } from "react";
import { formatShort } from "@/core/dates";
import { toClock } from "@/core/events";
import { fmtH, fmtLogged, fmtMin } from "@/core/schedule";
import { rangeLabel } from "@/logic/labels";
import { PEEK_AHEAD, type PeekData, type PeekRow } from "@/lib/desktop-status";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";

/**
 * Peek today (desktop app: Ctrl+Alt+T or a click on the tray icon): the day at
 * a glance, read only. The main window has the plan and sends the day here
 * (desktop-bridge.tsx). Clicking a block opens the app at that block in Today;
 * clicking a task's name opens its panel. Esc or clicking elsewhere hides it.
 */
export function PeekWindow() {
  const [data, setData] = useState<PeekData | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!inDesktopApp()) return;
    const stops: (() => void)[] = [];
    let alive = true;
    void (async () => {
      const { emitTo, listen } = await import("@tauri-apps/api/event");
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const ask = () => void emitTo("main", "peek-request", null).catch(() => {});
      const add = (u: () => void) => (alive ? stops.push(u) : u());
      add(await listen<PeekData>("peek-data", (e) => setData(e.payload)));
      add(
        await listen("peek-shown", () => {
          setMore(false);
          ask();
        }),
      );
      add(await getCurrentWindow().onFocusChanged(({ payload: focused }) => void (!focused && getCurrentWindow().hide())));
      ask();
    })();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void hide();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      stops.forEach((s) => s());
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!inDesktopApp()) return <p className="p-4 text-sm text-muted-foreground">This page is the desktop app&apos;s Peek today.</p>;
  if (!data) return <Frame>{null}</Frame>;

  // the rest of today in order, the one on now first (an event counts: a shower before the next task shows first)
  const rest = data.rest ?? [];
  // the one before, the one on now and the next two; the rest behind "Show more" (the user's choice, 10 Dec 2026)
  const near = rest.slice(0, PEEK_AHEAD);
  const far = rest.slice(PEEK_AHEAD);
  const past = data.past ?? null;
  // the first task not on now: "next task", with what's left of it
  const nextTask = rest.find((r) => r.kind === "block" && !r.now);
  const c = data.current;
  return (
    <Frame>
      <header className="flex items-baseline justify-between border-b border-border/60 px-3 py-2">
        <span className="text-sm font-semibold">
          Today <span className="font-normal text-muted-foreground">{formatShort(data.date)}</span>
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {toClock(data.minute)} · done {fmtLogged(data.done)} of {fmtH(data.planned)}
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-2">
        {data.list && data.list.length > 0 && (
          <ol className="mb-2 flex flex-col gap-0.5" aria-label="Today's list">
            {data.list.map((t) => (
              <li key={t.workId}>
                <button type="button" onClick={() => void go(t.workId)} title="Open the task" className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-muted/40">
                  <span className="inline-block size-2 flex-none rounded-full" style={{ background: t.color }} />
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  {t.how && (
                    <span className="text-[11px] tabular-nums text-muted-foreground" title={t.how.title}>
                      {t.how.text}
                    </span>
                  )}
                  <span className="text-xs font-medium tabular-nums">{fmtH(t.hours)}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {data.list?.length && !rest.length ? null : rest.length > 0 ? (
          <>
            <DayBar rows={rest} minute={data.minute} />
            <ol className="mt-2 flex flex-col" aria-label="The rest of today">
              {past && <Row key="past" r={past} minute={data.minute} next={false} left={null} faded />}
              {near.map((r) => (
                <Row key={`${r.kind}-${r.start}-${r.name}`} r={r} minute={data.minute} next={r === nextTask} left={r.kind === "block" && (r.now || r === nextTask) && c?.workId === r.workId ? c : null} />
              ))}
              {far.length > 0 &&
                (more ? (
                  far.map((r) => <Row key={`${r.kind}-${r.start}-${r.name}`} r={r} minute={data.minute} next={r === nextTask} left={null} />)
                ) : (
                  <li>
                    <button type="button" onClick={() => setMore(true)} className="mt-1 w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                      Show {far.length} more, later today
                    </button>
                  </li>
                ))}
            </ol>
          </>
        ) : (
          <p className="mb-3 py-4 text-center text-sm text-muted-foreground">Nothing more today.</p>
        )}

        {data.reminders.length > 0 && (
          <section className="mt-3 border-t border-border/60 pt-2">
            <h3 className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Reminders</h3>
            <ul className="space-y-0.5 text-sm">
              {data.reminders.map((r) => (
                  <li key={r.workId}>
                    <button type="button" onClick={() => void go(r.workId)} title="Open the reminder" className="w-full truncate rounded px-1 text-left hover:bg-muted/40 hover:underline">
                      · {r.name}
                      {r.minutes > 0 && <span className="ml-1 text-xs text-muted-foreground">{r.minutes}m</span>}
                    </button>
                  </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="flex items-center justify-between border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
        <button type="button" onClick={() => void showMain().then(hide)} className="hover:text-foreground">
          Open shed
        </button>
        <span>click a block to open it · Esc closes</span>
      </footer>
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return <main className="flex h-dvh flex-col overflow-hidden border border-border bg-background text-foreground">{children}</main>;
}

/** One line of the timeline: the one on now is lit (with time left); the next task says so and what's left of it. */
function Row({ r, minute, next, left, faded }: { r: PeekRow; minute: number; next: boolean; left: { left: number | null; estimate: number | null } | null; faded?: boolean }) {
  const tag = faded ? "before" : r.now ? `now · ${fmtMin(r.end - minute)} left` : next ? `next task · in ${fmtMin(r.start - minute)}` : null;
  const body = (
    <>
      <Time r={r} />
      <span className="flex min-w-0 flex-1 flex-col">
        {tag && <span className={cn("text-[10px] uppercase tracking-wide", faded ? "text-muted-foreground" : r.now ? "text-emerald-300" : "text-sky-300")}>{tag}</span>}
        {r.kind === "block" ? <Name row={r} /> : <span className="flex items-baseline gap-1.5 text-sm"><span className="inline-block size-2 flex-none rounded-full" style={{ background: r.color }} />{r.name}</span>}
        {r.how && !faded && <span className="text-[11px] tabular-nums text-muted-foreground" title={r.how.title}>{r.how.text}</span>}
        {!r.how && left && left.estimate !== null && left.left !== null && <span className="text-[11px] tabular-nums text-muted-foreground">{fmtH(left.left)} of {fmtH(left.estimate)} left on the task</span>}
      </span>
    </>
  );
  const cls = cn("flex w-full items-start gap-2 rounded border-l-2 px-1.5 py-1 text-left", r.now ? "border-emerald-400 bg-emerald-400/5" : next ? "border-sky-400/70" : "border-transparent", (faded || r.commute) && "text-muted-foreground", faded && "opacity-60");
  return (
    <li>
      {r.kind === "block" ? (
        <button type="button" onClick={() => open(r)} title="Open in Today" className={cn(cls, "hover:bg-muted/40")}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

/** The rest of today as a bar, as Today's day bar: tasks in their colour, events grey, the now line. */
function DayBar({ rows, minute }: { rows: PeekRow[]; minute: number }) {
  const from = Math.min(minute, ...rows.map((r) => r.start));
  const to = Math.max(minute + 60, ...rows.map((r) => r.end));
  const at = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  return (
    <div aria-hidden>
      <div className="relative h-3 overflow-hidden rounded-sm bg-muted/40">
        {rows.map((r) => (
          <span
            key={`${r.kind}-${r.start}-${r.name}`}
            className={cn("absolute inset-y-0.5 rounded-sm", r.kind === "event" && (r.commute ? "opacity-30" : "opacity-60"))}
            style={{ left: at(r.start), width: `calc(${at(r.end)} - ${at(r.start)} - 1px)`, background: r.kind === "event" ? "#64748b" : r.color }}
          />
        ))}
        <span className="absolute inset-y-0 w-0.5 bg-rose-500" style={{ left: at(minute) }} />
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-muted-foreground">
        <span>{toClock(from)}</span>
        <span>{toClock(to)}</span>
      </div>
    </div>
  );
}

const Time = ({ r }: { r: PeekRow }) => (
  <span className="w-[5.5rem] flex-none text-xs tabular-nums text-muted-foreground">
    {rangeLabel(r.start, r.end)}
  </span>
);

/** The task's name: a click on it opens the task's panel (the row opens the block). */
function Name({ row, big }: { row: PeekRow; big?: boolean }) {
  return (
    <span className={cn("flex min-w-0 items-baseline gap-1.5", big ? "my-0.5 text-base font-medium" : "text-sm")}>
      <span className="inline-block size-2 flex-none rounded-full" style={{ background: row.color }} />
      {row.project && <span className="flex-none rounded bg-muted px-1 text-[10px] text-muted-foreground">{row.project}</span>}
      <span
        role="link"
        tabIndex={-1}
        className="truncate hover:underline"
        title="Open the task"
        onClick={(e) => {
          if (!row.workId) return;
          e.stopPropagation();
          void go(row.workId);
        }}
      >
        {row.name}
      </span>
    </span>
  );
}


async function hide() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().hide();
}
async function showMain() {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("show_main");
}
/** The app in front, at this block (or the task's panel when no start). */
async function go(workId: string, start?: number) {
  const { emitTo } = await import("@tauri-apps/api/event");
  await showMain();
  await emitTo("main", "peek-open", { workId, ...(start !== undefined && { start }) });
  await hide();
}
const open = (r: PeekRow) => r.workId && void go(r.workId, r.start);

