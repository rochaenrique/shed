import { AWAY_AT, CAR_AWAY, CAR_STEPS, carStep } from "@/logic/car-steps";
import { ACTS, IDLE, breakOf, idleAt, resting } from "./acting";
import type { Break } from "./acting";
import { START, stepOf, stop, storyAt } from "./story";
import { world } from "./world";
import type { World } from "./world";

/**
 * What the garage knows of the project: how much of its hours are done, whether it is marked done, and whether somebody works on it right now.
 * `from`: the story moves with what is logged, not with the clock, and stands at the hours done; below them, it plays from there to them, once.
 */
export type Told = { percent: number; done: boolean; working: boolean; from?: number };
type Idle = { act: string; u: number; turn: number };
type Pause = Break & { phase: "go" | "sit" | "back"; u: number };

/** A break only takes its lamps down this far. */
const DIMMED = 0.3;
/** Into the drive away, for a picture of a finished project: the car on the coast road. */
const ON_THE_ROAD = 14;
/** What one log plays, in seconds: at least the last of these before where it took the car, and with more to go, faster. */
const LEAST = 2.6,
  MOST = 12;
/** How long they take to let go of what a log left half way. */
const LET_GO = 0.7;

/**
 * What plays in the garage, moment by moment. A step plays once, when the hours reach it; after it they potter about
 * until the next. With nobody at work they sit down with a mug. Whatever they are at is finished first.
 *
 * That is one way through. The other goes on only when something is logged (`Told.from`): then a part of the story plays, from where the
 * car stood to where the hours are now, whether it is a step or a tenth of one.
 *
 * `seen` is the last step that has played before; `still` is for whoever asked the system for less motion: no steps, only where things stand.
 */
