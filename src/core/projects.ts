import type { PlanInput, Work } from "./schema";

/**
 * Projects (areas): a project is a top-level group of work, like "SO" or
 * "IRM". No separate concept in the model: the tree already groups, rolls
 * up and is reviewed by top-level group.
 *
 * Something that belongs to several projects ("Write flashcards (SO, IRM)")
 * becomes one task per project, each under its project, so each project's
 * time, progress and deadlines stay separate.
 */

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/**
 * Is this a project? A top-level item that holds tasks, or an empty
 * top-level group (no time of its own yet). A top-level item with time of
 * its own and no parts is a loose task: it shows under "No project".
 */
export function isProject(work: Work[], w: Work): boolean {
  if (w.parent) return false;
  if (work.some((x) => x.parent === w.id)) return true;
  return w.demand.kind === "fixed" && w.demand.hours === 0 && !w.demand.min && !w.demand.max;
}

/** Moves a task into a project (or out of every project with `null`), keeping its settings. */
export function moveToProject(d: Pick<PlanInput, "work">, workId: string, projectId: string | null): void {
  const w = d.work.find((x) => x.id === workId);
  if (!w || w.id === projectId) return;
  if (projectId === null) delete w.parent;
  else {
    w.parent = projectId;
    // its parts move with it; it goes last among the project's tasks
    const i = d.work.indexOf(w);
    d.work.splice(i, 1);
    const last = d.work.map((x, k) => (x.parent === projectId || x.id === projectId ? k : -1)).reduce((a, b) => Math.max(a, b), -1);
    d.work.splice(last + 1, 0, w);
  }
}

/** The top-level group a work item sits in (itself when it is top level). */
export function projectOf(work: Work[], id: string): Work | undefined {
  const byId = new Map(work.map((w) => [w.id, w]));
  let w = byId.get(id);
  while (w?.parent && byId.get(w.parent)) w = byId.get(w.parent);
  return w;
}

/**
 * A task's name with its project, for messages (TODO 26): "IRM · Prep Thu 3 Dec".
 * Top-level items and work generated under an event's own group keep their name.
 */
export function taskLabel(work: Work[], id: string): string {
  const w = work.find((x) => x.id === id);
  if (!w) return id;
  const p = projectOf(work, id);
  return p && p.id !== id && !p.id.startsWith("gen:") ? `${p.name} · ${w.name}` : w.name;
}

/** A top-level group by name (case, spaces and dashes ignored). */
export function findProject(work: Work[], name: string): Work | undefined {
  const k = norm(name);
  return work.find((w) => !w.parent && norm(w.name) === k) ?? work.find((w) => !w.parent && norm(w.name).startsWith(k));
}

/** Finds the project, or adds it as an empty top-level group. */
export function ensureProject(d: Pick<PlanInput, "work">, name: string, newId: () => string, palette: string[]): Work {
  const found = findProject(d.work, name);
  if (found) return found;
  const g: Work = { id: newId(), name: name.trim(), color: palette[d.work.filter((w) => !w.parent).length % palette.length], demand: { kind: "fixed", hours: 0 } };
  d.work.push(g);
  return g;
}

/** Strips "(SO, IRM)" or "[SO/IRM]" project lists off the end of a name. */
export function nameWithoutProjects(name: string, projects: string[]): string {
  const m = name.match(/^(.*?)\s*[([]([^)\]]+)[)\]]\s*$/);
  if (!m) return name;
  const listed = m[2].split(/\s*[,/+&]\s*/).map(norm);
  return projects.every((p) => listed.includes(norm(p))) ? m[1] : name;
}

/**
 * Splits one task into one per project: the first copy keeps the original id
 * (so its logged hours and pins stay), the others get new ids and the same
 * settings. Each goes under its project (created if missing).
 */
export function splitByProjects(d: PlanInput, workId: string, projects: string[], newId: () => string, palette: string[]): Work[] {
  const i = d.work.findIndex((w) => w.id === workId);
  if (i < 0 || projects.length === 0) return [];
  const original = d.work[i];
  if (d.work.some((w) => w.parent === original.id)) throw new Error(`${original.name} has parts; split its parts instead.`);
  const name = nameWithoutProjects(original.name, projects);
  const out: Work[] = [];
  projects.forEach((p, k) => {
    const g = ensureProject(d, p, newId, palette);
    const copy: Work = { ...structuredClone(original), id: k === 0 ? original.id : newId(), name, parent: g.id, color: g.color };
    if (copy.after) copy.after = copy.after.filter((a) => a !== copy.id);
    out.push(copy);
  });
  // replace the original in place, keeping sibling order
  const at = d.work.findIndex((w) => w.id === workId);
  d.work.splice(at, 1, ...out);
  return out;
}
