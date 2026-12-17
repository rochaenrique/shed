import { readFileSync } from "node:fs";
const dir = "C:/Users/erb/AppData/Local/Temp/claude/s/680469955156/scratchpad/jan";
const raw = JSON.parse(readFileSync(`${dir}/real-copy.raw.json`, "utf8"));
const log = raw.log as { kind: string; at: number; alloc?: unknown[] }[];
const by = new Map<string, { n: number; bytes: number }>();
for (const e of log) {
  const b = JSON.stringify(e).length;
  const x = by.get(e.kind) ?? { n: 0, bytes: 0 };
  by.set(e.kind, { n: x.n + 1, bytes: x.bytes + b });
}
console.log("log entries", log.length, "bytes", JSON.stringify(log).length, "tree bytes", JSON.stringify(raw.tree).length);
console.log([...by].map(([k, v]) => `${k}: ${v.n} entries, ${(v.bytes / 1024) | 0} KB`).join("\n"));
const acc = log.filter((e) => e.kind === "accept");
console.log("accept alloc rows avg", (acc.reduce((a, e) => a + (e.alloc?.length ?? 0), 0) / acc.length).toFixed(0));
