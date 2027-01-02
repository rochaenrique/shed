import type { SceneOptions, Touch } from "./scene";

/** What the page asks of a drawing's worker. */
export type ToDrawing =
  | { type: "open"; scene: string; canvas: OffscreenCanvas; options: SceneOptions; progress: number }
  /** goes to `progress`; `over` ms on the way, 0 at once. With `from`, it starts there. */
  | { type: "to"; progress: number; over: number; from?: number }
  | { type: "size"; px: number }
  /** how many pictures a second at most; 0: it stands still */
  | { type: "pace"; fps: number }
  | { type: "touch"; touch: Touch };

/** What it tells the page. */
export type FromDrawing = { type: "drawn" } | { type: "arrived"; progress: number } | { type: "cursor"; cursor: string } | { type: "failed"; why: string };
