import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * Pictures and times of the built app, compared with the ones saved before (docs/app-layer-plan.md, step 0), on this
 * machine only: fonts and speed differ between computers. `npm run build`, then `npm run pictures`; to save new ones,
 * `npm run pictures:save`. What is saved is in pictures/saved/, outside git.
 */
export default defineConfig({
  ...base,
  testDir: "pictures",
  timeout: 90_000,
  workers: 4,
  // (recording a trace slows every key down)
  use: { ...base.use, trace: "off", screenshot: "off" },
  snapshotPathTemplate: "pictures/saved/{arg}{ext}",
  expect: { toHaveScreenshot: { maxDiffPixels: 0, threshold: 0.02, animations: "disabled", caret: "hide" } },
});
