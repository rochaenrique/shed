import { expect, test, type Page } from "@playwright/test";

// The desktop's small window, in a browser: a shell that only passes on what the main window would send
const on = (more: object = {}) => ({
  at: Date.now(),
  key: "r",
  how: "timer",
  state: "going",
  tasks: [{ id: "essay", name: "Write the second chapter of the thesis", project: "Thesis", color: "#38bdf8", ms: 1_500_000, left: 5_100_000, done: true }],
  both: false,
  worked: 1_500_000,
  period: null,
  pomodoro: null,
  day: { left: 12_000_000, worked: 3_600_000, list: true },
  ends: null,
  began: null,
  asks: false,
  next: { name: "Problem set 4", color: "#f97316", when: "1h30" },
  ...more,
});
async function open(page: Page, data: object) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const calls: unknown[] = [];
    const heard = new Map<string, number>();
    const fns = new Map<number, (e: unknown) => void>();
    let n = 0;
    Object.assign(w, {
      calls,
      say: (event: string, payload: unknown) => fns.get(heard.get(event)!)?.({ event, id: 1, payload }),
      hears: (event: string) => heard.has(event),
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string, a: { event?: string; handler?: number; value?: string }) => {
          calls.push([cmd, a?.value]);
          if (cmd === "plugin:event|listen") heard.set(a.event!, a.handler!);
          return null;
        },
        transformCallback: (f: (e: unknown) => void) => (fns.set(++n, f), n),
        unregisterCallback() {},
        metadata: { currentWindow: { label: "now" }, currentWebview: { label: "now" } },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
    });
  });
  await page.goto("/now");
  await page.waitForFunction(() => (window as unknown as { hears(e: string): boolean }).hears("now-data"));
  await page.evaluate((d) => (window as unknown as { say(e: string, p: unknown): void }).say("now-data", { on: d, next: null }), data);
  await expect(page.getByRole("timer")).toBeVisible();
}
/** What sticks out of the window, or lies over something else. */
const cut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const [w, h] = [innerWidth, innerHeight];
    const seen = [...document.querySelectorAll<HTMLElement>("main button, main p, main [role=timer]")].filter((e) => !e.closest("[aria-hidden=true]"));
    for (const e of seen) {
      const r = e.getBoundingClientRect();
      if (r.left < -0.5 || r.top < -0.5 || r.right > w + 0.5 || r.bottom > h + 0.5) out.push(`${e.getAttribute("aria-label") ?? e.textContent} sticks out`);
    }
    const buttons = seen.filter((e) => e.tagName === "BUTTON").map((e) => [e.getAttribute("aria-label") ?? e.textContent, e.getBoundingClientRect()] as const);
    buttons.forEach(([a, x], i) => buttons.slice(i + 1).forEach(([b, y]) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1 && out.push(`${a} over ${b}`)));
    return out;
  });

const POMODORO = { period: 1_440_000, pomodoro: { kind: "focus", left: 1_440_000, length: 1_500_000, paused: false, long: false, nth: 1, before: 0, set: [0.1, 0, 0, 0], next: null } };
for (const [name, more] of [["the timer", {}], ["over its time, asking", { asks: true, tasks: [{ id: "essay", name: "Essay", project: null, color: "#38bdf8", ms: 9_500_000, left: -4_100_000, done: true }] }], ["a pomodoro", POMODORO], ["two tasks", { both: true, tasks: ["Essay on the second chapter", "Reading"].map((x, i) => ({ id: `t${i}`, name: x, project: null, color: "#38bdf8", ms: 1_500_000, left: 5_100_000, done: true })) }]] as const)
  test(`the small window at every size, nothing cut: ${name}`, async ({ page }, info) => {
    await open(page, on(more));
    for (const [w, h] of [[160, 48], [160, 84], [160, 140], [160, 400], [220, 60], [220, 120], [249, 90], [250, 84], [312, 48], [312, 76], [312, 84], [312, 121], [312, 122], [360, 160], [400, 200], [640, 48], [640, 84], [640, 130], [640, 400]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
      await expect.poll(() => cut(page), `${w} × ${h}`).toEqual([]);
      if ([48, 84, 200, 400].includes(h)) await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/small-${name.replace(/\W+/g, "-")}-${w}x${h}.png` : info.outputPath(`${w}x${h}.png`) });
    }
  });

test("its edges size it, and the size is kept", async ({ page }) => {
  await open(page, on());
  await page.setViewportSize({ width: 312, height: 84 });
  await page.mouse.move(309, 81);
  await page.mouse.down();
  await page.mouse.up();
  const calls = () => page.evaluate(() => (window as unknown as { calls: [string, string?][] }).calls);
  await expect.poll(calls).toContainEqual(["plugin:window|start_resize_dragging", "SouthEast"]);
  await page.mouse.move(200, 40);
  await page.setViewportSize({ width: 420, height: 180 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem("shed.smallWindowSize"))).toBe("[420,180]");
});
