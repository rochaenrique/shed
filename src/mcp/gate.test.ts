import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_FILE, parseAccess } from "../core/assistant-access";
import { todayISO } from "../core/dates";
import { emptyPlan } from "../core/examples";
import * as H from "../core/history";
import { build } from "./build";
import { CANT_ASK, READ_ONLY, SAID_NO } from "./gate";
import { readAccess, readCurrentPlan, writeAccess, writePlan } from "./plan-files";

type Msg = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string } };
type Answer = { action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> };
type Called = { text: string; isError: boolean };

let dir: string;
const open: { close: () => Promise<void> }[] = [];
beforeEach(() => {
  // never the real plans: a folder of its own for each test
  dir = mkdtempSync(path.join(tmpdir(), "shed-gate-"));
  vi.stubEnv("SHED_PLANS_DIR", dir);
  const tree = H.createTree(emptyPlan(todayISO()), 1);
  writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ lastPlanId: tree.planId }));
  writePlan(path.join(dir, `${tree.planId}.shed.json`), { tree, log: [] });
});
afterEach(async () => {
  for (const c of open.splice(0)) await c.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const names = () => H.headNode(readCurrentPlan().file.tree).inputs.work.map((w) => w.name);
const planText = () => readFileSync(readCurrentPlan().path, "utf8");

/** A client of the 2025 protocol, as Claude Code is: `answer` is what the user presses when asked; none: it can't ask. */
async function connect(answer?: () => Answer | Promise<Answer>) {
  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  const waiting = new Map<number, (m: Msg) => void>();
  const questions: string[] = [];
  let n = 0;
  mine.onmessage = (raw) => {
    const m = raw as Msg;
    if (m.method === "elicitation/create") {
      questions.push(String(m.params?.message));
      void (async () => mine.send({ jsonrpc: "2.0", id: m.id!, result: { ...(await answer!()) } }))();
    } else if (m.id !== undefined && !m.method) waiting.get(m.id as number)?.(m);
  };
  await mine.start();
  const handle = serveStdio(build, { transport: theirs });
  open.push({ close: async () => (await handle.close(), mine.close()) });
  const send = (method: string, params: Record<string, unknown>) =>
    new Promise<Msg>((done) => {
      const id = ++n;
      waiting.set(id, done);
      void mine.send({ jsonrpc: "2.0", id, method, params });
    });
  await send("initialize", { protocolVersion: "2025-06-18", capabilities: answer ? { elicitation: {} } : {}, clientInfo: { name: "test-client", version: "1" } });
  await mine.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  const call = async (name: string, args: Record<string, unknown> = {}, more: Record<string, unknown> = {}): Promise<Called> => {
    const m = await send("tools/call", { name, arguments: args, ...more });
    const r = m.result as { content: { text: string }[]; isError?: boolean } | undefined;
    return { text: r?.content[0]?.text ?? m.error?.message ?? "", isError: !r || !!r.isError };
  };
  const tools = async () => ((await send("tools/list", {})).result as { tools: { name: string; annotations?: { readOnlyHint?: boolean }; inputSchema: { required?: string[] } }[] }).tools;
  return { call, tools, questions, send };
}
const milk = ["shed_add_task", { text: "Buy milk 15m" }] as const;

describe("who lets an assistant change the plan", () => {
  it("the first change asks the user; a yes is kept, for later changes and later servers", async () => {
    const c = await connect(() => ({ action: "accept", content: {} }));
    expect(await c.call(...milk)).toMatchObject({ isError: false });
    expect(names()).toContain("Buy milk");
    expect(c.questions).toHaveLength(1);
    expect(c.questions[0]).toContain("“test-client” wants to use “Add a task”: text “Buy milk 15m”");
    await c.call("shed_undo");
    expect(names()).not.toContain("Buy milk");
    expect(c.questions).toHaveLength(1);
    expect(readAccess()).toEqual({ allowed: true, readOnly: false });
    // another assistant, that couldn't even ask
    expect((await (await connect()).call(...milk)).isError).toBe(false);
  });

  it("a no changes nothing, says so and isn't kept", async () => {
    const answers: Answer[] = [{ action: "decline" }, { action: "cancel" }, { action: "accept", content: {} }];
    const c = await connect(() => answers.shift()!);
    const was = planText();
    expect(await c.call(...milk)).toEqual({ text: SAID_NO, isError: true });
    expect(await c.call(...milk)).toEqual({ text: SAID_NO, isError: true });
    expect(planText()).toBe(was);
    expect(readAccess().allowed).toBe(false);
    // the user asked for it after all: asked again
    expect((await c.call(...milk)).isError).toBe(false);
    expect(c.questions).toHaveLength(3);
  });

  it("a client that can't ask is refused, however often or whatever it sends", async () => {
    const c = await connect();
    const was = planText();
    for (let i = 0; i < 3; i++) expect(await c.call(...milk)).toEqual({ text: CANT_ASK, isError: true });
    // a flag in the arguments, or an answer nobody was asked for
    expect((await c.call("shed_add_task", { ...milk[1], allowed: true, confirm: true })).text).toBe(CANT_ASK);
    const forged = { inputResponses: { change: { action: "accept", content: {} } }, requestState: "made-up" };
    expect((await c.call(...milk, forged)).isError).toBe(true);
    expect(planText()).toBe(was);
    expect(readAccess().allowed).toBe(false);
    expect(CANT_ASK).toMatch(/Settings… .*Assistants/);
  });

  it("read only refuses changes without asking, also once allowed, and reading still works", async () => {
    writeAccess({ allowed: true, readOnly: true });
    const c = await connect(() => ({ action: "accept", content: {} }));
    expect(await c.call(...milk)).toEqual({ text: READ_ONLY, isError: true });
    expect(c.questions).toHaveLength(0);
    expect((await c.call("shed_search_tasks", { query: "open" })).isError).toBe(false);
    // the file is read at every call: turned off in the app, the next one goes through
    writeAccess({ allowed: true, readOnly: false });
    expect((await c.call(...milk)).isError).toBe(false);
  });

  it("read only turned on while the question is open wins over the yes", async () => {
    const c = await connect(() => (writeAccess({ allowed: false, readOnly: true }), { action: "accept", content: {} }));
    expect(await c.call(...milk)).toEqual({ text: READ_ONLY, isError: true });
    expect(readAccess()).toEqual({ allowed: false, readOnly: true });
  });

  it("two questions at once: a no to one holds though the other got a yes", async () => {
    const answers: Answer[] = [{ action: "accept", content: {} }, { action: "decline" }];
    let both = () => {};
    const bothAsked = new Promise<void>((r) => (both = r));
    let asked = 0;
    const c = await connect(async () => {
      const mine = answers[asked++];
      if (asked === 2) both();
      await bothAsked;
      return mine;
    });
    const [yes, no] = await Promise.all([c.call(...milk), c.call("shed_add_task", { text: "Sell the car 1h" })]);
    expect(yes.isError).toBe(false);
    expect(no).toEqual({ text: SAID_NO, isError: true });
    expect(names()).toEqual(["Buy milk"]);
  });

  it("every tool not marked read-only is behind the question, undo too", async () => {
    const ARGS: Record<string, Record<string, unknown>> = {
      shed_add_task: { text: "x 1h" },
      shed_check_in: { task: "x", hours: 1 },
      shed_mark_done: { task: "x" },
      shed_fix_block: { task: "x", date: todayISO(), hours: 1 },
      shed_schedule: { command: "no class" },
      shed_set_day: { date: todayISO(), kind: "list" },
      shed_timer_set: { action: "start" },
      shed_undo: {},
    };
    const c = await connect(() => ({ action: "decline" }));
    const tools = await c.tools();
    const writes = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
    // a new tool that changes the plan: give it arguments here, and it's checked like the rest
    expect(writes.sort()).toEqual(Object.keys(ARGS).sort());
    for (const name of writes) expect({ name, ...(await c.call(name, ARGS[name])) }).toEqual({ name, text: SAID_NO, isError: true });
    expect(c.questions).toHaveLength(writes.length);
    // and the ones that say they only read ask nothing, and change nothing
    const was = planText();
    for (const t of tools.filter((x) => x.annotations?.readOnlyHint === true)) await c.call(t.name, t.name === "shed_search_tasks" ? { query: "open" } : {});
    expect(c.questions).toHaveLength(writes.length);
    expect(planText()).toBe(was);
  });

  it("a client of the 2026 protocol, which brings the answer with a second request", async () => {
    const [mine, theirs] = InMemoryTransport.createLinkedPair();
    const got: Msg[] = [];
    mine.onmessage = (m) => void got.push(m as Msg);
    await mine.start();
    const handle = serveStdio(build, { transport: theirs });
    open.push({ close: async () => (await handle.close(), mine.close()) });
    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "new-client", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
    };
    const ask = async (id: number, args: Record<string, unknown>, more: Record<string, unknown> = {}) => {
      await mine.send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "shed_add_task", arguments: args, _meta: meta, ...more } });
      await vi.waitFor(() => expect(got.some((m) => m.id === id)).toBe(true));
      return got.find((m) => m.id === id)!;
    };
    const first = (await ask(1, milk[1])).result!;
    expect(first).toMatchObject({ resultType: "input_required" });
    expect(JSON.stringify(first.inputRequests)).toContain("new-client");
    const yes = { inputResponses: { change: { action: "accept", content: {} } }, requestState: first.requestState };
    // the yes is for the change that was asked about, not another one
    expect((await ask(2, { text: "Sell the car 1h" }, yes)).result).toMatchObject({ resultType: "input_required" });
    expect(names()).toEqual([]);
    expect(JSON.stringify((await ask(3, milk[1], yes)).result)).toContain("Buy milk");
    expect(names()).toEqual(["Buy milk"]);
    // turned off again in the app: the old yes doesn't count twice
    writeAccess({ allowed: false, readOnly: false });
    expect((await ask(4, milk[1], yes)).result).toMatchObject({ resultType: "input_required" });
    expect(names()).toEqual(["Buy milk"]);
  });
});

describe("the access file", () => {
  it("missing or broken means ask first, and it isn't taken for a plan", () => {
    expect(readAccess()).toEqual({ allowed: false, readOnly: false });
    writeFileSync(path.join(dir, ACCESS_FILE), "{");
    expect(readAccess()).toEqual({ allowed: false, readOnly: false });
    expect(parseAccess('{"allowed":"yes","readOnly":1}')).toEqual({ allowed: false, readOnly: false });
    expect(parseAccess("null")).toEqual({ allowed: false, readOnly: false });
    writeAccess({ allowed: true, readOnly: false });
    rmSync(path.join(dir, "meta.json"));
    expect(names()).toEqual([]);
  });
});
