"use client";

import { ChevronRight, Settings } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { PlanInput } from "@/core/schema";
import { cn } from "@/lib/utils";
import { setPomodoroNotify, usePomodoroNotify } from "@/lib/pomodoro";
import { setKeepHours } from "@/logic/behind";
import { runCommand } from "@/logic/commands";
import { LIST_SORTS, setListSort, setUsualKind } from "@/logic/list-day";
import { setMoves } from "@/logic/progress-animation";
import { toggleReviewTogether } from "@/logic/review-together";
import type { Mutator } from "@/logic/session";
import { desktopFound, settingsFound, settingsIn } from "@/logic/settings";
import { completedReminders, graphFollows, listPercents, marksFollow, movesOnLog, numberDay, numberLeft, paceLine, paceSpeeds, pomodoroCounts, progressInCorner, progressInFocus, progressInPomodoro, progressInTasks, progressInToday, remindExamWork, timerOnTimeline } from "@/logic/switches";
import { setShowDone } from "@/logic/tree";
import { inDesktopApp } from "@/lib/plan-store";
import { AvailabilityPanel, type AvailabilityPart } from "./availability-panel";
import { GeneratedNamesField, NativeSelect } from "./fields";
import { ModifierBar } from "./modifier-bar";
import { Setting, SettingGroup, SettingName, SettingRow, SettingsBox, SwitchRow } from "./setting";
import { useListSort, useReviewTogether, useSearchMode, useSwitch } from "./use-stores";
import { useShowDone } from "./use-tree-state";
import { Zone } from "./prof-zone";

const PLAN_PARTS: AvailabilityPart[] = ["horizon", "approximate"];
const idsOf = (group: string) => settingsIn("settings").filter((s) => s.group === group).map((s) => s.id);
const DAYS = idsOf("Days and names");
const SHOWN = idsOf("What is shown");
const TIMING = idsOf("Timer and pomodoro");
const PICTURES = idsOf("Progress animations");

/**
 * Settings (the view kept its id, `plan-settings`): what the plan is made with, and what this device shows and does, in
 * two columns where there is room. Its search narrows it; every one of them is in logic/settings.ts, which the palette
 * reads to come here.
 */
export function SettingsView({ inputs, update, planId, askRolling, onAskedRolling }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void; planId?: string; askRolling?: number; onAskedRolling: () => void }) {
  return (
    <div data-tour="plan-settings-view" className="@container p-4">
      <SettingsBox where="settings" className="mx-auto max-w-6xl" head={<h2 className="flex items-center gap-2 text-sm font-medium"><Settings className="size-4" /> Settings</h2>}>
        {(query) => (
          <>
            <div data-tour="modifiers">
              <Zone id="ModifierBar"><ModifierBar inputs={inputs} update={update} /></Zone>
            </div>
            <div className={cn("grid items-start gap-x-10 gap-y-6", !query.trim() && "@3xl:grid-cols-2")}>
              <div className="flex min-w-0 flex-col gap-6 empty:hidden">
                <Zone id="AvailabilityPanel"><AvailabilityPanel inputs={inputs} update={update} parts={PLAN_PARTS} askRolling={askRolling} onAskedRolling={onAskedRolling} /></Zone>
                <SettingGroup title="Days and names" ids={DAYS}>
                  <SettingRow id="usual-day" title="A Timeline day is planned at clock times; a List day has about how many hours, and an ordered list. A routine can have its own kind, and any day can be switched">
                    <NativeSelect aria-label="Usual kind of day" value={inputs.dayKind ?? "timeline"} onChange={(v) => update((d) => setUsualKind(d, v))} options={[{ value: "timeline", label: "Timeline days" }, { value: "list", label: "List days" }]} />
                  </SettingRow>
                  <SettingRow id="keep-hours" title="On a List day, says how far you are behind your hours, and what would make up for it">
                    <Switch checked={!!inputs.keepHours} onCheckedChange={(on) => update((d) => setKeepHours(d, on))} />
                  </SettingRow>
                  <Setting id="generated-names" className="px-1 py-1">
                    <GeneratedNamesField value={inputs.generatedNames} onChange={(v) => update((d) => void (v === "date" ? delete d.generatedNames : (d.generatedNames = v)))} />
                  </Setting>
                </SettingGroup>
                <Elsewhere query={query} />
              </div>
              <DeviceSettings planId={planId} />
            </div>
            <NothingFound query={query} />
          </>
        )}
      </SettingsBox>
    </div>
  );
}

function NothingFound({ query }: { query: string }) {
  if (settingsFound(query, "settings")?.size !== 0 || desktopFound(query).length) return null;
  return <p className="py-6 text-center text-sm text-muted-foreground">No setting matches.</p>;
}

