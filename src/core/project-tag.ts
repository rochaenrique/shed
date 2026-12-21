import type { Work } from "./schema";

/**
 * Writing and reading a project in plan text, the way a task says it (`#SO`): the name with its spaces taken
 * out (names are matched ignoring case, spaces and dashes). Apart from project-link.ts so the text modules
 * need no more than this.
 */
export type FindProject = (name: string) => string | undefined;

/** " #SO" for the project with this id, or "" (no id, no work given, or a project that is gone). */
export function projectTag(work: Work[] | undefined, id: string | undefined): string {
  const w = id ? work?.find((x) => x.id === id && !x.parent) : undefined;
  return w ? ` #${w.name.replace(/\s+/g, "")}` : "";
}

/** A title and the project tag at its end ("Calculus exam #SO"): the title without it, and the project when it names one. */
export function splitTag(text: string, find?: FindProject): { title: string; projectId?: string } {
  const m = text.match(/^(.*\S)\s+#(\S+)$/);
  const id = m && find?.(m[2]);
  return m && id ? { title: m[1], projectId: id } : { title: text };
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** The project a tag names, by exact name (case, spaces and dashes ignored; no prefix: "#3" must not take "3D art"). */
export const projectFinder =
  (work: Work[]): FindProject =>
  (name) =>
    work.find((w) => !w.parent && !w.reminder && norm(w.name) === norm(name))?.id;
