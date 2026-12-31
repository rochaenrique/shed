"use client";

import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import type { LogEntry } from "@/core/log";
import { fmtH } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { InfoTip, NativeSelect } from "./fields";
import { ListerView, type ListRequest, type ListSection } from "./lister-view";
import type { Mutator } from "@/logic/session";
import { archiveAfter, archiveFinished, archiveList, deleteArchived, readArchiveDays, restoreArchived, setArchiveAfter } from "@/logic/archive";
import { listUntouched, setStaleAfter, staleAfter } from "@/logic/stale";
import { useToday } from "./use-now";

/**
 * Archived: the tasks and projects finished long ago (core/archive.ts), out of every other view. Enter shows what was
 * in one and brings it back; Delete removes it for good, with Undo. `inputs` is the whole plan, not what the views show.
 */
export function ArchiveView({ inputs, log, update, request, onRequestDone, onUndo }: { inputs: PlanInput; log: LogEntry[]; update: (m: Mutator, key?: string) => void; request?: ListRequest; onRequestDone?: () => void; onUndo?: () => void }) {
  const today = useToday();
  const list = archiveList(inputs, log, today);
  const sections = (q: string): ListSection[] => [
    {
      id: "archived",
      title: "Archived",
      rows: list.rows(q).map((x) => ({
        key: x.id,
        title: x.name,
        dot: x.color,
        meta: x.meta,
        actions: [{ label: "Restore", run: () => update(restoreArchived(x.id, today)) }],
        remove: () => update(deleteArchived(x.id)),
        editor: () => (
          <div className="flex flex-col gap-1 text-xs">
            <p className="text-muted-foreground">
              Restore puts it back where it was, with its hours and links; its days count from today again. Delete removes it for good.
            </p>
            {x.parts > 0 && (
              <ul className="flex flex-col gap-0.5" aria-label="What was in it">
                {x.inside().map((w) => (
                  <li key={w.id} className="flex justify-between gap-2">
                    <span className="min-w-0 break-words">{w.name}</span>
                    {w.hours ? <span className="text-muted-foreground tabular-nums">{fmtH(w.hours)}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ),
      })),
      empty: list.empty,
    },
  ];
  return <ListerView inputs={inputs} owner="archived-list" label="Archived" placeholder="a task, a project, or something that was in it" sections={sections} request={request} onRequestDone={onRequestDone} onUndo={onUndo} />;
}

/** Settings: after how many days finished work is archived. */
export function ArchiveField({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <DaysField name="Archive finished work" days="Days until finished work is archived" after={archiveAfter(inputs)} usual={(on) => update((d) => archiveFinished(d, on))} set={(n) => update((d) => setArchiveAfter(d, n))}>
      A task or project that has been finished this long leaves the views, the search and the planning. A finished part waits until its whole project is finished. Nothing is lost: Review still counts its hours, and the Archived view brings it back.
    </DaysField>
  );
}

/** Settings: after how many days an untouched task is listed as going stale. */
export function StaleField({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  return (
    <DaysField name="List untouched tasks" days="Days until an untouched task is listed" after={staleAfter(inputs)} usual={(on) => update((d) => listUntouched(d, on))} set={(n) => update((d) => setStaleAfter(d, n))}>
      An open task with no edit and no time logged for this long is listed in Review, Going stale, to archive, keep or finish. The backlog, what repeats, and what starts or is fixed on a day to come aren&apos;t asked about.
    </DaysField>
  );
}

function DaysField({ name, days, after, usual, set, children }: { name: string; days: string; after: number | "never"; /** the usual number, or never */ usual: (on: boolean) => void; set: (n: number) => void; children: ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  const read = text === null ? null : readArchiveDays(text);
  const save = () => {
    if (text === null) return;
    if (read !== null) set(read);
    setText(null);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>{name}</span>
      <NativeSelect
        aria-label={name}
        value={after === "never" ? "never" : "after"}
        onChange={(v) => usual(v !== "never")}
        options={[
          { value: "after", label: "After some days" },
          { value: "never", label: "Never" },
        ]}
      />
      {after !== "never" && (
        <label className="flex items-center gap-1">
          <Input aria-label={days} inputMode="numeric" className="h-7 w-16 text-sm text-foreground" value={text ?? String(after)} aria-invalid={text !== null && read === null} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
          days
        </label>
      )}
      <InfoTip>{children}</InfoTip>
    </div>
  );
}
