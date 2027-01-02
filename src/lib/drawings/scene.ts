/**
 * What a drawing of progress is to the app (DESIGN.md §8.11): a module in scenes/ that opens on a canvas and draws how far something is. It runs in
 * a worker of its own, one drawing in each, so it may keep what it likes in its module, and it has no page: no `document`, no `window`.
 * Everything is in the drawing's own units: a square of 700 by 700.
 */
export type SceneOptions = {
  /** the project's colour, "#rrggbb" */
  colour: string;
  /** how it wears that colour; null: as it was drawn */
  style: string | null;
  /** the same number draws the same one: two projects may differ in small things */
  seed: number;
  /** nothing moves by itself (prefers-reduced-motion) */
  calm: boolean;
  /** the side of the canvas, in the screen's own pixels */
  size: number;
};

/** A pointer on it. `move` comes without a press too. */
export type Touch = { do: "move" | "down" | "up" | "leave"; x: number; y: number; kind: "mouse" | "touch"; time: number };

export interface Scene {
  /** How far it is, 0 to 1. Any value can follow any other, and the same value always gives the same picture, however it got there. 1 is its ending. */
  to(progress: number): void;
  /** The canvas has another size now (the scene sets its width and height). */
  size(px: number): void;
  /** Draws it as it is at `now`, ms. False: nothing moves and nothing changed, so the picture there is still right. */
  frame(now: number): boolean;
  /** It still works on the picture for where it is: a coarse one stands in for it. */
  unfinished?(): boolean;
  /** What a pointer does; gives the cursor it should have there ("" for none of its own). It never changes the progress. */
  touch?(t: Touch): string;
  close(): void;
}

export type OpenScene = (canvas: OffscreenCanvas, options: SceneOptions) => Scene;
