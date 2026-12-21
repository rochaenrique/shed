"use client";

import { isProject } from "@/core/projects";
import type { Work } from "@/core/schema";

/**
 * The project an event, a marker or a reminder belongs to (core/project-link.ts): for grouping, colour and
 * navigation, nothing the plan reads. `value` is the group it is linked to (by id), or undefined.
 */
export function ProjectSelect({ work, value, onChange, empty = "no project", className, label = "Project" }: { work: Work[]; value: string | undefined; onChange: (id: string | null) => void; empty?: string; className?: string; label?: string }) {
  const projects = work.filter((w) => isProject(work, w));
  return (
    <select
      value={value && projects.some((p) => p.id === value) ? value : ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={className ?? "h-7 max-w-36 rounded-md border border-border bg-transparent px-1.5 text-xs text-foreground"}
      aria-label={label}
      title="The project it belongs to: listed with the project's tasks, and coloured by it. Planning ignores it."
    >
      <option value="">{empty}</option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** A small tag with the project's name and colour, for rows of events, markers and reminders. */
export function ProjectTag({ project }: { project: Pick<Work, "name" | "color"> | undefined }) {
  if (!project) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/60 px-1 text-[11px] text-muted-foreground" title={`Project ${project.name}`}>
      <span className="inline-block size-1.5 rounded-full" style={{ background: project.color }} />
      {project.name}
    </span>
  );
}
