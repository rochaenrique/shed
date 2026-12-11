import { toClock, toMinutes } from "./events";
import { entry, viewLog, type LogEntry } from "./log";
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
  // a reminder is a task, even a top-level one with no time
  if (w.parent || w.reminder) return false;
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
export function splitByProjects(d: PlanInput, workId: string, projects: string[], newId: () => string, palette: string[], ids?: string[]): Work[] {
  const i = d.work.findIndex((w) => w.id === workId);
  if (i < 0 || projects.length === 0) return [];
  const original = d.work[i];
  if (d.work.some((w) => w.parent === original.id)) throw new Error(`${original.name} has parts; split its parts instead.`);
  const name = nameWithoutProjects(original.name, projects);
  const out: Work[] = [];
  projects.forEach((p, k) => {
    const g = ensureProject(d, p, newId, palette);
    const copy: Work = { ...structuredClone(original), id: ids?.[k] ?? (k === 0 ? original.id : newId()), name, parent: g.id, color: g.color };
    if (copy.after) copy.after = copy.after.filter((a) => a !== copy.id);
    out.push(copy);
  });
  // replace the original in place, keeping sibling order
  const at = d.work.findIndex((w) => w.id === workId);
  d.work.splice(at, 1, ...out);
  return out;
}

/**
 * Splitting a task that already has history (TODO 28). Each project's copy
 * gets its share of the length (split evenly unless the task isn't fixed),
 * and what the combined task already had is handed out in order, filling
 * the first copy up to its length, then the next: logged hours (by date and
 * block), then pins, and the accepted plan's blocks separately. So blocks
 * already in the calendar don't move, and each project shows what was done
 * for it. A block longer than what a copy has left is cut at the boundary.
 *
 * Returns the setup change (one version) and the log entries (moved
 * check-ins as remove + new, done marks, a re-issued accepted plan), so the
 * log stays append-only and merges.
 */
export interface SplitPlan {
  ids: string[];
  lengths: (number | null)[];
  apply: (d: PlanInput) => void;
  logEntries: LogEntry[];
  summary: string[];
}

