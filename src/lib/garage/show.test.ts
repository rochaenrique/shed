import { beforeAll, describe, expect, it } from "vitest";
import { CAR_AWAY } from "@/logic/car-steps";
import { createCamera } from "./camera";
import { buildScene } from "./scene";
import { createShow, type Told } from "./show";
import { START, stop, storyAt } from "./story";

// building the scene takes a couple of seconds
beforeAll(() => void buildScene(), 60_000);

const at = (percent: number, more: Partial<Told> = {}): Told => ({ percent, done: false, working: true, ...more });
type Show = ReturnType<typeof createShow>;
/** Until something is so, in steps of a tenth of a second; how long it took. */
function until(show: Show, so: () => boolean, most = 120) {
  let t = 0;
  while (!so() && t < most) {
    show.advance(0.1);
    t += 0.1;
  }
  expect(so(), `not after ${most} s`).toBe(true);
  return t;
}

describe("what plays in the garage", () => {
  it("plays a step once when the hours reach it, then works on until the next", () => {
    const seen: number[] = [];
    const show = createShow(at(20), 1, { onSeen: (s) => seen.push(s) });
    expect([show.step, show.moving]).toEqual([1, false]);
    show.advance(1);
    show.tell(at(29));
    until(show, () => show.life > 40);
    expect([show.step, seen]).toEqual([1, []]);
    show.tell(at(30));
    until(show, () => show.moving);
    expect(show.step).toBe(2);
    until(show, () => !show.moving);
    expect(seen).toEqual([2]);
    until(show, () => show.life > 160);
    expect([show.step, show.moving, seen]).toEqual([2, false, [2]]);
  });
  it("plays the last step only, when several came at once or while the app was closed", () => {
    const show = createShow(at(20), 1);
    show.tell(at(62));
    until(show, () => show.moving);
    expect(show.step).toBe(4);
    const later = createShow(at(62), 1);
    expect([later.step, later.moving]).toEqual([4, true]);
    // seen before: nothing plays again
    expect(createShow(at(62), 4).moving).toBe(false);
  });
  it("goes back without playing when hours are taken off, and plays the step again when they come back", () => {
    const show = createShow(at(46), 3);
    show.tell(at(44));
    show.advance(0.1);
    expect([show.step, show.moving]).toEqual([2, false]);
    show.tell(at(46));
    until(show, () => show.moving);
    expect(show.step).toBe(3);
  });
  it("sits down when nobody works, with the lamps down, and gets up for work or a step", () => {
    const show = createShow(at(20), 1);
    show.advance(0.1);
    show.tell(at(20, { working: false }));
    until(show, () => show.seated);
    expect(show.resting).toBe(true);
    expect(show.moment().power).toBeLessThan(0.4);
    show.tell(at(20));
    until(show, () => !show.resting);
    until(show, () => show.moment().power > 0.95);
    // a step that comes with nobody at work plays too, and they sit again
    show.tell(at(31, { working: false }));
    until(show, () => show.moving);
    until(show, () => show.seated);
    expect(show.step).toBe(2);
  });
  it("drives away when the project is marked done, whatever its hours, and says so once the road is empty", () => {
    const seen: number[] = [];
    const show = createShow(at(20), 1, { onSeen: (s) => seen.push(s) });
    show.tell(at(100, { done: true, working: false }));
    until(show, () => show.moving);
    expect(show.step).toBe(CAR_AWAY);
    until(show, () => !show.moving);
    expect(seen).toEqual([]);
    until(show, () => show.over);
    expect(seen).toEqual([CAR_AWAY]);
    // seen before: the car stands on the road, and nothing moves
    const later = createShow(at(100, { done: true, working: false }), CAR_AWAY);
    expect(later.moving).toBe(false);
    expect(later.T).toBeGreaterThan(START[CAR_AWAY]);
    // the mark taken back: the car is there again
    show.tell(at(20));
    show.advance(0.1);
    expect([show.step, show.over]).toEqual([1, false]);
  });
  it("plays every step again from the start when asked, up to where the project is", () => {
    const seen: number[] = [];
    const show = createShow(at(31, { working: false }), 2, { onSeen: (s) => seen.push(s) });
    show.replay(true);
    expect([show.step, show.moving, show.replaying]).toEqual([0, true, true]);
    const steps = new Set<number>();
    until(show, () => (steps.add(show.step), !show.replaying));
    expect([...steps]).toEqual([0, 1, 2]);
    expect(seen).toEqual([]);
    show.replay(true);
    show.advance(3);
    show.replay(false);
    expect([show.step, show.moving, show.replaying]).toEqual([2, false, false]);
  });
  it("stands still for who asked for less motion", () => {
    const show = createShow(at(20), -1, { still: true });
    expect([show.step, show.moving, show.over, show.dip]).toEqual([1, false, true, 0]);
    show.tell(at(62));
    const T = show.T;
    show.advance(5);
    expect([show.step, show.moving, show.T]).toEqual([4, false, T]);
  });
  it("has a picture with real numbers at any moment of it", () => {
    const show = createShow(at(0), -1);
    for (const p of [0, 20, 35, 50, 65, 80, 95]) {
      show.tell(at(p, { done: p === 95 }));
      for (let i = 0; i < 60; i++) {
        show.advance(0.5);
        const S = show.moment();
        expect(S.B.every((m) => m.every(Number.isFinite))).toBe(true);
      }
    }
  });
});

