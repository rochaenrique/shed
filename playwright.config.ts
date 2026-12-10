import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (e2e/): the built app (`npm run build` first), served by `next start`.
 * Each test starts with empty storage, so the app opens on its example plan; the date
 * is pinned in the tests (page.clock) so "today" flows don't depend on the day.
 * Locally the installed Chrome runs them (no browser download); CI uses Playwright's Chromium.
 */
const PORT = 3460;
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(!process.env.CI && { channel: "chrome" }) } }],
  webServer: { command: `npx next start -p ${PORT}`, port: PORT, reuseExistingServer: !process.env.CI, timeout: 60_000 },
});
