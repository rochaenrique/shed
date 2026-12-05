import { getMigrations } from "better-auth/db/migration";
import type { Auth } from "./auth";
import { SYNC_SCHEMA, type Sql } from "./sql";

/**
 * Makes the tables: Better Auth's (users, sessions, accounts, verification,
 * rate limits), then sync's. Safe to run again: only what's missing is added.
 * `npm run db:migrate` runs it on `DATABASE_URL` (scripts/migrate.ts).
 */
export async function migrate(sql: Sql, auth: Auth) {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  for (const stmt of SYNC_SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
}