export function planSplit(input: PlanInput, log: LogEntry[], workId: string, projects: string[], newId: () => string, palette: string[]): SplitPlan {
  const w = input.work.find((x) => x.id === workId);
  if (!w || projects.length === 0) return { ids: [], lengths: [], apply: () => {}, logEntries: [], summary: [] };
  const ids = projects.map((_, k) => (k === 0 ? workId : newId()));
  const total = w.demand.kind === "fixed" ? w.demand.hours : null;
  const q = (h: number) => Math.round(h * 4) / 4;
  // even split in quarters, the rest to the first copies
  const lengths: (number | null)[] =
    total === null
      ? projects.map(() => null)
      : (() => {
          const quarters = Math.round(total * 4);
          const base = Math.floor(quarters / projects.length);
          return projects.map((_, k) => (base + (k < quarters % projects.length ? 1 : 0)) / 4);
        })();

  // hand out amounts in order: fill copy 0 up to its length, then copy 1, …; the last copy takes any excess
  const filler = () => {
    const room = lengths.map((l) => (l === null ? Infinity : l));
    let k = 0;
    return (hours: number): { copy: number; hours: number }[] => {
      const out: { copy: number; hours: number }[] = [];
      let left = q(hours);
      while (left > 1e-9) {
        while (k < ids.length - 1 && room[k] <= 1e-9) k++;
        const take = k === ids.length - 1 ? left : Math.min(left, room[k]);
        out.push({ copy: k, hours: q(take) });
        room[k] -= take;
        left -= take;
      }
      return out;
    };
  };

  const v = viewLog(log);
  const logEntries: LogEntry[] = [];
  const got = ids.map(() => ({ logged: 0, pins: 0, accepted: 0 }));

  // 1. logged hours, in date and block order
  const fillLogged = filler();
  const checkins = [...v.checkins.values()].filter((c) => c.workId === workId && c.hours > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.block < b.block ? -1 : 1));
  const room = lengths.map((l) => (l === null ? Infinity : l));
  for (const c of checkins) {
    const parts = fillLogged(c.hours);
    parts.forEach((p) => (got[p.copy].logged += p.hours));
    parts.forEach((p) => (room[p.copy] -= p.hours));
    if (parts.length === 1 && parts[0].copy === 0) continue; // stays with the original id
    logEntries.push(entry({ kind: "remove", target: c.id }));
    let offset = 0;
    for (const p of parts) {
      const block = /^\d\d:\d\d$/.test(c.block) ? toClock(toMinutes(c.block) + offset) : c.block;
      logEntries.push(entry({ kind: "checkin", workId: ids[p.copy], date: c.date, hours: p.hours, block, ...(c.outcome && { outcome: c.outcome }) }));
      offset += Math.round(p.hours * 60);
    }
  }
  // a done task: every copy is done
  const doneOn = v.done.get(workId);
  if (doneOn) for (const id of ids.slice(1)) logEntries.push(entry({ kind: "done", workId: id, date: doneOn }));

  // 2. pins, continuing after what was logged
  const pinFill = (() => {
    let k = 0;
    return (hours: number) => {
      const out: { copy: number; hours: number }[] = [];
      let left = q(hours);
      while (left > 1e-9) {
        while (k < ids.length - 1 && room[k] <= 1e-9) k++;
        const take = k === ids.length - 1 ? left : Math.min(left, room[k]);
        out.push({ copy: k, hours: q(take) });
        room[k] -= take;
        left -= take;
      }
      return out;
    };
  })();
  const locks = input.locks.filter((l) => l.workId === workId).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.start ?? "") < (b.start ?? "") ? -1 : 1));
  const newLocks: PlanInput["locks"] = [];
  for (const l of locks) {
    let offset = 0;
    for (const p of pinFill(l.hours)) {
      got[p.copy].pins += p.hours;
      newLocks.push({ workId: ids[p.copy], date: l.date, hours: p.hours, ...(l.start && { start: toClock(toMinutes(l.start) + offset) }) });
      offset += Math.round(p.hours * 60);
    }
  }

  // 3. the accepted plan's blocks, from what's left after the logged hours
  if (v.accepted && v.accepted.alloc.some((a) => a.workId === workId)) {
    const accRoom = lengths.map((l, k) => (l === null ? Infinity : Math.max(0, l - got[k].logged)));
    let k = 0;
    const alloc: typeof v.accepted.alloc = [];
    for (const a of v.accepted.alloc) {
      if (a.workId !== workId) {
        alloc.push(a);
        continue;
      }
      let left = a.hours;
      let offset = 0;
      while (left > 1e-9) {
        while (k < ids.length - 1 && accRoom[k] <= 1e-9) k++;
        const take = k === ids.length - 1 ? left : Math.min(left, accRoom[k]);
        alloc.push({ workId: ids[k], date: a.date, hours: q(take), ...(a.start && { start: toClock(toMinutes(a.start) + offset) }) });
        got[k].accepted += q(take);
        accRoom[k] -= take;
        left -= take;
        offset += Math.round(take * 60);
      }
    }
    logEntries.push(entry({ kind: "accept", from: v.accepted.from, ...(v.accepted.to && { to: v.accepted.to }), alloc, ...(v.accepted.branch && { branch: v.accepted.branch }) }));
  }

  const apply = (d: PlanInput) => {
    splitByProjects(d, workId, projects, newId, palette, ids);
    d.locks = [...d.locks.filter((l) => l.workId !== workId), ...newLocks];
    ids.forEach((id, k) => {
      const c = d.work.find((x) => x.id === id);
      if (c && c.demand.kind === "fixed" && lengths[k] !== null) {
        c.demand = { kind: "fixed", hours: lengths[k]! };
      }
    });
  };
  const fmt = (h: number) => {
    const whole = Math.floor(h);
    const m = Math.round((h - whole) * 60);
    return whole === 0 ? `${m}m` : m ? `${whole}h${String(m).padStart(2, "0")}` : `${whole}h`;
  };
  const summary = projects.map((p, k) => {
    const bits = [lengths[k] !== null ? fmt(lengths[k]!) : "same time"];
    if (got[k].logged) bits.push(`${fmt(got[k].logged)} logged`);
    if (got[k].pins) bits.push(`${fmt(got[k].pins)} pinned`);
    if (got[k].accepted) bits.push(`${fmt(got[k].accepted)} accepted`);
    return `${p}: ${bits.join(", ")}`;
  });
  return { ids, lengths, apply, logEntries, summary };
}
