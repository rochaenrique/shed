import { splitGenName } from "@/core/gen-name";
import { generatedWork } from "@/core/generate";
import type { Schedule } from "@/core/schedule";
import type { PlanInput, Work } from "@/core/schema";
import { pathText, projectPath } from "@/core/task-path";

/**
 * How a task is shown anywhere in the app: its color, its project (a chip),
 * its name, and for a generated one (a repeat's occurrence, a task an event
 * makes) the date it is for (↻ chip). A part of a generated group (a repeat's
 * "Session") takes its group's name and date: "TSO · Session ↻ W50".
 */
export interface TaskInfo {
  id: string;
  /** the name without the ↻ date */
  base: string;
  /** the ↻ date it's for, when generated */
  tag?: string;
  color: string;
  /** where it is, as the chip says it: its project, then the groups down to its own (`SO › Section 5 › Problems`, the middle cut when long) */
  project?: string;
  /** the same path, whole, in the chip's tooltip */
  path?: string[];
  /** it has notes or a link ("notes and a link") */
  more?: string;
}

/** A lookup of tasks as shown, generated ones included. Build it once per render. */
export function taskInfoLookup(inputs: PlanInput, sched?: Schedule | null): (id: string, fallbackName?: string) => TaskInfo {
  const all = [...inputs.work, ...generatedWork(inputs)];
  const byId = new Map<string, Work>(all.map((w) => [w.id, w]));
  const buckets = new Map((sched?.buckets ?? []).map((b) => [b.id, b]));
  return (id, fallbackName) => {
    const w = byId.get(id);
    const b = buckets.get(id);
    const name = w?.name ?? b?.name ?? fallbackName ?? id;
    const path = projectPath(all, id, byId);
    const project = path[0];
    const own = splitGenName(name);
    let base = own?.base ?? name;
    let tag = own?.tag;
    // a part of a generated group: the group gives the date (and its name, unless it's the project)
    if (!own)
      for (let x = w?.parent ? byId.get(w.parent) : undefined; x; x = x.parent ? byId.get(x.parent) : undefined) {
        const g = splitGenName(x.name);
        if (!g) continue;
        tag = g.tag;
        if (g.base !== project) base = `${g.base} · ${base}`;
        break;
      }
    // a project chip that only repeats the name ("Shave" in project Shave) says nothing
    const chip = project && !(path.length === 1 && project.toLowerCase() === base.toLowerCase()) ? pathText(path) : undefined;
    const more = [w?.notes && "notes", w?.link && "a link"].filter(Boolean).join(" and ");
    return { id, base, tag, color: b?.color ?? w?.color ?? "#888888", ...(chip && { project: chip, path }), ...(more && { more }) };
  };
}
