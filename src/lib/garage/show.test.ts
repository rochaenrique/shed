import { beforeAll, describe, expect, it } from "vitest";
import { CAR_AWAY } from "@/logic/car-steps";
import { createCamera } from "./camera";
import { buildScene } from "./scene";
import { createShow, type Told } from "./show";
import { START } from "./story";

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
