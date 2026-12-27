import { body, chassis, wheels } from "./car";
import { engine, front } from "./engine";
import { seed } from "./maths";
import { mechanic } from "./mechanic";
import { as } from "./mesh";
import { garage, hangings, outside, room } from "./room";

let built = false;

/** Makes everything there is to see, once: about a second and a half of work, so only in the worker. Always the same, down to the wobble of each line. */
export function buildScene() {
  if (built) return;
  built = true;
  seed(5);
  as("shell", "car", () => {
    body();
    chassis();
    front();
  });
  wheels();
  as("engine", "engine", engine);
  as("g:engine", "car", engine, true);
  room();
  garage();
  outside();
  mechanic();
  hangings();
}
