import { preflight, withCors } from "@/server/api";
import { server } from "@/server/db";

/**
 * Better Auth's endpoints (sign up, sign in, sign out, session, delete user).
 * Web build only: the `.api.ts` extension keeps it out of the desktop app's
 * static export (next.config.ts).
 */
const handle = (req: Request) => server().auth.handler(req).then((res) => withCors(req, res));

export const GET = handle;
export const POST = handle;
export const OPTIONS = preflight;
