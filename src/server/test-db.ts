import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./sql";

/**
 * Postgres in memory (PGlite) for tests: as `Sql` for the sync store, and as a
 * pg-like pool for Better Auth (it takes anything with `connect` as a pool).
 */
export async function testDb() {
  const db = new PGlite();
  // one connection: PGlite runs one query at a time, and a transaction holds it
  let queue = Promise.resolve();
  const exclusive = <R>(fn: () => Promise<R>): Promise<R> => {
    const run = queue.then(fn);
    queue = run.then(
      () => {},
      () => {},
    );
    return run;
  };
  const q = async (text: string, params?: unknown[]) => {
    const r = await db.query(text, params as unknown[]);
    return { rows: r.rows as never[], rowCount: r.affectedRows ?? r.rows.length, command: text.trim().split(/\s+/)[0].toUpperCase() };
  };
  const sql: Sql = {
    query: (text, params) => exclusive(() => q(text, params)),
    tx: (fn) =>
      exclusive(async () => {
        await q("begin");
        try {
          const inner: Sql = { query: (t, p) => q(t, p), tx: (f) => f(inner) };
          const r = await fn(inner);
          await q("commit");
          return r;
        } catch (e) {
          await q("rollback");
          throw e;
        }
      }),
  };
  // Kysely's Postgres driver holds a client for a transaction (begin … commit on it)
  const pool = {
    connect: async () => {
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let got!: () => void;
      const ready = new Promise<void>((r) => (got = r));
      void exclusive(async () => {
        got();
        await held;
      });
      await ready;
      return { query: (text: string, params?: unknown[]) => q(text, params), release };
    },
    end: async () => {},
  };
  return { db, sql, pool, close: () => db.close() };
}