/** About how this device shows things and moves, not about the plan (logic/switches.ts). */
function DeviceSettings({ planId }: { planId?: string }) {
  const showDone = useShowDone(planId);
  const sort = useListSort();
  const together = useReviewTogether();
  const [mode, setMode] = useSearchMode();
  const notify = usePomodoroNotify();
  const moves = useSwitch(movesOnLog);
  const [left, ofDay] = [useSwitch(numberLeft), useSwitch(numberDay)];
  return (
    <div className="flex min-w-0 flex-col gap-6 empty:hidden">
      <SettingGroup title="What is shown, on this device" ids={SHOWN}>
        <SwitchRow id="day-percent" of={listPercents} title="In Today, Focus and Peek. Off, as time: 2h of 4h" />
        <SwitchRow id="progress-today" of={progressInToday} title="The ring, and the light tint behind the row; also in Focus and the small window" />
        <SwitchRow id="progress-tasks" of={progressInTasks} title="The ring, and the light tint behind the row" />
        <SwitchRow id="reminders-completed" of={completedReminders} title="In Today: those ticked that day stay at the end of the list" />
        <SwitchRow id="exam-work" of={remindExamWork} title="A line in Today for the next exam nothing is linked to, until you link work or say it needs none" />
        <SettingRow id="day-sort">
          <NativeSelect aria-label="Sort of a List day" value={sort} onChange={setListSort} options={LIST_SORTS.map((s) => ({ value: s.id, label: s.label }))} />
        </SettingRow>
        <SettingRow id="show-done" title="In Tasks and the Graph, for this plan">
          <Switch checked={showDone} onCheckedChange={(on) => setShowDone(planId ?? "", on)} />
        </SettingRow>
        <SwitchRow id="graph-follow" of={graphFollows} title="Selecting a task moves the graph to it" />
        <SwitchRow id="marks-follow" of={marksFollow} title="Selecting another task shows its blocks instead. Off, what was asked for stays" />
        <SwitchRow id="pace-line" of={paceLine} title="The graph is unfolded, in every panel and in Review" />
        <SwitchRow id="pace-speeds" of={paceSpeeds} title="The graph is unfolded, in every panel and in Review" />
        <SettingRow id="review-together" title="Off, the hours of what repeats are said apart">
          <Switch checked={together} onCheckedChange={() => toggleReviewTogether()} />
        </SettingRow>
        <SettingRow id="search-mode">
          <NativeSelect aria-label="How a search reads its words" value={mode} onChange={setMode} options={[{ value: "words", label: "Any order, close spellings" }, { value: "exact", label: "The text as typed" }]} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Timer and pomodoro, on this device" ids={TIMING}>
        <SettingRow id="timer-number" title="On its card and in the small window. A press on the number goes round them">
          <NativeSelect aria-label="The timer's large number is of" value={ofDay ? "day" : "task"} onChange={(v) => numberDay.set(v === "day")} options={[{ value: "task", label: "This task" }, { value: "day", label: "The whole day" }]} />
          <NativeSelect aria-label="The timer's large number is" value={left ? "left" : "worked"} onChange={(v) => numberLeft.set(v === "left")} options={[{ value: "left", label: "Left" }, { value: "worked", label: "Worked" }]} />
        </SettingRow>
        <SwitchRow id="timer-timeline" of={timerOnTimeline} title="To try out. Off, the timer is for List days" />
        <SwitchRow id="pomodoro-counts" of={pomodoroCounts} title="Off, it begins with a focus of its own" />
        <SettingRow id="pomodoro-notify">
          <Switch checked={notify} onCheckedChange={setPomodoroNotify} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Progress animations, on this device" ids={PICTURES}>
        <SwitchRow id="animation-focus" of={progressInFocus} />
        <SwitchRow id="animation-pomodoro" of={progressInPomodoro} title="Off, only the line under the picture shows" />
        <SettingRow id="animation-moves" title="Off, it moves with the hours as they go by, the timer's too">
          <Switch checked={moves} onCheckedChange={setMoves} />
        </SettingRow>
        <SwitchRow id="animation-corner" of={progressInCorner} title="When what you log has no picture in sight; it goes by itself" />
      </SettingGroup>
    </div>
  );
}

const PLACED = settingsIn("settings").filter((s) => s.go);
/** The settings that have a view or a dialog of their own, to go there; while searching, Desktop settings' that match too. */
function Elsewhere({ query }: { query: string }) {
  const placed = PLACED.filter((s) => s.id !== "desktop" || inDesktopApp());
  const desktop = desktopFound(query);
  const link = "flex w-full items-center justify-between gap-3 rounded-md px-1 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <>
      <SettingGroup title="In places of their own" ids={placed.map((s) => s.id)}>
        {placed.map((s) => (
          <Setting key={s.id} id={s.id}>
            <button type="button" className={link} onClick={() => runCommand(s.go!)}>
              <SettingName id={s.id} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </Setting>
        ))}
      </SettingGroup>
      {desktop.length > 0 && (
        <section role="group" aria-label="In Desktop settings" className="flex flex-col">
          <h3 className="mb-1 border-b border-border/60 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">In Desktop settings</h3>
          {desktop.map((s) => (
            <button key={s.id} type="button" className={link} onClick={() => runCommand(`setting-${s.id}`)}>
              <SettingName id={s.id} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </section>
      )}
    </>
  );
}
