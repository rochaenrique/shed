import { M4, RAD, TAU, clamp } from "./maths";
import type { Matrix, P } from "./maths";
import type { Dress } from "./looks";
import { GHOST, N, PEN, SOLID } from "./mesh";
import type { Bag } from "./mesh";
import { LAMP, WALL } from "./room";
import { CONE_FS, CONE_VS, EDGE_FS, GHOST_FS, GRAIN_FS, PAPER_FS, PEN_FS, PEN_VS, SCREEN_VS, SHADOW_FS, SOLID_FS, SOLID_VS } from "./shaders";
import type { World } from "./world";

/** where somebody looks from, and at what; fov: how wide, in degrees; near: how close things may come; out: they stand outside the garage */
export type Lens = { eye: P; to: P; fov: number; near?: number; out?: boolean };
type Uniforms = Record<string, WebGLUniformLocation | null>;
type Program = { p: WebGLProgram; u: Uniforms };
type Buffer = { a: WebGLVertexArrayObject; n: number; parts?: Record<string, [from: number, count: number]> };
type Frames = { w: number; h: number; r: WebGLRenderbuffer[]; t: WebGLTexture[]; f: WebGLFramebuffer[] };

/**
 * What draws the garage on a canvas: `draw(lens, moment, …)`. `null` where there is no WebGL 2, or only one the processor
 * draws itself: that slows the whole app down, not only the picture.
 * The solid things and every pen line go to the graphics card once; a picture only sends where the bones are.
 */
