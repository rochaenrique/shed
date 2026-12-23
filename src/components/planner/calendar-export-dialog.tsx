"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatShort } from "@/core/dates";
import { DEFAULT_ICS, icsUntil, planToIcs, type IcsOptions } from "@/core/ics";
import type { LogEntry } from "@/core/log";
import type { Schedule } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { DurationField } from "./fields";
import { useToday } from "./use-now";

/**
 * Calendar export (TODO P5): an .ics file for a dedicated calendar on the
 * phone. One way: re-export after a re-plan and import it again.
 */
export function CalendarExportDialog({
  open,
  onOpenChange,
  inputs,
  sched,
  log,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  inputs: PlanInput;
  sched: Schedule | null;
  log: LogEntry[];
}) {
  const [opts, setOpts] = useState<IcsOptions>(DEFAULT_ICS);
  const [fromToday, setFromToday] = useState(true);
  const today = useToday();
  const from = fromToday && today > inputs.horizon.start && today <= inputs.horizon.end ? today : inputs.horizon.start;
  const check = (k: "events" | "blocks" | "markers", label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} />
      {label}
    </label>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send to your calendar</DialogTitle>
          <DialogDescription>
            Downloads an .ics file. Import it into a calendar of its own (e.g. a new &quot;shed&quot; calendar in Google Calendar), so it never mixes with your other events. After a re-plan, export
            again and import into the same calendar.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {check("blocks", "Planned blocks (the accepted plan where there is one)")}
          {check("events", "Events (classes, meetings)")}
          {check("markers", "Markers, with reminders as alarms")}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={opts.alarmMinutes !== null} onChange={(e) => setOpts((o) => ({ ...o, alarmMinutes: e.target.checked ? 10 : null }))} />
            Alarm
            {opts.alarmMinutes !== null && (
              <>
                <DurationField
                  unit="m"
                  min={0}
                  max={240}
                  presets={[5, 10, 15, 30, 60]}
                  value={opts.alarmMinutes}
                  onChange={(v) => setOpts((o) => ({ ...o, alarmMinutes: Math.round(v) }))}
                  className="w-20"
                  aria-label="Alarm, how long before"
                />
                before blocks and events
              </>
            )}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={fromToday} onChange={(e) => setFromToday(e.target.checked)} />
            From today on
          </label>
          {inputs.horizon.rolling && <p className="text-xs text-muted-foreground">The plan&apos;s end is rolling: the next three months are exported, to {formatShort(icsUntil(inputs, today))}.</p>}
          <p className="text-xs text-muted-foreground">
            Some calendars (Google Calendar among them) ignore alarms in imported files. If yours does, set a default notification on that calendar instead.
          </p>
        </div>
        <DialogFooter>
          <Button
            onClick={() => {
              const ics = planToIcs(inputs, sched, log, { ...opts, from });
              const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = `${inputs.name || "plan"}.ics`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              onOpenChange(false);
            }}
          >
            Download .ics
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
