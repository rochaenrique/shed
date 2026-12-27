import type { CarLook } from "@/logic/car-look";
import type { CameraMode, Steer } from "./camera";
import type { Told } from "./show";

/** A project's garage: what it is told, the project it is of, how that one looks, and the last step that has played before (-1: none). */
export type Garage = Told & { project: string; look: CarLook; seen: number };

/** What somebody does with the picture. `turn` in pixels, `slide` in shares of its height, `closer` below 1 comes closer. */
export type Hand =
  | { do: "turn"; dx: number; dy: number }
  | { do: "slide"; dx: number; dy: number }
  | { do: "closer"; by: number }
  | { do: "steer"; to: Steer }
  | { do: "camera"; to: CameraMode }
  | { do: "replay"; on: boolean };

/** What the page asks of the worker that draws. A place is somewhere in the app the garage is shown, by its number. */
export type ToGarage =
  | { type: "start"; still: boolean }
  | { type: "place"; place: number; canvas: OffscreenCanvas }
  | { type: "size"; place: number; width: number; height: number }
  | { type: "tell"; place: number; garage: Garage }
  | { type: "close"; place: number }
  /** which place plays (the others keep a picture), and whether it is the large view */
  | { type: "play"; place: number | null; large: boolean }
  /** whether the window can be seen, and whether somebody works in it */
  | { type: "window"; seen: boolean; active: boolean }
  | { type: "hand"; hand: Hand };

/** What is going on in the garage that plays. */
export type GarageState = { project: string; step: number; moving: boolean; resting: boolean; camera: CameraMode; replaying: boolean };

/** What the worker tells the page. */
export type FromGarage =
  | { type: "state"; state: GarageState }
  /** a step has played to its end */
  | { type: "seen"; project: string; step: number }
  /** what was logged has played (Told.from) */
  | { type: "played"; project: string }
  /** it has drawn its first picture */
  | { type: "drawn"; place: number }
  /** it can't draw here: no WebGL 2, or the graphics card gave up */
  | { type: "failed"; why: string };
