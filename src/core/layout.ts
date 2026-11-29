/**
 * L2 — intra-day layout (DESIGN §4.2). Turns one day's hours per bucket into an
 * ordered list of sessions on an abstract day timeline (hours from the start of
 * that day's study time). Clock times come later, once day windows exist.
 */
export const QUANTUM = 0.25; // 15 minutes

export interface Session {
  bucketIndex: number;
  /** hours from start of the day's study time */
  start: number;
  duration: number;
}

export interface LayoutCell {
  bucketIndex: number;
  hours: number;
  minSession: number;
  /** 0 = blocks, 1 = interleaved */
  mixing: number;
  /** earlier deadlines go first */
  deadlineRank: number;
  /** buckets that must be finished first: their sessions this day come before this one */
  preds?: number[];
}

/**
 * Round a day's cells to 15-minute quanta without exceeding `cap`.
 * Largest-remainder rounding keeps the day total as close as possible.
 */
export function quantizeDay(hours: number[], cap: number): number[] {
  const q = hours.map((h) => Math.floor(h / QUANTUM + 1e-9) * QUANTUM);
  const capQ = Math.floor(Math.max(cap, 0) / QUANTUM + 1e-9) * QUANTUM;
  const target = Math.min(capQ, Math.round(hours.reduce((s, h) => s + h, 0) / QUANTUM) * QUANTUM);
  let total = q.reduce((s, h) => s + h, 0);
  const order = hours.map((h, i) => ({ i, rem: h - q[i] })).filter((o) => o.rem > 1e-9).sort((a, b) => b.rem - a.rem);
  for (const { i } of order) {
    if (total + QUANTUM > target + 1e-9) break;
    q[i] += QUANTUM;
    total += QUANTUM;
  }
  return q;
}

export function layoutDay(cells: LayoutCell[]): Session[] {
  const active = cells.filter((c) => c.hours > 1e-9).sort((a, b) => a.deadlineRank - b.deadlineRank || a.bucketIndex - b.bucketIndex);
  if (active.length === 0) return [];
  const avgMix = active.reduce((s, c) => s + c.mixing, 0) / active.length;

  // chunk size per bucket: blocks → whole allocation; interleaved → ~1h pieces (never below minSession)
  const queues = active.map((c) => {
    const preferred = avgMix < 0.34 ? c.hours : Math.max(c.minSession, QUANTUM, avgMix < 0.67 ? 2 : 1);
    const pieces: number[] = [];
    let left = c.hours;
    while (left > 1e-9) {
      let p = Math.min(preferred, left);
      // don't leave a remainder shorter than the minimum session: absorb it
      if (left - p > 1e-9 && left - p < Math.max(c.minSession, QUANTUM)) p = left;
      p = Math.round(p / QUANTUM) * QUANTUM || left;
      pieces.push(p);
      left -= p;
    }
    return { bucketIndex: c.bucketIndex, pieces };
  });

  const queueOf = new Map(queues.map((q) => [q.bucketIndex, q]));
  const preds = new Map(active.map((c) => [c.bucketIndex, c.preds ?? []]));
  const blocked = (b: number) => preds.get(b)!.some((p) => (queueOf.get(p)?.pieces.length ?? 0) > 0);

  const sessions: Session[] = [];
  let t = 0;
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const q of queues) {
      // wait while a prerequisite still has pieces left today (dependencies are acyclic, so something always moves)
      if (blocked(q.bucketIndex)) continue;
      const p = q.pieces.shift();
      if (p === undefined) continue;
      const last = sessions[sessions.length - 1];
      if (last && last.bucketIndex === q.bucketIndex) last.duration += p;
      else sessions.push({ bucketIndex: q.bucketIndex, start: t, duration: p });
      t += p;
      progressed = true;
    }
  }
  return sessions;
}