export function createShow(told: Told, seen: number, { still = false, onSeen = () => {}, onPlayed = () => {} }: { still?: boolean; onSeen?: (step: number) => void; /** what was logged has played */ onPlayed?: () => void } = {}) {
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
  /** by logs: how many times faster it plays, and how far they have let go of what the story left them at */
  let speed = 1,
    off = 0;
  /** the hours it has played up to, until the page says so too */
  let played: number | null = null;
  const byLog = () => told.from !== undefined;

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

  // ---- by logs
  const goal = () => (told.done ? stop(CAR_AWAY) - 0.001 : storyAt(told.percent));
  /** where a log leaves it: between two steps they let go of what they were at */
  const halfWay = () => byLog() && Math.abs(T - stop(now) + 0.001) > 1e-6;
  const acts = () => (halfWay() ? idleAt(T) : IDLE[now]);
  /** As it is with the hours done, without playing. */
  function standAt() {
    if (told.done) return stand(CAR_AWAY);
    T = goal();
    now = stepOf(T);
    moving = false;
    wait = 0;
    off = halfWay() ? 1 : 0;
    idle = { act: acts()[0], u: 0, turn: 0 };
    pause = told.working ? null : { ...breakOf(T), phase: "sit", u: 1.5 };
  }
  function playFrom(at: number) {
    // up to the paint the hours say how far; the drive away is always seen whole
    const end = Math.min(goal(), stop(CAR_AWAY - 1) - 0.001);
    // (a little log moves them hardly at all: then the last moments are seen again)
    T = Math.max(stop(0) - 0.001, Math.min(at, end - LEAST));
    now = stepOf(T);
    speed = Math.max(1, (end - T) / MOST);
    moving = true;
    pause = null;
    dip = 1;
  }
  /** how far the hours are, the drive away being past all of them */
  const reach = () => (told.done ? AWAY_AT : told.percent);
  const unplayed = () => byLog() && told.from! < reach();
  /** the last step that is over with the hours done */
  const wholeSteps = () => {
    const i = stepOf(goal());
    return goal() < stop(i) - 0.01 ? i - 1 : i;
  };
  /** Told something: it stands where the hours are, or plays up to them. */
  function follow(first = false) {
    if (!unplayed() || still) {
      const there = !moving && again === null && (told.done ? now === CAR_AWAY : now !== CAR_AWAY && Math.abs(T - goal()) < 0.01);
      if (!there) {
        if (!first) dip = 1;
        again = null;
        standAt();
      }
      played = null;
      if (unplayed()) onPlayed();
      return;
    }
    // (it has just played, and the page hasn't heard yet)
    if (again !== null || played === reach()) return;
    // more was logged while it plays: it goes on to there
    if (moving && T < goal()) speed = Math.max(1, (Math.min(goal(), START[CAR_AWAY]) - T) / MOST);
    else if (moving) {
      // the last of them was undone, and it is past the others already
      dip = 1;
      standAt();
      arrived();
    } else playFrom(storyAt(told.from!));
  }
  function arrived() {
    if (!unplayed()) return;
    played = reach();
    onPlayed();
  }

  if (byLog()) follow(true);
  else if (still || reached() <= seen) stand(reached());
  else begin(reached());
  if (still) dip = 0;

  function takeABreak(dt: number, due: boolean) {
    if (!pause) return;
    pause.u += dt;
    if (pause.phase === "go" && pause.u >= pause.dGo) pause = { ...pause, phase: "sit", u: 0 };
    else if (pause.phase === "sit" && (told.working || due) && pause.u > 0.9) pause = { ...pause, phase: "back", u: 0 };
    else if (pause.phase === "back" && pause.u >= pause.dBack + 0.8) {
      pause = null;
      idle = { act: acts()[0], u: 0, turn: 0 };
    }
  }

  return {
    /** The project's hours, its mark or the timer changed. */
    tell(next: Told) {
      const was = told;
      told = next;
      if (byLog()) {
        // the clock's story leaves off anywhere: where the hours are is where it stands from now on
        if (was.from === undefined) standAt();
        follow();
        if (still) {
          power = told.working ? 1 : DIMMED;
          ring = told.percent;
          dip = 0;
        }
        return;
      }
      if (was.from !== undefined) {
        off = 0;
        stand(reached());
      }
      if (!still) return;
      stand(reached());
      power = told.working ? 1 : DIMMED;
      ring = told.percent;
    },
    /** Plays every step again up to where the project is; `false` stops that. */
    replay(on: boolean) {
      if (still || on === (again !== null)) return;
      again = !on ? null : !byLog() ? reached() : told.done ? CAR_AWAY : wholeSteps();
      dip = 1;
      if (on) begin(0);
      else if (byLog()) {
        standAt();
        // (what a log had still to play was part of it)
        arrived();
      } else stand(reached());
    },
    advance(dt: number) {
      if (still) return;
      const working = told.working || again !== null,
        until = again !== null ? again : byLog() ? now : reached();
      life += dt;
      dip = Math.max(0, dip - dt * 2.6);
      power += ((working || !pause || pause.phase === "back" ? 1 : DIMMED) - power) * (1 - Math.exp(-dt * 1.8));
      const full = again === null ? told.percent : now === CAR_AWAY ? 100 : CAR_STEPS[now].at;
      ring += (full - ring) * (1 - Math.exp(-dt * 3));
      if (until < now) {
        // hours were taken back, or the mark
        dip = 1;
        stand(until);
        return;
      }
      off = Math.min(1, Math.max(0, off + (moving || !halfWay() ? -dt : dt) / LET_GO));
      if (moving && byLog() && again === null) {
        const end = goal();
        T = Math.min(end, T + dt * (T < START[CAR_AWAY] ? speed : 1));
        now = stepOf(T);
        if (T < end) return;
        moving = false;
        wait = 0;
        idle = { act: acts()[0], u: 0, turn: 0 };
        // (an empty road stays a while first)
        if (now !== CAR_AWAY) arrived();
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
        if (wait > 4 && wait - dt <= 4 && again === null) {
          if (byLog()) arrived();
          else onSeen(now);
        }
        if (wait > 4) again = null;
        return;
      }
      if (again !== null) {
        idle.u += dt;
        if (wait < 1.6) return;
        if (now < again) begin(now + 1);
        else {
          again = null;
          // the steps are over: on to where the last log took it
          if (byLog() && goal() > T + 0.01) playFrom(T);
          else arrived();
        }
        return;
      }
      const due = until > now;
      if (pause) return takeABreak(dt, due);
      const stopping = due || !told.working;
      idle.u += dt * (stopping && idle.act !== "rest" ? 1.7 : 1);
      if (idle.u < ACTS[idle.act][0] && !(stopping && idle.u < 0.1)) return;
      if (due) {
        // several at once: only the last one plays
        if (until > now + 1) dip = 1;
        begin(until);
      } else if (!told.working) pause = { ...breakOf(T), phase: "go", u: 0 };
      else idle = { act: acts()[(idle.turn + 1) % acts().length], u: 0, turn: idle.turn + 1 };
    },
    moment(): World {
      return world(T, life, { doing: moving || pause ? null : idle.act, u: idle.u, rest: pause && resting(pause, pause.phase, pause.u), power, off });
    },
    /** How many drawings a second it takes: things that move are drawn on ones, work in place on twos. */
    get rate() {
      if (T > START[CAR_AWAY] + 3.4) return 60;
      return moving || (pause && pause.phase !== "sit") || idle.act === "wheel" || idle.act === "buff" ? 24 : 12;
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
