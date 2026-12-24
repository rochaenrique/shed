import { ARCHIVE_DAYS, isArchived } from "@/core/archive";
import type { PlanInput } from "@/core/schema";

/** After how many days finished work is archived. The usual number isn't written down. */
export function setArchiveAfter(d: PlanInput, v: number | "never") {
  if (v === ARCHIVE_DAYS) delete d.archiveAfter;
  else d.archiveAfter = v;
}

/** Whether a task is out of the plan's views, finished long ago (SessionView.archived). */
export const inArchive = (archived: ReadonlySet<string> | null, id: string) => isArchived(archived ?? new Set(), id);
