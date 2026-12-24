"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { ARCHIVE_DAYS, archivedItems, onWholePlan, readArchiveAfter, restoreWork, type ArchivedItem } from "@/core/archive";
import { formatShort } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { fmtH } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { fold } from "@/core/task-query";
import { removeWork, subtreeIds } from "@/core/work";
import { InfoTip, NativeSelect } from "./fields";
import { ListerView, type ListRequest, type ListSection } from "./lister-view";
import type { Mutator } from "@/logic/session";
import { useToday } from "./use-now";

/**
 * Archived: the tasks and projects finished long ago (core/archive.ts), out of every other view. Enter shows what was
 * in one and brings it back; Delete removes it for good, with Undo. `inputs` is the whole plan, not what the views show.
 */
export function ArchiveView({ inputs, log, update, request, onRequestDone, onUndo }: { inputs: PlanInput; log: LogEntry[]; update: (m: Mutator, key?: string) => void; request?: ListRequest; onRequestDone?: () => void; onUndo?: () => void }) {
  const today = useToday();
  const hours = new Map<string, number>();
  for (const a of viewLog(log).actuals) {
    const id = a.workId.split("@")[0];
    hours.set(id, (hours.get(id) ?? 0) + a.hours);
  }
  const items = archivedItems(inputs, log, today).sort((a, b) => (b.finished ?? b.work.archived ?? "").localeCompare(a.finished ?? a.work.archived ?? ""));
  const idsOf = (x: ArchivedItem) => [...subtreeIds(inputs.work, x.work.id)];
  const spent = (x: ArchivedItem) => idsOf(x).reduce((s, id) => s + (hours.get(id) ?? 0), 0);
  const sections = (q: string): ListSection[] => [
    {
      id: "archived",
      title: "Archived",
      rows: items
        .filter((x) => {
          const hay = fold(idsOf(x).map((id) => inputs.work.find((w) => w.id === id)?.name).join(" "));
          return fold(q).split(/\s+/).every((w) => hay.includes(w));
        })
        .map((x) => ({
          key: x.work.id,
          title: x.work.name,
          dot: x.work.color,
          meta: [x.parts ? `${x.parts} part${x.parts === 1 ? "" : "s"}` : null, spent(x) > 0 ? `${fmtH(spent(x))} spent` : null, x.finished ? `finished ${dated(x.finished, today)}` : "dropped"].filter(Boolean).join(" · "),
          actions: [{ label: "Restore", run: () => update(onWholePlan((d) => restoreWork(d, [x.work.id], today))) }],
          remove: () => update(onWholePlan((d) => removeArchived(d, x.work.id))),
          editor: () => (
            <div className="flex flex-col gap-1 text-xs">
              <p className="text-muted-foreground">
                Restore puts it back where it was, with its hours and links; its days count from today again. Delete removes it for good.
              </p>
              {x.parts > 0 && (
                <ul className="flex flex-col gap-0.5" aria-label="What was in it">
                  {inputs.work
                    .filter((w) => w.id !== x.work.id && idsOf(x).includes(w.id))
                    .map((w) => (
                      <li key={w.id} className="flex justify-between gap-2">
                        <span className="min-w-0 break-words">{w.name}</span>
                        {hours.get(w.id) ? <span className="text-muted-foreground tabular-nums">{fmtH(hours.get(w.id)!)}</span> : null}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          ),
        })),
      empty: inputs.archiveAfter === "never" ? "Nothing. Finished work stays in the lists until you archive it (Plan settings)." : `Nothing yet. A task or project comes here ${inputs.archiveAfter ?? ARCHIVE_DAYS} days after all of it is finished (Plan settings).`,
    },
  ];
  return <ListerView inputs={inputs} owner="archived-list" label="Archived" placeholder="a task, a project, or something that was in it" sections={sections} request={request} onRequestDone={onRequestDone} onUndo={onUndo} />;
}

const dated = (d: string, today: string) => `${formatShort(d)}${d.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.slice(0, 4)}`}`;

function removeArchived(d: PlanInput, id: string) {
  const { work, removed } = removeWork(d.work, id);
  d.work = work;
  d.locks = d.locks.filter((l) => !removed.has(l.workId.split("@")[0]));
}

/** Plan settings: after how many days finished work is archived. */
export function ArchiveField({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const after = inputs.archiveAfter ?? ARCHIVE_DAYS;
  const [text, setText] = useState<string | null>(null);
  const read = text === null ? null : readArchiveAfter(text);
  const save = () => {
    if (text === null) return;
    if (typeof read === "number") update((d) => setArchiveAfter(d, read));
    setText(null);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>Archive finished work</span>
      <NativeSelect
        aria-label="Archive finished work"
        value={after === "never" ? "never" : "after"}
        onChange={(v) => update((d) => setArchiveAfter(d, v === "never" ? "never" : ARCHIVE_DAYS))}
        options={[
          { value: "after", label: "After some days" },
          { value: "never", label: "Never" },
        ]}
      />
      {after !== "never" && (
        <label className="flex items-center gap-1">
          <Input aria-label="Days until finished work is archived" inputMode="numeric" className="h-7 w-16 text-sm text-foreground" value={text ?? String(after)} aria-invalid={text !== null && typeof read !== "number"} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
          days
        </label>
      )}
      <InfoTip>
        A task or project that has been finished this long leaves the views, the search and the planning. A finished part waits until its whole project is finished. Nothing is lost: Review still counts its hours, and the Archived view brings it back.
      </InfoTip>
    </div>
  );
}

/** The usual number of days isn't written down. */
export function setArchiveAfter(d: PlanInput, v: number | "never") {
  if (v === ARCHIVE_DAYS) delete d.archiveAfter;
  else d.archiveAfter = v;
}
