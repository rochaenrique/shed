import { ARCHIVE_DAYS, archivedIds, archivedItems, isArchived, onWholePlan, readArchiveAfter, restoreWork, withoutArchived, type ArchivedItem } from "@/core/archive";
import { formatShort, type ISODate } from "@/core/dates";
import { viewLog, type LogEntry } from "@/core/log";
import { fmtLogged } from "@/core/schedule";
import type { PlanInput } from "@/core/schema";
import { fold } from "@/core/task-query";
import { removeWork, subtreeIds } from "@/core/work";

/** After how many days finished work is archived. The usual number isn't written down. */
export function setArchiveAfter(d: PlanInput, v: number | "never") {
  if (v === ARCHIVE_DAYS) delete d.archiveAfter;
  else d.archiveAfter = v;
}

/** Whether a task is out of the plan's views, finished long ago (SessionView.archived). */
export const inArchive = (archived: ReadonlySet<string> | null, id: string) => isArchived(archived ?? new Set(), id);

/** The plan without the work archived today: what there still is to do. */
export const livePlan = (inputs: PlanInput, log: LogEntry[], today: ISODate): PlanInput => withoutArchived(inputs, archivedIds(inputs, log, today));

// ---- the Archived view

/** What is archived, the last finished first, with the hours each took. `inputs` is the whole plan, not what the views show. */
export function archiveList(inputs: PlanInput, log: LogEntry[], today: ISODate) {
  const hours = new Map<string, number>();
  for (const a of viewLog(log).actuals) {
    const id = a.workId.split("@")[0];
    hours.set(id, (hours.get(id) ?? 0) + a.hours);
  }
  const items = archivedItems(inputs, log, today).sort((a, b) => (b.finished ?? b.work.archived ?? "").localeCompare(a.finished ?? a.work.archived ?? ""));
  const idsOf = (x: ArchivedItem) => [...subtreeIds(inputs.work, x.work.id)];
  const spent = (x: ArchivedItem) => idsOf(x).reduce((s, id) => s + (hours.get(id) ?? 0), 0);
  return {
    /** those with every word of `q` in their name or in one of their parts' */
    rows: (q: string) =>
      items
        .filter((x) => {
          const hay = fold(idsOf(x).map((id) => inputs.work.find((w) => w.id === id)?.name).join(" "));
          return fold(q).split(/\s+/).every((w) => hay.includes(w));
        })
        .map((x) => ({
          id: x.work.id,
          name: x.work.name,
          color: x.work.color,
          parts: x.parts,
          meta: [x.parts ? `${x.parts} part${x.parts === 1 ? "" : "s"}` : null, spent(x) > 0 ? `${fmtLogged(spent(x))} spent` : null, x.finished ? `finished ${dated(x.finished, today)}` : "dropped"].filter(Boolean).join(" · "),
          /** what was in it */
          inside: () => inputs.work.filter((w) => w.id !== x.work.id && idsOf(x).includes(w.id)).map((w) => ({ id: w.id, name: w.name, hours: hours.get(w.id) ?? 0 })),
        })),
    /** said when there is nothing */
    empty: inputs.archiveAfter === "never" ? "Nothing. Finished work stays in the lists until you archive it (Plan settings)." : `Nothing yet. A task or project comes here ${archiveAfter(inputs)} days after all of it is finished (Plan settings).`,
  };
}
const dated = (d: ISODate, today: ISODate) => `${formatShort(d)}${d.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.slice(0, 4)}`}`;

/** Brings one back where it was; its days count from today again. An edit of the whole plan, as deleting one is: hand it to `update` as it is. */
export const restoreArchived = (id: string, today: ISODate) => onWholePlan((d: PlanInput) => restoreWork(d, [id], today));
/** Removes one for good, with its parts. */
export const deleteArchived = (id: string) =>
  onWholePlan((d: PlanInput) => {
    const { work, removed } = removeWork(d.work, id);
    d.work = work;
    d.locks = d.locks.filter((l) => !removed.has(l.workId.split("@")[0]));
  });

// ---- the setting

/** After how many days, the usual number when none is set. */
export const archiveAfter = (inputs: Pick<PlanInput, "archiveAfter">): number | "never" => inputs.archiveAfter ?? ARCHIVE_DAYS;
/** Archive finished work after the usual number of days, or never. */
export const archiveFinished = (d: PlanInput, on: boolean) => setArchiveAfter(d, on ? ARCHIVE_DAYS : "never");
/** The days typed; null when it's no number of days. */
export function readArchiveDays(text: string): number | null {
  const v = readArchiveAfter(text);
  return typeof v === "number" ? v : null;
}
