"use client";

import { TimeField } from "./pickers";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { AssistantAccess } from "@/core/assistant-access";
import { changeAccess, loadAccess, watchAccess } from "@/lib/assistant-access";
import { sendMenu } from "@/lib/desktop-events";
import { readSettings, writeSettings, type DesktopSettings } from "@/lib/desktop-status";
import { setPomodoroNotify, usePomodoroNotify } from "@/lib/pomodoro";
import { listPercents, SEE, smallWindow, smallWindowSee, tellWhenOver } from "@/logic/switches";
import { cn } from "@/lib/utils";
import { settingsFound } from "@/logic/settings";
import { SettingGroup, SettingRow, SettingsBox, SwitchRow } from "./setting";
import { useKeymap, useSmallWindowSee, useSwitch } from "./use-stores";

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
  const small = useSwitch(smallWindow);
  const see = useSmallWindowSee();
  const peekKey = useKeymap().text("desktop-peek");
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
  const pick = "rounded-md border border-border bg-transparent px-2 py-1 text-xs";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] sm:max-w-[45rem]">
        <DialogHeader>
          <DialogTitle>Desktop settings</DialogTitle>
          <DialogDescription>For this computer only. Notifications come while shed runs (in the window or the tray).</DialogDescription>
        </DialogHeader>
        <SettingsBox where="desktop" className="-m-1 min-h-0 overflow-y-auto p-1">
          {(query) => (
            <div className={cn("grid items-start gap-x-8 gap-y-5", !query.trim() && "sm:grid-cols-2")}>
              <div className="flex min-w-0 flex-col gap-5 empty:hidden">
                <SettingGroup title="Notifications" ids={["notify-blocks", "notify-before", "notify-over", "pomodoro-notify", "notify-reminders", "notify-reminders-at"]}>
                  <SettingRow id="notify-blocks">
                    <Switch checked={s.blocks} onCheckedChange={(v) => set({ blocks: v })} />
                  </SettingRow>
                  <SettingRow id="notify-before" under faint={!s.blocks}>
                    <select value={s.blocksBefore} onChange={(e) => set({ blocksBefore: Number(e.target.value) as DesktopSettings["blocksBefore"] })} className={pick} aria-label="When to notify about a block">
                      <option value={0}>as it starts</option>
                      <option value={5}>5 minutes before</option>
                      <option value={10}>10 minutes before</option>
                    </select>
                  </SettingRow>
                  <SwitchRow id="notify-over" of={tellWhenOver} title="On a List day, a task's time for the day and the day's hours, while the timer runs; on a Timeline day, a block. Each once" />
                  <SettingRow id="pomodoro-notify">
                    <Switch checked={pomodoroNotify} onCheckedChange={setPomodoroNotify} />
                  </SettingRow>
                  <SettingRow id="notify-reminders">
                    <Switch checked={s.reminders} onCheckedChange={(v) => set({ reminders: v })} />
                  </SettingRow>
                  <SettingRow id="notify-reminders-at" under faint={!s.reminders}>
                    <TimeField value={s.remindersAt} onChange={(e) => e.target.value && set({ remindersAt: e.target.value })} className={pick} aria-label="Reminders notification time" />
                  </SettingRow>
                </SettingGroup>
                <SettingGroup title="Assistants" ids={["assistants-allow", "assistants-read-only"]}>
                  <p className="px-1 text-xs text-muted-foreground">Claude and others, through shed&apos;s MCP server.</p>
                  <SettingRow id="assistants-allow">
                    <Switch checked={!!access?.allowed} disabled={!access || access.readOnly} onCheckedChange={(v) => allow({ allowed: v })} />
                  </SettingRow>
                  <SettingRow id="assistants-read-only">
                    <Switch checked={!!access?.readOnly} disabled={!access} onCheckedChange={(v) => allow({ readOnly: v })} />
                  </SettingRow>
                  <p className="px-1 text-xs text-muted-foreground">
                    {!access
                      ? "\u00a0"
                      : access.readOnly
                        ? "They can read the plan and change nothing."
                        : access.allowed
                          ? "They can change the plan. Undo takes a change to the plan back."
                          : "The first change asks you, in the assistant. A yes turns this on."}
                  </p>
                </SettingGroup>
              </div>
              <div className="flex min-w-0 flex-col gap-5 empty:hidden">
                <SettingGroup title="Windows" ids={["peek-place", "small-window", "small-window-size", "small-window-see", "day-percent"]}>
                  <SettingRow id="peek-place" title={peekKey ? `Peek today is ${peekKey}, from any app` : undefined}>
                    <select value={s.peekAt} onChange={(e) => set({ peekAt: e.target.value === "center" ? "center" : "tray" })} className={pick} aria-label="Where Peek today opens">
                      <option value="tray">by the tray</option>
                      <option value="center">in the middle</option>
                    </select>
                  </SettingRow>
                  <SwitchRow id="small-window" of={smallWindow} title="Over the other windows while the timer or a pomodoro runs, or a block is on. Drag it anywhere" />
                  <SettingRow id="small-window-size" under faint={!small} title="Drag its edges: the number grows with it, and it opens again at the size you left">
                    <Button size="xs" variant="outline" onClick={() => sendMenu("small-window-usual")}>
                      Usual size
                    </Button>
                  </SettingRow>
                  <SettingRow id="small-window-see" under faint={!small} title="Only its background: the text stays solid">
                    <input type="range" min={0} max={SEE.max} step={SEE.step} value={see} onChange={(e) => smallWindowSee.set(Number(e.target.value))} className="w-24 accent-primary" aria-label="See-through" />
                    <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{see}%</span>
                  </SettingRow>
                  <SwitchRow id="day-percent" of={listPercents} title="In Today, Focus and Peek. Off, as time: 2h of 4h" />
                </SettingGroup>
                <SettingGroup title="The app" ids={["start-login", "solver"]}>
                  <SettingRow id="start-login" title="In the tray">
                    <Switch checked={!!login} disabled={login === null} onCheckedChange={(v) => void toggleLogin(v)} />
                  </SettingRow>
                  <SettingRow
                    id="solver"
                    note={
                      <p className="mt-1 text-xs text-muted-foreground">
                        {native === null
                          ? "\u00a0"
                          : native.available
                            ? `Native HiGHS ${native.version}${native.shed ? "; shed's own adds its reader, presolve and a start from the last plan" : ", without shed's own"}. If one fails, shed plans with WASM. Applies from the next plan.`
                            : "This build has no native solver: shed plans with WASM."}
                      </p>
                    }
                  >
                    <select value={s.solver} onChange={(e) => set({ solver: e.target.value === "wasm" || e.target.value === "shed" ? e.target.value : "native" })} className={pick} aria-label="Which solver plans">
                      <option value="shed">shed&apos;s own</option>
                      <option value="native">HiGHS, native</option>
                      <option value="wasm">HiGHS, WASM (in the page)</option>
                    </select>
                  </SettingRow>
                </SettingGroup>
              </div>
              {settingsFound(query, "desktop")?.size === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No setting matches here. Ctrl+K finds those of the whole app.</p>}
            </div>
          )}
        </SettingsBox>
      </DialogContent>
    </Dialog>
  );
}
