import { handleSync, preflight, withCors } from "@/server/api";
import { server } from "@/server/db";

/** The sync API (server/api.ts). Web build only (`.api.ts`, see next.config.ts). */
const handle = async (req: Request, ctx: { params: Promise<{ action: string }> }) => {
  const { action } = await ctx.params;
  const { auth, store } = server();
  return withCors(req, await handleSync(req, action, { auth, store }));
};

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const OPTIONS = preflight;
