"use client";

import { TimeField } from "./pickers";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { AssistantAccess } from "@/core/assistant-access";
import { changeAccess, loadAccess, watchAccess } from "@/lib/assistant-access";
import { readSettings, writeSettings, type DesktopSettings } from "@/lib/desktop-status";
import { setPomodoroNotify, usePomodoroNotify } from "@/lib/pomodoro";
import { listPercents, SEE, smallWindow, smallWindowLeft, smallWindowSee, tellWhenOver } from "@/logic/switches";
import { useSmallWindowSee, useSwitch } from "./use-stores";

type SolverInfo = { available: boolean; version?: string | null; shed?: boolean };

/** The desktop app's settings (tray → Settings…): notifications, start at login, what assistants may do and the planner's solver. This device only. */
export function DesktopSettingsDialog({ open, onOpenChange, onChange }: { open: boolean; onOpenChange: (o: boolean) => void; onChange: (s: DesktopSettings) => void }) {
  const [s, setS] = useState<DesktopSettings>(readSettings);
  const [login, setLogin] = useState<boolean | null>(null);
  const [native, setNative] = useState<SolverInfo | null>(null);
  useEffect(() => {
    if (!open) return;
    void import("@tauri-apps/plugin-autostart").then((a) => a.isEnabled()).then(setLogin, () => setLogin(null));
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<SolverInfo>("solver_info")).then(setNative, () => setNative({ available: false }));
  }, [open]);
  const pomodoroNotify = usePomodoroNotify();
  const percents = useSwitch(listPercents);
  const tells = useSwitch(tellWhenOver);
  const small = useSwitch(smallWindow);
  const leftFirst = useSwitch(smallWindowLeft);
  const see = useSmallWindowSee();
  // what assistants may do (the MCP server's file beside the plans): it can change while this is open, by a yes given to one
  const [access, setAccess] = useState<AssistantAccess | null>(null);
  useEffect(() => {
    if (!open) return;
    const load = () => void loadAccess().then(setAccess, () => setAccess(null));
    load();
    return watchAccess(load);
  }, [open]);
  const allow = (patch: Partial<AssistantAccess>) => void changeAccess(patch).then(setAccess, () => setAccess(null));
  const set = (patch: Partial<DesktopSettings>) => {
    const next = { ...s, ...patch };
    setS(next);
    writeSettings(next);
    onChange(next);
  };
  const toggleLogin = async (on: boolean) => {
    const a = await import("@tauri-apps/plugin-autostart");
    await (on ? a.enable() : a.disable());
    setLogin(await a.isEnabled());
  };
  const row = "flex items-center justify-between gap-3 py-1.5";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Desktop settings</DialogTitle>
          <DialogDescription>For this computer only. Notifications come while shed runs (in the window or the tray).</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col text-sm">
          <label className={row}>
            <span>Notify when a block starts</span>
            <Switch checked={s.blocks} onCheckedChange={(v) => set({ blocks: v })} />
          </label>
          {s.blocks && (
            <label className={row}>
              <span className="text-muted-foreground">When</span>
              <select value={s.blocksBefore} onChange={(e) => set({ blocksBefore: Number(e.target.value) as DesktopSettings["blocksBefore"] })} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs" aria-label="When to notify about a block">
                <option value={0}>as it starts</option>
                <option value={5}>5 minutes before</option>
                <option value={10}>10 minutes before</option>
              </select>
            </label>
          )}
          <label className={row} title="On a List day, a task's time for the day and the day's hours, while the timer runs; on a Timeline day, a block. Each once">
            <span>Notify when a task&apos;s time, a block or the day&apos;s hours are over</span>
            <Switch checked={tells} onCheckedChange={tellWhenOver.set} />
          </label>
          <label className={row}>
            <span>Notify when a pomodoro&apos;s focus or rest ends</span>
            <Switch checked={pomodoroNotify} onCheckedChange={setPomodoroNotify} />
          </label>
          <label className={row}>
            <span>Reminders due, once a day</span>
            <Switch checked={s.reminders} onCheckedChange={(v) => set({ reminders: v })} />
          </label>
          {s.reminders && (
            <label className={row}>
              <span className="text-muted-foreground">At</span>
              <TimeField value={s.remindersAt} onChange={(e) => e.target.value && set({ remindersAt: e.target.value })} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs" aria-label="Reminders notification time" />
            </label>
          )}
          <label className={`${row} border-t border-border/60 pt-3 mt-1.5`}>
            <span>Peek today opens (Ctrl+Alt+T)</span>
            <select value={s.peekAt} onChange={(e) => set({ peekAt: e.target.value === "center" ? "center" : "tray" })} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs" aria-label="Where Peek today opens">
              <option value="tray">by the tray</option>
              <option value="center">in the middle</option>
            </select>
          </label>
          <label className={row} title="Over the other windows while the timer or a pomodoro runs, or a block is on. Drag it anywhere">
            <span>Small window with what is on now</span>
            <Switch checked={small} onCheckedChange={smallWindow.set} />
          </label>
          {small && (
            <>
              <label className={row} title="A press on the number in the window turns it too">
                <span className="text-muted-foreground">Its large number is the time left</span>
                <Switch checked={leftFirst} onCheckedChange={smallWindowLeft.set} />
              </label>
              <label className={row} title="Only its background: the text stays solid">
                <span className="text-muted-foreground">See-through</span>
                <span className="flex items-center gap-2">
                  <input type="range" min={0} max={SEE.max} step={SEE.step} value={see} onChange={(e) => smallWindowSee.set(Number(e.target.value))} className="w-28 accent-primary" aria-label="See-through" />
                  <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{see}%</span>
                </span>
              </label>
            </>
          )}
          <label className={row} title="In Today, Focus and Peek. Off, as time: 2h of 4h done">
            <span>How far tasks are as percentages, on List days</span>
            <Switch checked={percents} onCheckedChange={listPercents.set} />
          </label>
          <label className={row}>
            <span>Start at login (in the tray)</span>
            <Switch checked={!!login} disabled={login === null} onCheckedChange={(v) => void toggleLogin(v)} />
          </label>
          <div role="group" aria-label="Assistants" className="mt-1.5 flex flex-col border-t border-border/60 pt-3">
            <p className="text-xs font-medium text-muted-foreground">Assistants (Claude and others, through shed&apos;s MCP server)</p>
            <label className={row}>
              <span>Change the plan without asking</span>
              <Switch checked={!!access?.allowed} disabled={!access || access.readOnly} onCheckedChange={(v) => allow({ allowed: v })} />
            </label>
            <label className={row}>
              <span>Read only</span>
              <Switch checked={!!access?.readOnly} disabled={!access} onCheckedChange={(v) => allow({ readOnly: v })} />
            </label>
            <p className="text-xs text-muted-foreground">
              {!access
                ? "\u00a0"
                : access.readOnly
                  ? "They can read the plan and change nothing."
                  : access.allowed
                    ? "They can change the plan. Undo takes a change to the plan back."
                    : "The first change asks you, in the assistant. A yes turns this on."}
            </p>
          </div>
          <label className={`${row} border-t border-border/60 pt-3 mt-1.5`}>
            <span>Planner&apos;s solver</span>
            <select value={s.solver} onChange={(e) => set({ solver: e.target.value === "wasm" || e.target.value === "shed" ? e.target.value : "native" })} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs" aria-label="Which solver plans">
              <option value="shed">shed&apos;s own</option>
              <option value="native">HiGHS, native</option>
              <option value="wasm">HiGHS, WASM (in the page)</option>
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            {native === null
              ? "\u00a0"
              : native.available
                ? `Native HiGHS ${native.version}${native.shed ? "; shed's own adds its reader, presolve and a start from the last plan" : ", without shed's own"}. If one fails, shed plans with WASM. Applies from the next plan.`
                : "This build has no native solver: shed plans with WASM."}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
