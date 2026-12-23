/**
 * Who lets an assistant change the plan: you, never the assistant (user, 23 Dec 2026). Every tool that isn't marked
 * read-only goes through `gated` (build.ts does it as it registers them), and nothing is saved without `mayChange`.
 *
 * - The first change asks with the protocol's own question to the user (elicitation), which the client shows and
 *   the assistant can neither see as a tool nor answer in a tool's arguments. Yes is kept in the access file
 *   (core/assistant-access.ts): for every assistant on this computer, until it's turned off in shed's Settings.
 *   A client only says its own name, so a yes "for this one" would promise more than it could keep.
 * - No changes nothing and isn't kept: the next change asks again.
 * - A client that can't show a question gets a refusal that says where in shed to allow it.
 */
import { randomUUID } from "node:crypto";
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, inputRequired, inputResponse, type CallToolResult, type ClientCapabilities, type Implementation, type InputRequiredResult, type McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { readAccess, writeAccess } from "./plan-files";

const WHERE = "in the shed desktop app: Settings… (File menu, tray or the command palette), under Assistants";

export const READ_ONLY = `Nothing was changed: shed is set to read only for assistants. Only the user can turn that off, ${WHERE}.`;
export const CANT_ASK = `Nothing was changed: the user hasn't allowed assistants to change the plan, and this client can't show them the question. They can allow it ${WHERE}, “Change the plan without asking”. Then try again.`;
const NOT_ALLOWED = `Nothing was changed: the user turned off changes to the plan by assistants. They can allow them ${WHERE}.`;
export const SAID_NO = `Nothing was changed: the user said no to changing the plan. Don't try again unless they ask for it. They can also allow it ${WHERE}.`;

export const refusal = (text: string): CallToolResult => ({ content: [{ type: "text", text }], isError: true });

/** Whether a change may be saved now, read from the file at that moment: why not, or null. */
export function mayChange(): string | null {
  const a = readAccess();
  return a.readOnly ? READ_ONLY : a.allowed ? null : NOT_ALLOWED;
}

const QUESTION = "change";

/** What the assistant said it would do, on one line and not too long: its words, so in quotes. */
const said = (args: unknown) =>
  Object.entries((args ?? {}) as Record<string, unknown>)
    .map(([k, v]) => `${k} “${String(v).replace(/\s+/g, " ").slice(0, 120)}”`)
    .join(", ");

export function createGate(server: McpServer) {
  // the questions asked and not answered yet: an answer counts once, and only for the call it was asked about
  const asked = new Map<string, string>();

  const client = (ctx: ServerContext) => {
    // a client of the 2026 protocol says who it is with every request, an older one once, at the start
    const env = ctx.mcpReq.envelope as { [CLIENT_CAPABILITIES_META_KEY]?: ClientCapabilities; [CLIENT_INFO_META_KEY]?: Implementation } | undefined;
    const capabilities = env?.[CLIENT_CAPABILITIES_META_KEY] ?? server.server.getClientCapabilities();
    const e = capabilities?.elicitation;
    return {
      name: (env?.[CLIENT_INFO_META_KEY] ?? server.server.getClientVersion())?.name.replace(/\s+/g, " ").slice(0, 60),
      // a form is what `elicitation: {}` means too; a client may have only links
      asks: !!e && (!!e.form || !e.url),
    };
  };

  return function gated<A>(name: string, title: string, run: (args: A) => Promise<CallToolResult>) {
    return async (args: A, ctx: ServerContext): Promise<CallToolResult | InputRequiredResult> => {
      const call = JSON.stringify([name, args]);
      const state = ctx.mcpReq.requestState<string>();
      const answered = state !== undefined && asked.get(state) === call && asked.delete(state);
      if (answered) {
        // read before the file: a no to this change holds even if another question got a yes meanwhile
        const a = inputResponse(ctx.mcpReq.inputResponses, QUESTION);
        if (a.kind !== "elicit" || a.action !== "accept") return refusal(SAID_NO);
      }
      const access = readAccess();
      if (access.readOnly) return refusal(READ_ONLY);
      if (!access.allowed) {
        if (answered) writeAccess({ ...access, allowed: true });
        else {
          const who = client(ctx);
          if (!who.asks) return refusal(CANT_ASK);
          const id = randomUUID();
          asked.set(id, call);
          const what = said(args);
          return inputRequired({
            requestState: id,
            inputRequests: {
              [QUESTION]: inputRequired.elicit({
                message: `Let assistants change your shed plan? ${who.name ? `“${who.name}”` : "An assistant"} wants to use “${title}”${what ? `: ${what}` : ""}.\n\nAccept: this change and later ones go ahead without asking, from any assistant on this computer, until you turn it off in shed's Settings. Undo in shed takes changes to the plan back.\nDecline: nothing changes.`,
                requestedSchema: { type: "object", properties: {} },
              }),
            },
          });
        }
      }
      return run(args);
    };
  };
}
