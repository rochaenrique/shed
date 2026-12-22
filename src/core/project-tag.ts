import type { Work } from "./schema";
import { readName } from "./text-ids";

/**
 * Writing and reading a project in plan text, the way a task says it (`#SO`): the name with its spaces taken
 * out (names are matched ignoring case, spaces and dashes). Apart from project-link.ts so the text modules
 * need no more than this.
 */
export type FindProject = (name: string) => string | undefined;

/** " #SO" for the project with this id, or "" (no id, no work given, or a project that is gone). */
export function projectTag(work: Work[] | undefined, id: string | undefined): string {
  const w = id ? work?.find((x) => x.id === id && !x.parent) : undefined;
  if (!w) return "";
  // two projects of one name (or one with none): the tag is the id
  const plain = norm(w.name) !== "" && work!.filter((x) => !x.parent && !x.reminder && norm(x.name) === norm(w.name)).length < 2;
  return ` #${plain ? w.name.replace(/\s+/g, "") : w.id}`;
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
    (work.find((w) => !w.parent && w.id === name) ?? work.find((w) => !w.parent && !w.reminder && norm(w.name) === norm(name)))?.id;

/**
 * The same for a whole plan's text, whose events and markers are read before its work: a tag may name a project
 * that only the text has (a plan pasted into another), so it stands for it until `settle` gives the id its work got.
 */
export function textProjects(base: Work[], workText: string): { find: FindProject; settle: <T extends { projectId?: string }>(items: T[], work: Work[]) => T[] } {
  const known = projectFinder(base);
  const lines = workText.split(/\r?\n/);
  const names = new Set([...lines.filter((l) => /^\S/.test(l)).map((l) => norm(readName(l.trim()))), ...lines.flatMap((l) => l.match(/^\s+id\s*:\s*(\S+)\s*$/)?.[1] ?? []).map(norm)]);
  names.delete("");
  return {
    find: (name) => known(name) ?? (names.has(norm(name)) ? `#${name}` : undefined),
    settle: (items, work) => {
      const find = projectFinder(work);
      const ids = new Set(work.map((w) => w.id));
      return items.map((x) => {
        const id = x.projectId;
        if (id === undefined || ids.has(id)) return x;
        const name = id.startsWith("#") ? id.slice(1) : base.find((w) => w.id === id)?.name;
        const { projectId: _, ...rest } = x;
        void _;
        const now = name === undefined ? undefined : find(name);
        return (now ? { ...rest, projectId: now } : rest) as typeof x;
      });
    },
  };
}