export function studio(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const g = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true }) as WebGL2RenderingContext | null;
  if (!g) return null;
  const info = g.getExtension("WEBGL_debug_renderer_info");
  if (info && /swiftshader|llvmpipe|softpipe|basic render/i.test(String(g.getParameter(info.UNMASKED_RENDERER_WEBGL)))) {
    g.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }
  const program = (vs: string, fs: string): Program => {
    const p = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as const) {
      const x = g.createShader(t)!;
      g.shaderSource(x, s);
      g.compileShader(x);
      if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x) ?? "shader");
      g.attachShader(p, x);
    }
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) ?? "program");
    const u: Uniforms = {};
    for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) {
      const n = g.getActiveUniform(p, i)!.name.replace("[0]", "");
      u[n] = g.getUniformLocation(p, n);
    }
    return { p, u };
  };
  const prog = {
    solid: program(SOLID_VS, SOLID_FS),
    shadow: program(SOLID_VS, SHADOW_FS),
    paper: program(SCREEN_VS, PAPER_FS),
    edge: program(SCREEN_VS, EDGE_FS),
    grain: program(SCREEN_VS, GRAIN_FS),
    pen: program(PEN_VS, PEN_FS),
    ghost: program(SOLID_VS, GHOST_FS),
    cone: program(CONE_VS, CONE_FS),
  };
  const buffer = (d: Bag, sizes: number[]): Buffer => {
    const a = g.createVertexArray();
    g.bindVertexArray(a);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array(d.v), g.STATIC_DRAW);
    const w = sizes.reduce((x, y) => x + y, 0) * 4;
    let o = 0;
    sizes.forEach((n, i) => {
      g.enableVertexAttribArray(i);
      g.vertexAttribPointer(i, n, g.FLOAT, false, w, o);
      o += n * 4;
    });
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer());
    let n = 0;
    const parts: Buffer["parts"] = {};
    for (const [k, l] of Object.entries(d.parts)) {
      parts[k] = [n, l.length];
      n += l.length;
    }
    const all = new Uint32Array(n);
    for (const [k, l] of Object.entries(d.parts)) all.set(l, parts[k][0]);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, all, g.STATIC_DRAW);
    return { a, n, parts };
  };
  const cone = { v: [] as number[], parts: { cone: [] as number[] } };
  for (let k = 0; k <= 72; k++) {
    const a = (k / 72) * TAU;
    for (const [r, y] of [[42, LAMP[1]], [232, 0.6]])
      cone.v.push(LAMP[0] + Math.cos(a) * r, y, LAMP[2] + Math.sin(a) * r);
    if (k) {
      const j = k * 2;
      cone.parts.cone.push(j - 2, j, j - 1, j, j + 1, j - 1);
    }
  }
  const vao = {
      solid: buffer(SOLID, [3, 3, 2, 3]),
      ghost: buffer(GHOST, [3, 3, 2, 3]),
      pen: buffer(PEN, [3, 3, 4, 4, 1]),
      cone: buffer(cone, [3]),
      none: g.createVertexArray(),
    };
  const tex = (f: number, w: number, h: number, fmt: number, type: number, filter: number) => {
    const t = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t);
    g.texImage2D(g.TEXTURE_2D, 0, f, w, h, 0, fmt, type, null);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, filter);
    for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    return t;
  };
  const SH = 2048,
    shTex = tex(g.DEPTH_COMPONENT24, SH, SH, g.DEPTH_COMPONENT, g.UNSIGNED_INT, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_COMPARE_MODE, g.COMPARE_REF_TO_TEXTURE);
  const shF = g.createFramebuffer();
  g.bindFramebuffer(g.FRAMEBUFFER, shF);
  g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, shTex, 0);
  g.drawBuffers([g.NONE]);
  /** what a picture is drawn on before it reaches the paper: made again when the size changes */
  let kept: Frames | null = null;
  const frames = (w: number, h: number): Frames => {
    if (kept && kept.w === w && kept.h === h) return kept;
    if (kept) {
      for (const t of kept.t) g.deleteTexture(t);
      for (const r of kept.r) g.deleteRenderbuffer(r);
      for (const f of kept.f) g.deleteFramebuffer(f);
    }
    const S = Math.min(2, g.getParameter(g.MAX_SAMPLES)),
      rb = (f: number) => {
        const r = g.createRenderbuffer();
        g.bindRenderbuffer(g.RENDERBUFFER, r);
        g.renderbufferStorageMultisample(g.RENDERBUFFER, S, f, w, h);
        return r;
      },
      r = [rb(g.RGBA8), rb(g.RGBA8), rb(g.DEPTH_COMPONENT24)],
      t = [
        tex(g.RGBA8, w, h, g.RGBA, g.UNSIGNED_BYTE, g.LINEAR), tex(g.RGBA8, w, h, g.RGBA, g.UNSIGNED_BYTE, g.NEAREST),
        tex(g.DEPTH_COMPONENT24, w, h, g.DEPTH_COMPONENT, g.UNSIGNED_INT, g.NEAREST), tex(g.RGBA8, w, h, g.RGBA, g.UNSIGNED_BYTE, g.LINEAR),
      ],
      f = [0, 1, 2, 3].map(() => g.createFramebuffer());
    g.bindFramebuffer(g.FRAMEBUFFER, f[0]);
    g.framebufferRenderbuffer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.RENDERBUFFER, r[0]);
    g.framebufferRenderbuffer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT1, g.RENDERBUFFER, r[1]);
    g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.RENDERBUFFER, r[2]);
    g.bindFramebuffer(g.FRAMEBUFFER, f[1]);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t[0], 0);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, t[2], 0);
    g.bindFramebuffer(g.FRAMEBUFFER, f[2]);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT1, g.TEXTURE_2D, t[1], 0);
    g.bindFramebuffer(g.FRAMEBUFFER, f[3]);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t[3], 0);
    return (kept = { w, h, r, t, f });
  };
  let LP: Matrix | null = null,
    shadowOf = "";
  const line = { a: g.createVertexArray(), v: g.createBuffer(), i: g.createBuffer(), n: 0 };
  g.bindVertexArray(line.a);
  g.bindBuffer(g.ARRAY_BUFFER, line.v);
  [3, 3, 4, 4, 1].reduce((o, n, i) => {
    g.enableVertexAttribArray(i);
    g.vertexAttribPointer(i, n, g.FLOAT, false, 60, o);
    return o + n * 4;
  }, 0);
  g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, line.i);
  g.bindVertexArray(null);
  let lines: Bag | null = null;
  /** what the lamp doesn't throw a shadow of */
  const noShadow: Record<string, number> = { "wallB^": 1, "wallR^": 1, "wallN^": 1, "wallL^": 1, floor: 1, wallB: 1, wallR: 1, wallL: 1, wallN: 1, facade: 1, outside: 1 };
  type Extra = { time?: number; beat?: number; stamp?: string; dyn?: Bag | null };
  /**
   * S: the garage at one moment, as world() gives it; then whose it is: its colours and what hangs in it; dyn: pen lines that only live for this picture; beat: which of the pen's four hands
   * draws; stamp: changes when something moved, so that the shadows are only drawn again then
   */
  return (cam: Lens, S: World, { colours, livery, show: hung }: Dress, { time = 0, beat = 0, stamp = "", dyn = null }: Extra = {}) => {
    const bones = S.B,
      eye = cam.eye,
      power = S.power,
      out = !!cam.out,
      show: Record<string, number> = {
        ...S.show,
        ...hung,
        floor: 1,
        chest: 1,
        lamp: 1,
        stool: 1,
        arm: 1,
        piston: 1,
        exhaust: 1,
        shell: 1,
        hood: 1,
        clip: 1,
        screen: 1,
        rear: 1,
        wheel0: 1,
        wheel1: 1,
        wheel2: 1,
        wheel3: 1,
        lines: out ? 0 : 1,
        wallB: eye[2] > WALL.back ? 1 : 0,
        wallN: eye[2] < WALL.near ? 1 : 0,
        wallL: eye[0] > WALL.left ? 1 : 0,
        wallR: eye[0] < WALL.right ? 1 : 0,
        facade: out ? 1 : 0,
        outside: out || (S.show.open > 1 && eye[0] < WALL.right) ? 1 : 0,
      };
    if (!show.wallB) for (const k of ["mugThere", ...Object.keys(hung)]) show[k] = 0;
    for (const k of ["B", "R", "N", "L"]) show[`wall${k}^`] = out ? 0 : show["wall" + k];
    if (!out && eye[0] >= WALL.right) show.door = 0;
    const w = canvas.width,
      h = canvas.height,
      px = h / 640,
      V = M4.look(cam.eye, cam.to),
      near = cam.near || 40,
      far = 15000,
      VP = M4.mul(M4.lens(cam.fov, w / h, near, far), V),
      flat = new Float32Array(bones.flat()),
      lamp = M4.at(bones[N.lamp], [LAMP[0], LAMP[1] + 6, LAMP[2]]),
      aim = M4.at(bones[N.lamp], [LAMP[0], 0, LAMP[2]]);
    const F = frames(w, h);
    const use = (p: Program, o: Record<string, number | number[] | Float32Array>) => {
        g.useProgram(p.p);
        for (const [k, v] of Object.entries(o)) {
          const l = p.u[k];
          if (!l) continue;
          if (typeof v === "number") g.uniform1f(l, v);
          else if (v.length === 2) g.uniform2fv(l, v);
          else if (v.length === 3) g.uniform3fv(l, v);
          else if (v.length === 4 || k === "C") g.uniform4fv(l, v);
          else g.uniformMatrix4fv(l, false, v);
        }
      },
      bind = (p: Program, n: string, place: number, t: WebGLTexture) => {
        g.activeTexture(g.TEXTURE0 + place);
        g.bindTexture(g.TEXTURE_2D, t);
        g.uniform1i(p.u[n], place);
      },
      /** draws the parts that show; fade: each as much as it shows */
      go = (b: Buffer, skip: Record<string, number> | null = null, fade: WebGLUniformLocation | null = null) => {
        g.bindVertexArray(b.a);
        if (!b.parts) return void g.drawElements(g.TRIANGLES, b.n, g.UNSIGNED_INT, 0);
        let from = 0,
          n = 0;
        const flush = () => {
          if (n) g.drawElements(g.TRIANGLES, n, g.UNSIGNED_INT, from * 4);
          n = 0;
        };
        for (const [k, [o, l]] of Object.entries(b.parts)) {
          const s = show[k] ?? 0;
          if (s <= 0.004 || (skip && skip[k])) {
            flush();
            continue;
          }
          if (fade) {
            g.uniform1f(fade, Math.min(1, s));
            g.drawElements(g.TRIANGLES, l, g.UNSIGNED_INT, o * 4);
            continue;
          }
          if (n && from + n === o) n += l;
          else {
            flush();
            from = o;
            n = l;
          }
        }
        flush();
      };
    g.disable(g.BLEND);
    g.enable(g.DEPTH_TEST);
    g.depthMask(true);
    g.disable(g.CULL_FACE);
    if (!LP || shadowOf !== stamp) {
      LP = M4.mul(M4.lens(86, 1, 40, 640), M4.look(lamp, aim, [0, 0, 1]));
      shadowOf = stamp;
      g.bindFramebuffer(g.FRAMEBUFFER, shF);
      g.viewport(0, 0, SH, SH);
      g.clear(g.DEPTH_BUFFER_BIT);
      use(prog.shadow, { VP: LP, B: flat });
      go(vao.solid, noShadow);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, F.f[0]);
    g.drawBuffers([g.COLOR_ATTACHMENT0, g.COLOR_ATTACHMENT1]);
    g.viewport(0, 0, w, h);
    g.clearBufferfv(g.COLOR, 0, [0.125, 0.153, 0.18, 0]);
    g.clearBufferfv(g.COLOR, 1, [0.5, 0.5, 0, 0]);
    g.clearBufferfi(g.DEPTH_STENCIL, 0, 1, 0);
    g.clear(g.DEPTH_BUFFER_BIT);
    g.colorMask(false, false, false, false);
    use(prog.shadow, { VP, B: flat });
    go(vao.solid);
    g.colorMask(true, true, true, true);
    const cm = bones[N.car],
      cs = M4.dir(cm, [1, 0, 0]);
    use(prog.solid, {
      VP,
      B: flat,
      C: colours,
      livery,
      eye,
      lamp,
      aim,
      V,
      LP,
      power,
      coat: S.coat,
      tail: S.tail,
      head: S.head,
      amb: Math.min(1, 0.34 + 0.66 * power),
      open: clamp(S.show.open / 332),
      car: [cm[12], cm[14], cs[0], cs[2]],
      arc: S.arc ? [...S.arc, 0.7 + 0.3 * Math.sin(time * 53) * Math.sin(time * 17)] : [0, 0, 0, 0],
      rise: [S.raise, S.beam],
      man: [S.p.body.x, S.p.body.z],
    });
    bind(prog.solid, "sh", 0, shTex);
    g.depthFunc(g.EQUAL);
    g.depthMask(false);
    go(vao.solid);
    g.depthFunc(g.LESS);
    g.depthMask(true);
    g.bindFramebuffer(g.READ_FRAMEBUFFER, F.f[0]);
    g.readBuffer(g.COLOR_ATTACHMENT0);
    g.bindFramebuffer(g.DRAW_FRAMEBUFFER, F.f[1]);
    g.drawBuffers([g.COLOR_ATTACHMENT0]);
    g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT, g.NEAREST);
    g.readBuffer(g.COLOR_ATTACHMENT1);
    g.bindFramebuffer(g.DRAW_FRAMEBUFFER, F.f[2]);
    g.drawBuffers([g.NONE, g.COLOR_ATTACHMENT1]);
    g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT, g.NEAREST);
    g.disable(g.DEPTH_TEST);
    g.depthMask(false);
    const all = { VP, B: flat, size: [w, h], nf: [near, far], px, beat, time, eye: cam.eye, power, zoom: 640 / Math.tan((cam.fov * RAD) / 2) / 2 };
    g.bindFramebuffer(g.FRAMEBUFFER, F.f[3]);
    use(prog.edge, all);
    bind(prog.edge, "a0", 0, F.t[0]);
    bind(prog.edge, "a1", 1, F.t[1]);
    bind(prog.edge, "dep", 2, F.t[2]);
    g.bindVertexArray(vao.none);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    use(prog.paper, all);
    bind(prog.paper, "ed", 3, F.t[3]);
    bind(prog.paper, "a0", 0, F.t[0]);
    bind(prog.paper, "a1", 1, F.t[1]);
    bind(prog.paper, "dep", 2, F.t[2]);
    g.bindVertexArray(vao.none);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.enable(g.CULL_FACE);
    g.cullFace(g.BACK);
    use(prog.cone, all);
    bind(prog.cone, "dep", 2, F.t[2]);
    show.cone = 1;
    go(vao.cone);
    g.disable(g.CULL_FACE);
    use(prog.ghost, all);
    bind(prog.ghost, "dep", 2, F.t[2]);
    go(vao.ghost, null, prog.ghost.u.seen_);
    use(prog.pen, all);
    bind(prog.pen, "dep", 2, F.t[2]);
    go(vao.pen, null, prog.pen.u.seen_);
    if (dyn) {
      if (dyn !== lines) {
        lines = dyn;
        g.bindVertexArray(line.a);
        g.bindBuffer(g.ARRAY_BUFFER, line.v);
        g.bufferData(g.ARRAY_BUFFER, new Float32Array(dyn.v), g.DYNAMIC_DRAW);
        g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint32Array(dyn.parts.fx || []), g.DYNAMIC_DRAW);
        line.n = (dyn.parts.fx || []).length;
      }
      if (line.n) {
        g.uniform1f(prog.pen.u.seen_, 1);
        go(line);
      }
    }
    g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA);
    use(prog.grain, all);
    g.bindVertexArray(vao.none);
    g.drawArrays(g.TRIANGLES, 0, 3);
  };
}
