// Copies the HiGHS WASM build into public/ so the classic solver worker can load it.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const dir = path.dirname(require.resolve("highs"));
const out = path.join(import.meta.dirname, "..", "public", "highs");
mkdirSync(out, { recursive: true });
for (const f of ["highs.js", "highs.wasm"]) copyFileSync(path.join(dir, f), path.join(out, f));
console.log("copied HiGHS to public/highs");
