import { Pool } from "pg";
import { pgStore } from "./pg-store";
import { makeAuth } from "./auth";
import type { Sql } from "./sql";

/**
 * The server's database (Neon Postgres, from the Vercel Marketplace: it sets
 * `DATABASE_URL`) and what's built on it, made on first use so a build
 * without the variable still works.
 */
let made: { pool: Pool; sql: Sql; auth: ReturnType<typeof makeAuth>; store: ReturnType<typeof pgStore> } | null = null;

export function poolSql(pool: Pool): Sql {
  return {
    query: async <T,>(text: string, params?: unknown[]) => (await pool.query(text, params)) as unknown as { rows: T[] },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Sql = { query: async <T,>(t: string, p?: unknown[]) => (await client.query(t, p)) as unknown as { rows: T[] }, tx: (f) => f(q) };
        const r = await fn(q);
        await client.query("commit");
        return r;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

export function server() {
  if (made) return made;
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
  const sql = poolSql(pool);
  const store = pgStore(sql);
  const auth = makeAuth({ database: pool, secret: process.env.BETTER_AUTH_SECRET, baseURL: process.env.BETTER_AUTH_URL, onDelete: (id) => store.forget(id) });
  made = { pool, sql, auth, store };
  return made;
}
