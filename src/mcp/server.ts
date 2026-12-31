/**
 * shed's local MCP server (TODO: desktop app, phase 4), over stdio: Claude
 * Code starts it (`.mcp.json`), it reads and writes the desktop app's plan
 * file, and opens no port. The app reloads the file when it changes.
 * The tools are in build.ts; who may change the plan, in gate.ts.
 *
 * Run: npm run mcp (stdout is the protocol; logs go to stderr).
 */
import { fileURLToPath } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createJiti } from "jiti";

// the app's logic imports by "@/", which jiti only knows when told
const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("..", import.meta.url)) } });
const { build } = await load.import<typeof import("./build")>("./build");
serveStdio(build);
