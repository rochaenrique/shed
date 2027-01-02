/**
 * Every place in the app that shows a progress picture now, the car's garage (lib/garage) and the drawings (lib/drawings) alike. One moves at a
 * time: the others keep the picture they have, so several in sight cost no more than one.
 */

/** Who goes first when several places can be seen. */
export const RANK = { corner: 0, pomodoro: 1, focus: 2, project: 3, large: 4 } as const;
export type PicturePlace = keyof typeof RANK;
export type Showing = { place: PicturePlace; seen: boolean; project: string | null; /** what was logged hasn't played yet */ waits: boolean };

const open = new Map<number, Showing & { plays(on: boolean): void; broken?: () => boolean }>();
let playing: number | null = null,
  numbers = 0;

/** Which one plays: the large view, which covers the others; then one with something logged to play; then by rank, and of two alike the last. */
export function firstOf(places: Iterable<[number, Showing]>): number | null {
  let best: number | null = null,
    most = -1;
  for (const [n, o] of places) {
    const rank = RANK[o.place] + (o.place === "large" ? 100 : o.waits ? 10 : 0);
    if (!o.seen || !o.project || rank < most) continue;
    best = n;
    most = rank;
  }
  return best;
}
function choose() {
  const best = firstOf(open);
  if (best === playing) return;
  const was = playing === null ? undefined : open.get(playing);
  playing = best;
  was?.plays(false);
  if (best !== null) open.get(best)!.plays(true);
}

/** Whether a picture of this project (or day) is in sight somewhere, the one in the corner aside. */
export const inSight = (project: string) => [...open.values()].some((o) => o.place !== "corner" && o.seen && o.project === project && !o.broken?.());

export interface Enrolled {
  set(now: Partial<Omit<Showing, "place">>): void;
  playing(): boolean;
  leave(): void;
}
/** A place that shows a picture; `plays` is called when it becomes the one that moves, and when it no longer is. */
export function enrol(place: PicturePlace, plays: (on: boolean) => void, broken?: () => boolean): Enrolled {
  const n = ++numbers;
  const o = { place, seen: false, project: null, waits: false, plays, broken };
  open.set(n, o);
  return {
    set(now) {
      Object.assign(o, now);
      choose();
    },
    playing: () => playing === n,
    leave() {
      open.delete(n);
      if (playing === n) playing = null;
      choose();
    },
  };
}