describe("what plays when it moves on logs", () => {
  /** Until it says it has played; how long that took, and the furthest the story went. */
  const log = (from: number, percent: number, more: Partial<Told> = {}) => {
    let played = 0;
    const show = createShow(at(from, { working: false, from }), 0, { onPlayed: () => played++ });
    show.advance(0.1);
    const stood = show.T;
    show.tell(at(percent, { working: false, from, ...more }));
    const t = until(show, () => played > 0, 60);
    return { show, stood, t, played: () => played };
  };
  it("stands where the hours are, and goes on only when told of a log", () => {
    const show = createShow(at(20, { from: 20 }), -1);
    expect(show.moving).toBe(false);
    const T = show.T;
    until(show, () => show.life > 60);
    expect(show.T).toBe(T);
    // hours that nobody logged here: it stands there, without playing
    show.tell(at(50, { from: 50 }));
    expect([show.moving, show.T > T]).toEqual([false, true]);
  });
  it("plays from there to where the log took it: a moment for a little, never long for a lot", () => {
    const little = log(40, 41);
    expect(little.t).toBeGreaterThan(2);
    expect(little.t).toBeLessThan(6);
    const some = log(0, 10);
    expect(some.show.T).toBeGreaterThan(some.stood + 3);
    expect(some.t).toBeLessThan(10);
    const all = log(0, 95);
    expect(all.t).toBeLessThan(13);
    expect(all.show.step).toBe(6);
  });
  it("changes the car, however little is logged", () => {
    let was = -1;
    for (let p = 0; p <= 100; p++) {
      expect(storyAt(p)).toBeGreaterThanOrEqual(was);
      was = storyAt(p);
    }
    // half an hour of a five hour day, wherever the day is
    for (let p = 0; p <= 90; p += 5) expect(storyAt(p + 10), `${p}%`).toBeGreaterThan(storyAt(p) + 0.5);
  });
  it("plays once, though the page hears of it later, and goes on when more is logged meanwhile", () => {
    const { show, played } = log(20, 40);
    show.tell(at(40, { from: 20 }));
    until(show, () => show.life > 30);
    expect(played()).toBe(1);
    show.tell(at(40, { from: 40 }));
    expect(show.moving).toBe(false);
    show.tell(at(50, { from: 40 }));
    show.advance(1);
    const T = show.T;
    show.tell(at(70, { from: 40 }));
    expect([show.moving, show.T]).toEqual([true, T]);
    until(show, () => played() === 2);
    expect(show.T).toBeCloseTo(storyAt(70), 1);
  });
  it("goes back without playing when it is undone, also half way through", () => {
    const show = createShow(at(40, { from: 40 }), -1);
    show.tell(at(60, { from: 40 }));
    show.advance(1);
    show.tell(at(40, { from: 40 }));
    expect([show.moving, show.T]).toEqual([false, storyAt(40)]);
  });
  it("goes back without playing when the second of two logs is undone past the first", () => {
    let played = 0;
    const show = createShow(at(0, { from: 0 }), -1, { onPlayed: () => played++ });
    show.tell(at(40, { from: 0 }));
    show.advance(1);
    show.tell(at(60, { from: 0 }));
    until(show, () => show.T > storyAt(50));
    show.tell(at(40, { from: 0 }));
    expect([show.moving, show.T, played]).toEqual([false, storyAt(40), 1]);
  });
  it("has nothing left to play when it is played from the start instead, and stopped", () => {
    let played = 0;
    const show = createShow(at(20, { from: 20 }), -1, { onPlayed: () => played++ });
    show.tell(at(60, { from: 20 }));
    show.replay(true);
    show.advance(1);
    show.replay(false);
    expect([show.moving, show.T, played]).toEqual([false, storyAt(60), 1]);
  });
  it("builds what is left and drives away when the day is done, and is back when it isn't", () => {
    const { show, t } = log(80, 100, { done: true });
    expect(show.step).toBe(CAR_AWAY);
    expect(t).toBeGreaterThan(22);
    show.tell(at(100, { done: true, working: false, from: 101 }));
    expect(show.over || show.step === CAR_AWAY).toBe(true);
    show.tell(at(80, { working: false, from: 80 }));
    expect([show.moving, show.step]).toEqual([false, 6]);
  });
  it("has the mechanic at small things while the timer runs, and sitting otherwise, wherever the story stands", () => {
    for (let p = 0; p <= 100; p += 10) {
      const show = createShow(at(p, { from: p }), -1);
      for (let i = 0; i < 60; i++) {
        show.advance(0.36);
        expect(show.resting).toBe(false);
        const S = show.moment();
        expect(S.B.every((m) => m.every(Number.isFinite)), `${p}%`).toBe(true);
        // nothing of the story is in their hands: no welding, no spray
        if (Math.abs(show.T - storyAt(100)) > 1 && show.life > 1 && show.T < stop(show.step) - 0.01) expect([S.p.arc, S.p.mist]).toEqual([null, 0]);
      }
      show.tell(at(p, { from: p, working: false }));
      until(show, () => show.seated);
      const T = show.T;
      show.tell(at(p, { from: p }));
      until(show, () => !show.resting);
      expect(show.T).toBe(T);
    }
  });
  it("plays all of it again when asked, up to the last log", () => {
    const show = createShow(at(40, { working: false, from: 40 }), -1);
    show.replay(true);
    expect([show.step, show.replaying]).toEqual([0, true]);
    until(show, () => !show.replaying && !show.moving, 200);
    expect(show.T).toBeCloseTo(storyAt(40), 1);
  });
  it("changes from one way to the other where it stands", () => {
    const show = createShow(at(40, { from: 40 }), 2);
    show.tell(at(40));
    expect([show.moving, show.step]).toEqual([false, 2]);
    show.tell(at(40, { from: 40 }));
    expect(show.T).toBe(storyAt(40));
  });
  it("only stands there for who asked for less motion", () => {
    let played = 0;
    const show = createShow(at(20, { from: 20 }), -1, { still: true, onPlayed: () => played++ });
    show.tell(at(60, { from: 20 }));
    expect([show.moving, show.T, played, show.dip]).toEqual([false, storyAt(60), 1, 0]);
  });
});

