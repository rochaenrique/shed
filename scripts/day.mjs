// The app with no UI: a morning of commands and what every view shows, in plain Node (src/test/a-day.ts).
// Usage: npm run day
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";

// it's always the same morning
const Real = Date;
let shift = new Real("2026-12-09T10:05:00") - Real.now();
globalThis.Date = class extends Real {
  constructor(...a) {
    super(...(a.length ? a : [Real.now() + shift]));
  }
  static now() {
    return Real.now() + shift;
  }
};

// Node takes the types out by itself (`--experimental-transform-types`, for the few classes that do more with them); it only has to be told "@/" and the ".ts" that imports leave out.
// (jiti, which the other scripts use, loads a file twice when it's imported both by "@/" and by a relative path, each with a state of its own.)
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(name, ctx, next) {
    const at = name.startsWith("@/") ? new URL(name.slice(2), src) : name.startsWith(".") && ctx.parentURL ? new URL(name, ctx.parentURL) : null;
    const ts = at && new URL(`${at.href}.ts`);
    return next(ts && existsSync(ts) ? ts.href : name, ctx);
  },
});
const { aDay } = await import("../src/test/a-day.ts");
for (const kind of ["timeline", "list"]) {
  const { steps, views } = await aDay(kind, (minutes) => void (shift += minutes * 60_000));
  console.log(kind === "list" ? "\n\nThe same morning as a List day\n" : "A Timeline day\n");
  console.log(steps.join("\n"));
  console.log();
  for (const [view, text] of Object.entries(views)) console.log(`${view}: ${text}`);
}
