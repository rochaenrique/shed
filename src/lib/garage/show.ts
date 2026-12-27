import { CAR_AWAY, CAR_STEPS, carStep } from "@/logic/car-steps";
import { ACTS, IDLE, breakOf, resting } from "./acting";
import type { Break } from "./acting";
import { START, stop } from "./story";
import { world } from "./world";
import type { World } from "./world";

/** What the garage knows of the project: how much of its hours are done, whether it is marked done, and whether somebody works on it right now. */
export type Told = { percent: number; done: boolean; working: boolean };
type Idle = { act: string; u: number; turn: number };
type Pause = Break & { phase: "go" | "sit" | "back"; u: number };

/** A break only takes its lamps down this far. */
const DIMMED = 0.3;
/** Into the drive away, for a picture of a finished project: the car on the coast road. */
const ON_THE_ROAD = 14;

/**
 * What plays in the garage, moment by moment. A step plays once, when the hours reach it; after it they potter about
 * until the next. With nobody at work they sit down with a mug. Whatever they are at is finished first.
 *
 * `seen` is the last step that has played before; `still` is for whoever asked the system for less motion: no steps, only where things stand.
 */
export function createShow(told: Told, seen: number, { still = false, onSeen = () => {} }: { still?: boolean; onSeen?: (step: number) => void } = {}) {
  /** where the story is; and seconds that only keep things breathing */
  let T = 0,
    life = 0;
  /** the last step that has begun, and whether it is still going */
  let now = 0,
    moving = false;
  let idle: Idle = { act: "rest", u: 0, turn: 0 },
    pause: Pause | null = null;
  /** how bright the lamps are, how far the picture is faded out, how full the ring is, how long they have been at nothing */
  let power = told.working ? 1 : DIMMED,
    dip = 1,
    ring = told.percent,
    wait = 0;
  /** playing it again from the start, up to this step */
  let again: number | null = null;

  const reached = () => carStep(told.percent, told.done);

  function begin(step: number) {
    now = step;
    T = START[step];
    moving = true;
    pause = null;
  }
  function settle(step = now) {
    now = step;
    T = stop(step) - 0.001;
    moving = false;
    pause = null;
    wait = 0;
    idle = { act: IDLE[step][0], u: 0, turn: 0 };
  }
  /** Where things stand, without playing how they got there. */
  function stand(step: number) {
    settle(step);
    if (step === CAR_AWAY) T = START[CAR_AWAY] + ON_THE_ROAD;
    else if (!told.working) pause = { ...breakOf(T), phase: "sit", u: 1.5 };
  }

  if (still || reached() <= seen) stand(reached());
  else begin(reached());
  if (still) dip = 0;

  function takeABreak(dt: number, due: boolean) {
    if (!pause) return;
    pause.u += dt;
    if (pause.phase === "go" && pause.u >= pause.dGo) pause = { ...pause, phase: "sit", u: 0 };
    else if (pause.phase === "sit" && (told.working || due) && pause.u > 0.9) pause = { ...pause, phase: "back", u: 0 };
    else if (pause.phase === "back" && pause.u >= pause.dBack + 0.8) {
      pause = null;
      idle = { act: IDLE[now][0], u: 0, turn: 0 };
    }
  }

  return {
    /** The project's hours, its mark or the timer changed. */
    tell(next: Told) {
      told = next;
      if (!still) return;
      stand(reached());
      power = told.working ? 1 : DIMMED;
      ring = told.percent;
    },
    /** Plays every step again up to where the project is; `false` stops that. */
    replay(on: boolean) {
      if (still || on === (again !== null)) return;
      again = on ? reached() : null;
      dip = 1;
      if (on) begin(0);
      else stand(reached());
    },
    advance(dt: number) {
      if (still) return;
      const working = told.working || again !== null,
        goal = again === null ? reached() : again;
      life += dt;
      dip = Math.max(0, dip - dt * 2.6);
      power += ((working || !pause || pause.phase === "back" ? 1 : DIMMED) - power) * (1 - Math.exp(-dt * 1.8));
      const full = again === null ? told.percent : now === CAR_AWAY ? 100 : CAR_STEPS[now].at;
      ring += (full - ring) * (1 - Math.exp(-dt * 3));
      if (goal < now) {
        // hours were taken back, or the mark
        dip = 1;
        stand(goal);
        return;
      }
      if (moving) {
        T += dt;
        if (T < stop(now)) return;
        settle();
        if (again === null && now !== CAR_AWAY) onSeen(now);
        return;
      }
      wait += dt;
      if (now === CAR_AWAY) {
        // the empty road stays a while before the app goes on to the next project
        if (wait > 4 && wait - dt <= 4 && again === null) onSeen(now);
        if (wait > 4) again = null;
        return;
      }
      if (again !== null) {
        idle.u += dt;
        if (wait < 1.6) return;
        if (now < again) begin(now + 1);
        else again = null;
        return;
      }
      const due = goal > now;
      if (pause) return takeABreak(dt, due);
      const stopping = due || !told.working;
      idle.u += dt * (stopping && idle.act !== "rest" ? 1.7 : 1);
      if (idle.u < ACTS[idle.act][0] && !(stopping && idle.u < 0.1)) return;
      if (due) {
        // several at once: only the last one plays
        if (goal > now + 1) dip = 1;
        begin(goal);
      } else if (!told.working) pause = { ...breakOf(T), phase: "go", u: 0 };
      else idle = { act: IDLE[now][(idle.turn + 1) % IDLE[now].length], u: 0, turn: idle.turn + 1 };
    },
    moment(): World {
      return world(T, life, { doing: moving || pause ? null : idle.act, u: idle.u, rest: pause && resting(pause, pause.phase, pause.u), power });
    },
    /** How many drawings a second it takes: things that move are drawn on ones, work in place on twos. */
    get rate() {
      if (T > START[CAR_AWAY] + 3.4) return 60;
      return moving || (pause && pause.phase !== "sit") || idle.act === "wheel" ? 24 : 12;
    },
    get T() {
      return T;
    },
    get life() {
      return life;
    },
    get step() {
      return now;
    },
    get moving() {
      return moving;
    },
    /** They sit, or are on their way to the stool. */
    get resting() {
      return !!pause && pause.phase !== "back";
    },
    /** They have been sitting a while: the walk to the stool is over, and the lamps are down. */
    get seated() {
      return pause?.phase === "sit" && pause.u > 4;
    },
    /** Nothing in the picture will change by itself: the road, once the car has gone. */
    get over() {
      return still || (now === CAR_AWAY && !moving && wait > 4.5);
    },
    get replaying() {
      return again !== null;
    },
    get dip() {
      return dip;
    },
    get ring() {
      return ring;
    },
  };
}
export type Show = ReturnType<typeof createShow>;
