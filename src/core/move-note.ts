import { formatShort, WEEKDAY_SHORT, weekdayIndex } from "./dates";
import { toMinutes, whenRange } from "./events";
import { placeOf, projectPlace } from "./places";
import { projectOf } from "./projects";
import type { PlanInput, Work } from "./schema";
import { taskHours, taskPlaces } from "./set-time";
import { ancestors, subtreeIds } from "./work";

/** What a task keeps that its new project doesn't share: "its own place, Library", and how the project is. */
interface Odds {
  keeps: string;
  is: string;
}

const norm = (s: string) => s.trim().toLowerCase();
const meet = (a: string[], b: string[]) => a.some((x) => b.some((y) => norm(x) === norm(y)));
const or = (xs: string[]) => xs.join(" or ");
const inThe = (when: string) => (/^\d/.test(when) ? `at ${when}` : `in the ${when}`);

const timeText = (st: NonNullable<Work["setTime"]>) => [st.date && `${WEEKDAY_SHORT[weekdayIndex(st.date)]} ${formatShort(st.date)}`, st.start].filter(Boolean).join(" ");

/** What `id` has of its own that is at odds with where it went, and wasn't already where it was. */
function oddsOf(before: PlanInput, after: PlanInput, id: string): Odds | null {
  const w = after.work.find((x) => x.id === id)!;
  const project = projectOf(after.work, id);
  if (!project || project.id === id) return null;
  // the nearest group that says it, when the move is what put the task under it
  const setBy = (k: "when" | "where") => {
    const by = ancestors(after.work, id).find((x) => x[k] !== undefined);
    return by && ancestors(before.work, id).find((x) => x[k] !== undefined)?.id !== by.id ? by : undefined;
  };

  const place = projectOf(before.work, id)?.id !== project.id ? projectPlace(after, project.name) : undefined;
  if (place && w.places?.length) {
    const own = w.places.map((p) => placeOf(after, p) ?? p);
    if (!meet(own, [place])) return { keeps: `its own place, ${or(own)}`, is: `; ${project.name} is at ${place}` };
  }
  const days = setBy("where");
  if (days && w.where?.length && days.where!.length && !meet(w.where, days.where!)) return { keeps: `its own days, at ${or(w.where)}`, is: `; ${days.name} is planned on days at ${or(days.where!)}` };

  const time = w.setTime && timeText(w.setTime);
  const hours = setBy("when");
  const theirs = whenRange(hours?.when);
  const start = w.setTime?.start !== undefined ? toMinutes(w.setTime.start) : undefined;
  const mine = start !== undefined ? ([start, start + Math.max(1, taskHours(w) * 60)] as const) : whenRange(w.when);
  if (hours && theirs && mine && (mine[1] <= theirs[0] || mine[0] >= theirs[1]))
    return { keeps: start !== undefined ? `its own time, ${time}` : `its own time of day, ${w.when}`, is: `; ${hours.name} is planned ${inThe(hours.when!)}` };
  // at a set time and with no place of its own, it is where its project is (taskPlaces): the move took it there
  if (place && time && !w.places?.length) {
    const was = before.work.find((x) => x.id === id);
    if (was && !meet(taskPlaces(before, was), [place])) return { keeps: `its own time, ${time}`, is: `, and is now at ${place}, as ${project.name} is` };
  }
  return null;
}

/**
 * What to say after an edit that moved tasks into another project or group (user, 23 Dec 2026): nothing is
 * asked and nothing is changed for them, but a task that has a place or a time of its own keeps it, and the
 * note says so when the new project's is another. Null when nothing moved or nothing is at odds. By ids,
 * from the plan before and after, so every way to move a task says the same.
 */
export function moveNote(before: PlanInput, after: PlanInput): string | null {
  if (before.work === after.work) return null;
  const was = new Map(before.work.map((w) => [w.id, w]));
  const moved = after.work.filter((w) => w.parent !== undefined && was.has(w.id) && was.get(w.id)!.parent !== w.parent);
  if (!moved.length) return null;
  const found = new Map<string, Odds>();
  for (const m of moved)
    for (const id of subtreeIds(after.work, m.id)) {
      const o = was.has(id) && !found.has(id) ? oddsOf(before, after, id) : null;
      if (o) found.set(id, o);
    }
  if (!found.size) return null;
  const to = new Set(moved.map((m) => m.parent));
  const name = (id: string) => after.work.find((x) => x.id === id)!.name;
  const head = `Moved${moved.length > 1 ? ` ${moved.length} tasks` : ""}${to.size === 1 ? ` to ${name(moved[0].parent!)}` : ""}.`;
  const [[id, first]] = found;
  if (found.size === 1) return `${head} ${moved.length === 1 && moved[0].id === id ? "It" : `“${name(id)}”`} keeps ${first.keeps}${first.is}.`;
  const same = [...found.values()].every((o) => o.is === first.is) && first.is.startsWith(";");
  return `${head} ${found.size}${moved.length >= found.size ? " of them" : " tasks"} keep a place or time of their own${same ? first.is : ""}.`;
}
