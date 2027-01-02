import type { FromDrawing, ToDrawing } from "./messages";
import type { OpenScene, Scene } from "./scene";

type Port = { postMessage(m: FromDrawing): void; onmessage: ((e: MessageEvent<ToDrawing>) => void) | null };

/** This many pictures after a change, and as long as the drawing isn't finished, but never on and on. */
const SETTLES = 12;
const AT_MOST = 400;
/** The worker's side of a drawing: opens the scene it is asked for, and draws it at the pace it is given. The app's and the sketch pages' (scripts/sketch-pages.mjs). */
export function play(port: Port, load: (scene: string) => Promise<{ open: OpenScene }>) {
  let scene: Scene | null = null;
  let fps = 30;
  let at = 0;
  let way: { from: number; to: number; began: number; over: number } | null = null;
  let stale = true;
  let told = false;
  let cursor = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: ToDrawing[] | null = [];
  /** standing still, it may still finish what it changed, this many pictures */
  let settles = 0;
  let finishing = 0;

  const fail = (e: unknown) => {
    if (timer) clearTimeout(timer);
    scene = null;
    port.postMessage({ type: "failed", why: e instanceof Error ? e.message : String(e) });
  };
  const draw = () => {
    timer = null;
    if (!scene) return;
    const now = performance.now();
    try {
      if (way) {
        const part = way.over > 0 ? Math.min(1, (now - way.began) / way.over) : 1;
        // slow at both ends
        at = way.from + (way.to - way.from) * (part * part * (3 - 2 * part));
        scene.to(at);
        stale = true;
      }
      const moved = scene.frame(now);
      if (!told) port.postMessage({ type: "drawn" });
      told = true;
      if (way && at === way.to) {
        way = null;
        port.postMessage({ type: "arrived", progress: at });
      }
      const again = moved || !!way;
      stale = false;
      if (again && fps === 0 && (settles-- > 0 || (finishing-- > 0 && scene.unfinished?.()))) timer = setTimeout(draw, 40);
      else if (fps > 0 && again) timer = setTimeout(draw, Math.max(2, 1000 / fps - (performance.now() - now)));
    } catch (e) {
      fail(e);
    }
  };
  const wake = () => {
    if (timer || !scene) return;
    // (standing still it draws only what changed)
    if (stale) [settles, finishing] = [SETTLES, AT_MOST];
    if (fps > 0 || stale) timer = setTimeout(draw, 0);
  };
  const hear = (m: ToDrawing) => {
    if (m.type === "open" || !scene) return;
    if (m.type === "to") {
      const from = m.from ?? at;
      way = { from, to: m.progress, began: performance.now(), over: fps > 0 && from !== m.progress ? m.over : 0 };
      stale = true;
    } else if (m.type === "size") {
      scene.size(m.px);
      stale = true;
    } else if (m.type === "pace") {
      fps = m.fps;
      // a way that is half gone when it stops ends at once
      if (!fps && way) way.over = 0;
    } else {
      const c = scene.touch?.(m.touch) ?? "";
      if (c !== cursor) port.postMessage({ type: "cursor", cursor: (cursor = c) });
    }
    wake();
  };
  port.onmessage = ({ data: m }) => {
    if (m.type !== "open") return void (waiting ? waiting.push(m) : hear(m));
    load(m.scene)
      .then(({ open }) => {
        scene = open(m.canvas, m.options);
        scene.to((at = m.progress));
        const held = waiting ?? [];
        waiting = null;
        held.forEach(hear);
        stale = true;
        wake();
      })
      .catch(fail);
  };
}
