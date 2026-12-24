import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

// Started as `.mcp.json` does. The other tests load the tools through vitest, which knows "@/": the server doesn't, so an
// import by it anywhere in what it uses stops it from starting.
it("starts, and offers its tools", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "shed-mcp-"));
  const server = spawn(process.execPath, ["node_modules/jiti/lib/jiti-cli.mjs", "src/mcp/server.ts"], { env: { ...process.env, SHED_PLANS_DIR: dir } });
  const ended = new Promise<void>((r) => server.once("close", () => r()));
  try {
    const names = await new Promise<string[]>((resolve, reject) => {
      const send = (m: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
      let out = "";
      let err = "";
      server.stdin.on("error", () => {});
      server.stderr.on("data", (d) => (err += d));
      server.once("close", () => reject(new Error(`It stopped: ${err}`)));
      server.stdout.on("data", (d) => {
        const lines = (out += d).split("\n");
        out = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const m = JSON.parse(line);
          if (m.id === 1) {
            send({ method: "notifications/initialized" });
            send({ id: 2, method: "tools/list" });
          }
          if (m.id === 2) resolve(m.result.tools.map((t: { name: string }) => t.name));
        }
      });
      send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    });
    expect(names).toContain("shed_today");
  } finally {
    server.kill();
    await ended;
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