describe("the camera", () => {
  const show = () => createShow(at(50), 3);
  it("is the story's until a hand turns it, and comes back when asked", () => {
    const s = show();
    const c = createCamera();
    const S = s.moment();
    c.advance(0.1, s, S, 1.8);
    const far = c.advance(0.1, s, S, 1.8);
    c.turn(100, 0);
    expect(c.mode).toBe("orbit");
    const near = c.advance(0.1, s, S, 1.8);
    expect(Math.hypot(...near.eye.map((v, i) => v - far.eye[i]))).toBeGreaterThan(50);
    c.closer(0.5);
    c.change("story");
    expect(c.busy).toBe(true);
    for (let i = 0; i < 20; i++) c.advance(0.1, s, S, 1.8);
    expect(c.busy).toBe(false);
    expect(c.advance(0, s, S, 1.8).eye[0]).toBeCloseTo(far.eye[0], 0);
  });
  it("walks where the keys say, and not through the car or the walls", () => {
    const s = show();
    const S = s.moment();
    const c = createCamera();
    c.advance(0.1, s, S, 1.8);
    c.change("walk");
    for (const steer of [{ ahead: 1, aside: 0 }, { ahead: 0, aside: 1 }, { ahead: -1, aside: 0 }, { ahead: 0, aside: -1 }, { ahead: 1, aside: -1 }])
      for (let i = 0; i < 80; i++) {
        c.steer({ ...steer, up: 0, fast: true });
        const [x, y, z] = c.advance(0.1, s, S, 1.8).eye;
        if (i < 15) continue; // still on its way from the camera before
        expect([x > -52 && x < 704 && Math.abs(z) < 178, Math.abs(x) < 2000 && Math.abs(z) < 1200, y > 20]).toEqual([false, true, true]);
      }
  });
  it("starts turning when a key is held with the story on", () => {
    const c = createCamera();
    c.steer({ ahead: 0, aside: 0, up: 0, fast: false });
    expect(c.mode).toBe("story");
    c.steer({ ahead: 0, aside: 1, up: 0, fast: false });
    expect(c.mode).toBe("orbit");
  });
});
