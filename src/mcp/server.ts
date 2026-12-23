/**
 * shed's local MCP server (TODO: desktop app, phase 4), over stdio: Claude
 * Code starts it (`.mcp.json`), it reads and writes the desktop app's plan
 * file, and opens no port. The app reloads the file when it changes.
 * The tools are in build.ts; who may change the plan, in gate.ts.
 *
 * Run: npm run mcp (stdout is the protocol; logs go to stderr).
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { build } from "./build";

serveStdio(build);
