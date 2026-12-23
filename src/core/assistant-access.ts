/**
 * What assistants (the MCP server, src/mcp) may do with the plan on this computer (user, 23 Dec 2026): the first
 * change asks you, and once you allowed it later ones don't; read only refuses them all. Kept in a small file
 * beside the desktop app's plans, so it's neither in the plan nor synced: the app's Settings and the server both
 * read and write it, and the app may be closed.
 */
export interface AssistantAccess {
  /** you said yes: changes go ahead without asking */
  allowed: boolean;
  /** no changes, whatever `allowed` says (it comes back when this goes off) */
  readOnly: boolean;
}

export const ACCESS_FILE = "assistants.json";

/** The file's text as read; missing or broken: ask first. */
export function parseAccess(text: string | null): AssistantAccess {
  let x: Partial<AssistantAccess> | null = null;
  try {
    x = text === null ? null : (JSON.parse(text) as Partial<AssistantAccess> | null);
  } catch {
    // not JSON
  }
  return { allowed: x?.allowed === true, readOnly: x?.readOnly === true };
}

export const accessText = (a: AssistantAccess) => JSON.stringify({ allowed: a.allowed, readOnly: a.readOnly }, null, 2);
