// The desktop app's static export (next.config.ts: SHED_DESKTOP=1 → .next-desktop/), on any shell.
import { spawnSync } from "node:child_process";

const r = spawnSync("npx", ["next", "build"], { stdio: "inherit", shell: true, env: { ...process.env, SHED_DESKTOP: "1" } });
process.exit(r.status ?? 1);
