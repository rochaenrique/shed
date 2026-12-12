/**
 * Moving between the graph's nodes by arrows (graph-view.tsx): from a node, the nearest one in
 * that direction, weighing distance along the arrow less than distance across it, so a row
 * or a column is followed before jumping sideways.
 */

export interface NavBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Dir = "left" | "right" | "up" | "down";

export function nearestInDirection(boxes: NavBox[], from: string, dir: Dir): string | null {
  const a = boxes.find((b) => b.id === from);
  if (!a) return boxes[0]?.id ?? null;
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  let best: { id: string; score: number } | null = null;
  for (const b of boxes) {
    if (b.id === from) continue;
    const bx = b.x + b.width / 2;
    const by = b.y + b.height / 2;
    const along = dir === "left" ? ax - bx : dir === "right" ? bx - ax : dir === "up" ? ay - by : by - ay;
    const across = dir === "left" || dir === "right" ? Math.abs(by - ay) : Math.abs(bx - ax);
    // only what lies that way (more along the arrow than half across it)
    if (along <= 0 || along < across / 2) continue;
    const score = along + across * 3;
    if (!best || score < best.score) best = { id: b.id, score };
  }
  return best?.id ?? null;
}
