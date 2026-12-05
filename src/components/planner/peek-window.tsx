"use client";

import { useEffect, useState } from "react";
import { formatShort } from "@/core/dates";
import { toClock } from "@/core/events";
import { fmtH } from "@/core/schedule";
import { PEEK_NEAR, type PeekData, type PeekRow } from "@/lib/desktop-status";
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

  const near = data.later.filter((r) => r.start < data.minute + PEEK_NEAR);
  const far = data.later.filter((r) => r.start >= data.minute + PEEK_NEAR);
  const c = data.current;
  return (
    <Frame>
      <header className="flex items-baseline justify-between border-b border-border/60 px-3 py-2">
        <span className="text-sm font-semibold">
          Today <span className="font-normal text-muted-foreground">{formatShort(data.date)}</span>
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {toClock(data.minute)} · done {fmtH(data.done)} of {fmtH(data.planned)}
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-2">
        {c ? (
          <button
            type="button"
            onClick={() => open(c)}
            title="Open in Today"
            className={cn("mb-3 w-full rounded-md border px-3 py-2 text-left hover:bg-muted/40", c.now ? "border-emerald-400/60 bg-emerald-400/5" : "border-border")}
          >
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{c.now ? `now · ${c.end - data.minute}m left` : `next · in ${fmtMin(c.start - data.minute)}`}</span>
            <Name row={c} big />
            <span className="block text-xs tabular-nums text-muted-foreground">
              {toClock(c.start)}–{toClock(c.end)}
              {c.estimate !== null && c.left !== null && ` · ${fmtH(c.left)} of ${fmtH(c.estimate)} left on the task`}
            </span>
          </button>
        ) : (
          <p className="mb-3 py-4 text-center text-sm text-muted-foreground">Nothing more planned today.</p>
        )}

        {near.length > 0 && <Rows rows={near} />}
        {far.length > 0 &&
          (more ? (
            <Rows rows={far} />
          ) : (
            <button type="button" onClick={() => setMore(true)} className="mt-1 w-full rounded-md py-1 text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground">
              Show {far.length} more, later today
            </button>
          ))}

        {data.reminders.length > 0 && (
          <section className="mt-3 border-t border-border/60 pt-2">
            <h3 className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Reminders</h3>
            <ul className="space-y-0.5 text-sm">
              {data.reminders.map((r) => (
                <li key={r}>· {r}</li>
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

function Rows({ rows }: { rows: PeekRow[] }) {
  return (
    <ul className="space-y-0.5">
      {rows.map((r) => (
        <li key={`${r.kind}-${r.start}-${r.name}`}>
          {r.kind === "block" ? (
            <button type="button" onClick={() => open(r)} title="Open in Today" className="flex w-full items-baseline gap-2 rounded px-1 py-1 text-left hover:bg-muted/40">
              <Time r={r} />
              <Name row={r} />
            </button>
          ) : (
            <div className="flex items-baseline gap-2 px-1 py-1 text-muted-foreground">
              <Time r={r} />
              <span className="text-sm">{r.name}</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

const Time = ({ r }: { r: PeekRow }) => (
  <span className="w-[5.5rem] flex-none text-xs tabular-nums text-muted-foreground">
    {toClock(r.start)}–{toClock(r.end)}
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

const fmtMin = (m: number) => (m >= 60 ? fmtH(m / 60) : `${m}m`);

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

