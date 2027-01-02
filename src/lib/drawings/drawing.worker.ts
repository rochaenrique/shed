import { play } from "./player";
import type { OpenScene } from "./scene";

/** Each drawing is fetched when it is first shown, and has a worker of its own. */
const SCENES: Record<string, () => Promise<{ open: OpenScene }>> = {
  man: () => import("./scenes/man"),
  moon: () => import("./scenes/moon"),
  sundial: () => import("./scenes/sundial"),
  samauma: () => import("./scenes/samauma"),
  fig: () => import("./scenes/fig"),
};
play(self as unknown as Parameters<typeof play>[0], (scene) => SCENES[scene]?.() ?? Promise.reject(new Error(`there is no drawing “${scene}”`)));
