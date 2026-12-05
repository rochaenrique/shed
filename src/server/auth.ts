import { betterAuth, type BetterAuthOptions } from "better-auth";
import { bearer } from "better-auth/plugins";

/**
 * Accounts (Better Auth): email and password, no emails sent yet (no
 * verification, no password reset: TODO). The web app signs in with a cookie;
 * the desktop app loads its pages from its own files, so it's another origin
 * and uses a bearer token (`bearer` plugin) kept on the device.
 */

/** Where the desktop app's pages come from (Windows; macOS and Linux). */
export const DESKTOP_ORIGINS = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"];

/** Other origins allowed to call the API (desktop dev against a local server): `SHED_EXTRA_ORIGINS=a,b`. */
export const extraOrigins = () => (process.env.SHED_EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** This deployment's own addresses on Vercel (production, the branch's, this one), so previews work too. */
const vercelOrigins = () => [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL].filter((h): h is string => !!h).map((h) => `https://${h}`);

export function makeAuth(o: { database: BetterAuthOptions["database"]; secret?: string; baseURL?: string; onDelete?: (userId: string) => Promise<void>; rateLimit?: boolean }) {
  return betterAuth({
    appName: "shed",
    database: o.database,
    secret: o.secret,
    baseURL: o.baseURL,
    basePath: "/api/auth",
    trustedOrigins: [...DESKTOP_ORIGINS, ...vercelOrigins(), ...extraOrigins()],
    emailAndPassword: { enabled: true, minPasswordLength: 10, autoSignIn: true },
    // devices stay signed in: two months, renewed as they're used
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    user: { deleteUser: { enabled: true, beforeDelete: async (user) => o.onDelete?.(user.id) } },
    // serverless: counts must live in the database to be shared between instances
    rateLimit: { enabled: o.rateLimit ?? true, storage: "database", window: 60, max: 60, customRules: { "/sign-in/email": { window: 60, max: 8 }, "/sign-up/email": { window: 3600, max: 10 } } },
    telemetry: { enabled: false },
    plugins: [bearer()],
  });
}

export type Auth = ReturnType<typeof makeAuth>;
