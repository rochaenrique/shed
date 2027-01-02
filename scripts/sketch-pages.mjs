/**
 * Puts the app's drawings (src/lib/drawings) into the sketch pages that show them, so a page opens from disk with nothing to serve and never
 * shows an older drawing than the app's: `node scripts/sketch-pages.mjs [page…]`. A page is docs/sketches/<page>.html with
 *   <figure data-scene="man" data-colour="#fbbf24"><canvas></canvas><figcaption>…</figcaption></figure>   for each drawing,
 *   <input id="t" type="range" min="0" max="100" step="any">, <button id="play">, <output id="o">,
 *   <script id="scenes"></script>   which this fills.
 * `?main` after the page's address draws without the worker and leaves the scenes in `window.scenes`, for a look at their pixels.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rolldown } from "rolldown";

const root = path.resolve(import.meta.dirname, "..");
const pages = path.join(root, "docs/sketches");
const asked = process.argv.slice(2);

/** Runs in the page. `code`: the worker's, per scene. */
function harness(code) {
  const range = document.getElementById("t"), button = document.getElementById("play"), out = document.getElementById("o"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches, views = [], main = location.search.includes("main");
  let at = Number(range.value) / 100, going = 0;
  window.scenes = {};
  for (const fig of document.querySelectorAll("figure[data-scene]")) {
    const canvas = fig.querySelector("canvas"), name = fig.dataset.scene, size = () => Math.round(canvas.clientWidth * devicePixelRatio) || 1000;
    const options = { colour: fig.dataset.colour || "#60a5fa", style: fig.dataset.style || null, seed: Number(fig.dataset.seed || 1), calm, size: size() };
    let send, cursor = (c) => (canvas.style.cursor = c);
    if (main) {
      const s = (0, eval)(`${code[name]};Scene`).open(canvas, options); s.to(at); window.scenes[name] = s;
      send = (m) => (m.type === "to" ? s.to(m.progress) : m.type === "size" ? s.size(m.px) : m.type === "touch" && cursor(s.touch?.(m.touch) ?? ""));
      const loop = (now) => { s.frame(now); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    } else {
      const w = new Worker(URL.createObjectURL(new Blob([code[name], ";Scene.start();"], { type: "text/javascript" })));
      w.onmessage = ({ data: m }) => { if (m.type === "cursor") cursor(m.cursor); if (m.type === "drawn") fig.dataset.drawn = ""; if (m.type === "failed") { fig.dataset.failed = m.why; console.error(name, m.why); } };
      w.onerror = (e) => { fig.dataset.failed = e.message; console.error(name, e.message); };
      const paper = canvas.transferControlToOffscreen(); w.postMessage({ type: "open", scene: name, canvas: paper, options, progress: at }, [paper]); send = (m) => w.postMessage(m);
      new IntersectionObserver((es) => send({ type: "pace", fps: es[es.length - 1].isIntersecting ? 40 : 0 })).observe(canvas);
    }
    new ResizeObserver(() => send({ type: "size", px: size() })).observe(canvas);
    const touch = (what) => (e) => { const r = canvas.getBoundingClientRect(); send({ type: "touch", touch: { do: what, x: ((e.clientX - r.left) / r.width) * 700, y: ((e.clientY - r.top) / r.height) * 700, kind: e.pointerType === "mouse" ? "mouse" : "touch", time: e.timeStamp } }); };
    canvas.addEventListener("pointermove", touch("move")); canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); touch("down")(e); }); canvas.addEventListener("pointerup", touch("up")); canvas.addEventListener("pointercancel", touch("leave")); canvas.addEventListener("pointerleave", touch("leave"));
    views.push(send);
  }
  const says = () => { const left = Math.round((1 - at) * 60); if (out) out.textContent = `${60 - left}m of 1h · ${left}m left`; }, go = (over) => { for (const s of views) s({ type: "to", progress: at, over }); says(); };
  const stop = () => { cancelAnimationFrame(going); going = 0; button.textContent = "Play"; button.setAttribute("aria-pressed", "false"); };
  range.addEventListener("input", () => { stop(); at = Number(range.value) / 100; go(0); });
  button.addEventListener("click", () => { if (going) return stop(); if (at >= 1) at = 0; button.textContent = "Stop"; button.setAttribute("aria-pressed", "true"); let was = performance.now(); const step = (now) => { at = Math.min(1, at + (now - was) / 45000); was = now; range.value = at * 100; go(0); if (at >= 1) return stop(); going = requestAnimationFrame(step); }; going = requestAnimationFrame(step); });
  window.sketch = { to: (p) => { stop(); at = p; range.value = p * 100; go(0); } };
  says();
}

async function bundle(scene) {
  const entry = `\0${scene}`;
  const b = await rolldown({
    input: entry,
    logLevel: "warn",
    plugins: [{ name: "scene", resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? `import { open } from ${JSON.stringify(path.join(root, `src/lib/drawings/scenes/${scene}.js`))}; import { play } from ${JSON.stringify(path.join(root, "src/lib/drawings/player.ts"))}; export { open }; export const start = () => play(self, async () => ({ open }));` : null) }],
  });
  const { output } = await b.generate({ format: "iife", name: "Scene", minify: false });
  return output[0].code;
}

for (const file of readdirSync(pages).filter((f) => f.endsWith(".html") && (!asked.length || asked.includes(f.slice(0, -5))))) {
  const html = readFileSync(path.join(pages, file), "utf8");
  const names = [...new Set([...html.matchAll(/data-scene="([a-z]+)"/g)].map((m) => m[1]))];
  if (!names.length || !html.includes('<script id="scenes">')) continue;
  const code = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await bundle(n)])));
  const script = `<script id="scenes">\n(${harness})(${JSON.stringify(code).replaceAll("</", "<\\/").replaceAll("<!--", "<\\!--")});\n</script>`;
  writeFileSync(path.join(pages, file), html.replace(/<script id="scenes">[\s\S]*?<\/script>/, () => script));
  console.log(`${file}: ${names.join(", ")}`);
}
