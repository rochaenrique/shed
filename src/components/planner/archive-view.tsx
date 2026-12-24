"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { LogEntry } from "@/core/log";
import { fmtH } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { InfoTip, NativeSelect } from "./fields";
import { ListerView, type ListRequest, type ListSection } from "./lister-view";
import type { Mutator } from "@/logic/session";
import { archiveAfter, archiveFinished, archiveList, deleteArchived, readArchiveDays, restoreArchived, setArchiveAfter } from "@/logic/archive";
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

/** Plan settings: after how many days finished work is archived. */
export function ArchiveField({ inputs, update }: { inputs: PlanInput; update: (m: Mutator, key?: string) => void }) {
  const after = archiveAfter(inputs);
  const [text, setText] = useState<string | null>(null);
  const read = text === null ? null : readArchiveDays(text);
  const save = () => {
    if (text === null) return;
    if (read !== null) update((d) => setArchiveAfter(d, read));
    setText(null);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>Archive finished work</span>
      <NativeSelect
        aria-label="Archive finished work"
        value={after === "never" ? "never" : "after"}
        onChange={(v) => update((d) => archiveFinished(d, v !== "never"))}
        options={[
          { value: "after", label: "After some days" },
          { value: "never", label: "Never" },
        ]}
      />
      {after !== "never" && (
        <label className="flex items-center gap-1">
          <Input aria-label="Days until finished work is archived" inputMode="numeric" className="h-7 w-16 text-sm text-foreground" value={text ?? String(after)} aria-invalid={text !== null && read === null} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
          days
        </label>
      )}
      <InfoTip>
        A task or project that has been finished this long leaves the views, the search and the planning. A finished part waits until its whole project is finished. Nothing is lost: Review still counts its hours, and the Archived view brings it back.
      </InfoTip>
    </div>
  );
}
