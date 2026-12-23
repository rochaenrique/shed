// Profiles the app itself (render, re-plan, save) in headless Chrome, over the DevTools protocol.
// Needs a profiling build being served:  npx next build --profile && npx next start -p 3457
//   node scripts/profile-app.mjs <plan.shed.json> [--url http://localhost:3457] [--reps 3] [--json out.json]
//     [--only estimate,newTask,probe] [--local shed.instantPlan=off] [--now 2026-12-11T15:00]
// Uses a throwaway Chrome profile in the temp folder; your own browser and data are never touched.
// The plan is loaded into that profile's IndexedDB; rows are the app's __shedProfLog (prof.ts),
// with "render <Zone>" rows from React's Profiler (prof-zone.tsx).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SourceMapConsumer } from "source-map-js";

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const planPath = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
if (!planPath) throw new Error("usage: node scripts/profile-app.mjs <plan.shed.json> [--url ...] [--reps 3]");
const url = opt("--url", "http://localhost:3457");
const reps = Number(opt("--reps", "3"));
const jsonOut = opt("--json", null);
// --cpu typeName: a CPU profile of that scenario, by function (needs SHED_PROFILE=1 at build for names)
const cpuFor = opt("--cpu", null);
// --only estimate,undo: just those scenarios; --local shed.instantPlan=off: a localStorage entry before the plan loads
const only = opt("--only", null)?.split(",");
const local = opt("--local", null);
// --now 2027-01-24T10:00: the page's clock starts there (Date only; performance.now and timers are real)
const fakeNow = opt("--now", null);
const chromePath = opt("--chrome", ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find(existsSync));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (m) => process.stderr.write(`[profile-app] ${m}\n`);
// a hung page must not hang the run
setTimeout(() => (step("timed out"), process.exit(2)), Number(opt("--timeout", "600")) * 1000).unref();
const port = 9300 + Math.floor(Math.random() * 500);
const profileDir = mkdtempSync(path.join(tmpdir(), "shed-prof-"));
const chrome = spawn(chromePath, [`--headless=new`, `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, "--window-size=1510,900", "--no-first-run", "about:blank"], { stdio: "ignore" });

let ws;
let seq = 0;
const waiting = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          const w = m.id && waiting.get(m.id);
          if (!w) return;
          waiting.delete(m.id);
          if (m.error) w.reject(new Error(m.error.message));
          else w.resolve(m.result);
        };
        return;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error("Chrome didn't start");
}

// in the page: helpers to type, wait for quiet, and read the profile log
const PAGE_HELPERS = `
window.__p = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  take() { const l = window.__shedProfLog ?? []; window.__shedProfLog = []; return l; },
  async type(el, text, gap) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    el.focus();
    for (const ch of text) {
      const t0 = performance.now();
      set.call(el, el.value + ch);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      // what the typist sees: from the key to the frame that shows it
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      (window.__shedProfLog ??= []).push({ label: "keystroke", at: Date.now(), row: { "input -> next frame": performance.now() - t0 } });
      await this.sleep(Math.max(0, gap - (performance.now() - t0)));
    }
  },
  async quiet(ms = 2500) { await this.sleep(ms); },
};`;

const maps = new Map();
async function sourceMap(url) {
  if (!maps.has(url))
    maps.set(
      url,
      fetch(url)
        .then((r) => r.text())
        .then((js) => {
          const m = js.match(/\/\/# sourceMappingURL=(\S+)\s*$/);
          return m ? fetch(new URL(m[1], url)) : null;
        })
        .then((r) => (r?.ok ? r.json() : null))
        .then((j) => (j ? new SourceMapConsumer(j) : null))
        .catch(() => null),
    );
  return maps.get(url);
}
async function cpuReport(profile, ms) {
  const self = new Map();
  const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  const byFile = new Map();
  for (const n of profile.nodes) {
    const t = dt.get(n.id) ?? 0;
    if (!t) continue;
    const f = n.callFrame;
    let where = f.url ? `${f.url.split("/").pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}` : `(${f.functionName || "native"})`;
    let name = f.functionName || "(anonymous)";
    let file = f.url ? "(js)" : name;
    if (f.url) {
      const sm = await sourceMap(f.url);
      const o = sm?.originalPositionFor({ line: f.lineNumber + 1, column: f.columnNumber });
      if (o?.source) {
        file = o.source.replace(/^.*?\/(src|node_modules)\//, "$1/");
        where = `${file}:${o.line}`;
        name = o.name || name;
      }
    }
    const k = `${name}  ${where}`;
    self.set(k, (self.get(k) ?? 0) + t);
    const fk = file.startsWith("node_modules/") ? file.split("/").slice(0, file.split("/")[1].startsWith("@") ? 3 : 2).join("/") : file;
    byFile.set(fk, (byFile.get(fk) ?? 0) + t);
  }
  console.log(`\n== CPU (${ms} ms recorded), self time by file`);
  for (const [k, v] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${v.toFixed(1).padStart(8)} ms  ${k}`);
  // inclusive time of app functions (src/), each counted once per stack
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const label = new Map();
  for (const n of profile.nodes) {
    const f = n.callFrame;
    if (!f.url) continue;
    const sm = await sourceMap(f.url);
    const o = sm?.originalPositionFor({ line: f.lineNumber + 1, column: f.columnNumber });
    if (o?.source?.includes("/src/")) label.set(n.id, `${o.name || f.functionName || "(anonymous)"}  ${o.source.replace(/^.*?\/src\//, "src/")}:${o.line}`);
  }
  const incl = new Map();
  for (const n of profile.nodes) {
    const t = dt.get(n.id) ?? 0;
    if (!t) continue;
    const seen = new Set();
    for (let at = n.id; at !== undefined; at = parent.get(at)) {
      const l = label.get(at);
      if (l && !seen.has(l)) {
        seen.add(l);
        incl.set(l, (incl.get(l) ?? 0) + t);
      }
    }
  }
  console.log(`== CPU, app code: total time including what it calls`);
  for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`  ${v.toFixed(1).padStart(8)} ms  ${k}`);
  console.log(`== CPU, self time by function`);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ${v.toFixed(1).padStart(8)} ms  ${k}`);
}

const scenarios = {
  // typing a task's name in the Plan tab's task list, 150 ms between keys (a fast typist)
  async typeName() {
    return evaluate(`(async () => {
      const names = [...document.querySelectorAll('input[aria-label="Name"]')];
      const el = names[6] ?? names[0];
      // the task list isn't on screen (another tab is open): nothing to type into
      if (!el) return { keys: [], after: [], name: "", rows: 0 };
      __p.take();
      await __p.type(el, "abcdef", 150);
      const keys = __p.take();
      el.blur();
      await __p.quiet();
      return { keys, after: __p.take(), name: el.value, rows: document.querySelectorAll('input[aria-label="Name"]').length };
    })()`);
  },
  // "next row" down the Tasks tree in the Plan layout (its Selection panel open), a key every 120 ms: from the key to
  // the frame that shows it, then a key every 33 ms (held down): how long 30 of them take
  async nextRow() {
    return evaluate(`(async () => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === "Plan");
      tab?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); tab?.click();
      await __p.sleep(2500);
      const rows = () => [...document.querySelectorAll("button[data-work-name]")].filter((e) => e.offsetParent);
      rows()[0]?.focus();
      await __p.sleep(800);
      if (window.__openTask) { document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await __p.sleep(800); rows()[0]?.focus(); await __p.sleep(500); }
      __p.take();
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const down = () => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      const ts = [];
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now();
        down();
        const sync = performance.now() - t0;
        await frame();
        ts.push({ label: "next row", row: { "the key itself": sync, "key -> next frame": performance.now() - t0 } });
        await __p.sleep(Math.max(0, 120 - (performance.now() - t0)));
      }
      const after = __p.take();
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) { const t = performance.now(); down(); await frame(); await __p.sleep(Math.max(0, 33 - (performance.now() - t))); }
      ts.push({ label: "held: 30 rows (at best ~1000 ms)", row: { total: performance.now() - t0 } });
      __p.take();
      return { keys: ts, after, name: document.activeElement.dataset.workName + " in " + (tab?.textContent ?? "no Plan tab"), rows: rows().length };
    })()`);
  },
  // an estimate change: one edit that re-plans (the common case), then the plan on screen
  async estimate() {
    return evaluate(`(async () => {
      __p.take();
      __shedPlanner.update((d) => { window.__planSeen = d.horizon.end + ", " + d.work.length + " tasks"; const w = d.work.find((x) => x.demand.kind === "fixed" && x.demand.hours > 0 && !x.repeat); if (w) w.demand.hours += 0.25; });
      await __p.quiet(4000);
      return { keys: [], after: __p.take(), name: window.__planSeen, rows: 0 };
    })()`);
  },
  // a new 3h task due in 9 days (an edit every plan feels: the model changes near today), then the plan on screen;
  // the name reported is the page's today, to check --now
  async newTask() {
    return evaluate(`(async () => {
      __p.take();
      window.__newTasks = (window.__newTasks ?? 0) + 1;
      const due = new Date(Date.now() + 9 * 864e5);
      const iso = due.getFullYear() + "-" + String(due.getMonth() + 1).padStart(2, "0") + "-" + String(due.getDate()).padStart(2, "0");
      __shedPlanner.update((d) => void d.work.push({ id: "prof-new-" + window.__newTasks + "-" + Date.now(), name: "New " + window.__newTasks, color: "#60a5fa", demand: { kind: "fixed", hours: 3 }, deadline: iso }));
      await __p.quiet(6000);
      return { keys: [], after: __p.take(), name: "today " + new Date().toISOString().slice(0, 16) + ", due " + iso, rows: 0 };
    })()`);
  },
  // what the plan on screen is (checking a case): days, tasks, the solver's status and time, the near window
  async probe() {
    return evaluate(`(async () => {
      const s = __shedPlanner.sched;
      return { keys: [], after: [], name: JSON.stringify({ days: s.days.length, first: s.days[0]?.date, buckets: s.buckets.length, status: s.solverStatus, solveMs: Math.round(s.solveMs), near: s.stats.coarse?.nearEnd ?? null, log: __shedPlanner.log.length, today: new Date().toString().slice(0, 21) }), rows: 0 };
    })()`);
  },
  async undo() {
    return evaluate(`(async () => {
      document.activeElement?.blur();
      __p.take();
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      await __p.quiet();
      return { keys: [], after: __p.take() };
    })()`);
  },
  // start-up from the plan as the app saved it (after the edits above: the current file format)
  async reload() {
    await send("Page.reload");
    for (let i = 0; i < 150; i++) {
      await sleep(200);
      if (await evaluate(`!!window.__shedPlanner && (window.__shedProfLog ?? []).some((e) => e.label === "replan" || e.label === "replan (cached)")`).catch(() => false)) break;
    }
    await sleep(3000);
    // then one edit: its save is the first one after a load
    await evaluate(`(async () => { __shedPlanner.update((d) => { d.modifiers.buffer = d.modifiers.buffer === 0 ? 0.05 : 0; }); await new Promise((r) => setTimeout(r, 2500)); })()`);
    const after = await evaluate(`window.__shedProfLog ?? []`);
    await evaluate(PAGE_HELPERS + "; __p.take(); true");
    return { keys: [], after };
  },
  // a model edit: +1h on a fixed estimate (as the estimate field does)
  async estimate() {
    return evaluate(`(async () => {
      __p.take();
      __shedPlanner.update((d) => {
        const leaf = d.work.find((w) => w.demand.kind === "fixed" && w.demand.hours > 0 && !d.work.some((x) => x.parent === w.id));
        leaf.demand.hours += 1;
      });
      await __p.quiet();
      return { keys: [], after: __p.take() };
    })()`);
  },
};

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
}
function summarize(entries) {
  const byLabel = new Map();
  for (const e of entries) {
    const g = byLabel.get(e.label) ?? { rows: 0, m: new Map() };
    g.rows++;
    for (const [k, v] of Object.entries(e.row)) g.m.set(k, [...(g.m.get(k) ?? []), v]);
    byLabel.set(e.label, g);
  }
  return byLabel;
}
function print(name, entries) {
  console.log(`\n== ${name} (${entries.length} rows)`);
  for (const [label, { rows, m }] of summarize(entries)) {
    const items = [...m].map(([k, vs]) => [k, median(vs), Math.max(...vs)]).filter(([, med, max]) => max >= 0.5).sort((a, b) => b[1] - a[1]);
    console.log(`  ${label} ×${rows}`);
    for (const [k, med, max] of items) console.log(`    ${k.padEnd(40)} ${med.toFixed(1).padStart(8)} ms  (max ${max.toFixed(1)})`);
  }
}

try {
  step("starting Chrome");
  await connect();
  await send("Page.enable");
  await send("Runtime.enable");
  // a headless page has no focus of its own: without this no focus event fires, and picking a row does nothing
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__shedProf = true;" });
  if (fakeNow)
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => { const D = Date, off = D.parse(${JSON.stringify(fakeNow)}) - D.now();
        class Shifted extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }
        window.Date = Shifted; })();`,
    });
  // open the app once (it creates its database), then put the plan in and reload onto it
  const fileText = readFileSync(planPath, "utf8");
  const f = JSON.parse(fileText);
  step("opening the app");
  await send("Page.navigate", { url });
  await sleep(4000);
  step("loading the plan");
  await evaluate(`(async () => {
    // as the app stores a plan since Fast open (db.ts savePlan): the file's text, read lazily (a bare tree from a
    // v3 file doesn't validate, and the app would quietly start its example instead)
    const text = ${JSON.stringify(fileText)};
    const planId = ${JSON.stringify(f.tree.planId)};
    const db = await new Promise((res, rej) => { const r = indexedDB.open("shed"); r.onsuccess = () => res(r.result); r.onerror = rej; });
    await new Promise((res, rej) => { const tx = db.transaction(["trees", "meta"], "readwrite"); tx.objectStore("trees").put({ planId, name: "profile", updatedAt: Date.now(), file: text }); tx.objectStore("meta").put({ key: "lastPlanId", value: planId }); tx.oncomplete = res; tx.onerror = rej; });
    db.close();
    ${local ? `localStorage.setItem(${JSON.stringify(local.split("=")[0])}, ${JSON.stringify(local.split("=").slice(1).join("="))});` : ""}
    return true;
  })()`);
  step("reloading onto the plan");
  const t0 = Date.now();
  await send("Page.reload");
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    if (await evaluate(`!!window.__shedPlanner && (window.__shedProfLog ?? []).some((e) => e.label === "replan")`).catch(() => false)) break;
  }
  // the plan on screen must be the file's (its log, as long), not the example the app starts when loading failed
  const loadedLog = await evaluate(`window.__shedPlanner?.log.length ?? -1`);
  if (loadedLog !== (f.log ?? []).length && (f.log ?? []).length) throw new Error(`the app didn't open the plan: log ${loadedLog} entries, the file's ${(f.log ?? []).length}`);
  const startLog = await evaluate(`window.__shedProfLog ?? []`);
  console.log(`app up and planned in ${Date.now() - t0} ms (reload to first plan)`);
  print("start-up", startLog);
  await evaluate(PAGE_HELPERS + "; __p.take(); true");
  await sleep(2000);
  const all = {};
  for (const [name, run] of Object.entries(scenarios).filter(([n]) => !only || only.includes(n))) {
    step(name);
    const keys = [];
    const after = [];
    const cpu = cpuFor === name;
    if (cpu) {
      await send("Profiler.enable");
      await send("Profiler.setSamplingInterval", { interval: 100 });
      await send("Profiler.start");
    }
    const tc = Date.now();
    for (let r = 0; r < reps; r++) {
      const out = await run();
      keys.push(...out.keys);
      if (out.name !== undefined) step(`typed: "${out.name}", ${out.rows} rows`);
      after.push(...out.after);
    }
    if (cpu) await cpuReport((await send("Profiler.stop")).profile, Date.now() - tc);
    all[name] = { keys, after };
    if (keys.length) print(`${name}: per keystroke`, keys);
    print(`${name}: after`, after);
  }
  const shot = opt("--shot", null);
  if (shot) writeFileSync(shot, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ startLog, ...all }, null, 1));
} finally {
  ws?.close();
  chrome.kill();
  await sleep(500);
  try {
    rmSync(profileDir, { recursive: true, force: true });
  } catch {}
}
