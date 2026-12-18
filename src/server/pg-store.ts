import type { KeyEnvelope, Sealed } from "../lib/sync-crypto";
import { SyncError, type StoredPiece, type SyncStore } from "../sync/protocol";
import type { Sql } from "./sql";

/**
 * The sync store on Postgres (protocol.ts's `SyncStore`).
 *
 * A push locks its plan's row for the transaction, so pieces of one plan get
 * their seq in commit order: a device that pulled up to seq 10 can never miss
 * a seq 9 that was still being written.
 */
export function pgStore(sql: Sql): SyncStore {
  const num = (x: unknown) => Number(x);
  return {
    async planOwner(planId) {
      const { rows } = await sql.query<{ owner: string }>("select owner from sync_plan where plan_id = $1", [planId]);
      return rows[0]?.owner ?? null;
    },

    async upsert(planId, userId, pieces, now, label) {
      return sql.tx(async (q) => {
        await q.query("insert into sync_plan (plan_id, owner, updated_at) values ($1, $2, $3) on conflict (plan_id) do nothing", [planId, userId, now]);
        const { rows } = await q.query<{ owner: string }>("select owner from sync_plan where plan_id = $1 for update", [planId]);
        // claimed by someone else between the check and here
        if (rows[0]?.owner !== userId) throw new SyncError(403, "not your plan");
        if (pieces.length)
          await q.query(
            `insert into sync_piece (plan_id, id, rev, seq, iv, ct, bytes)
             select $1, x.id, x.rev, nextval('sync_seq'), x.iv, x.ct, length(x.iv) + length(x.ct)
             from jsonb_to_recordset($2::jsonb) as x(id text, rev double precision, iv text, ct text)
             on conflict (plan_id, id) do update
               set rev = excluded.rev, seq = excluded.seq, iv = excluded.iv, ct = excluded.ct, bytes = excluded.bytes
               where sync_piece.rev < excluded.rev`,
            [planId, JSON.stringify(pieces.map(({ id, rev, iv, ct }) => ({ id, rev, iv, ct })))],
          );
        await q.query("update sync_plan set updated_at = $2, label = coalesce($3::jsonb, label) where plan_id = $1", [planId, now, label ? JSON.stringify(label) : null]);
        const r = await q.query<{ seq: string | null }>("select max(seq) as seq from sync_piece where plan_id = $1", [planId]);
        return num(r.rows[0]?.seq ?? 0);
      });
    },

    async since(planId, seq, limit) {
      const { rows } = await sql.query<{ id: string; rev: number; seq: string; iv: string; ct: string }>(
        "select id, rev, seq, iv, ct from sync_piece where plan_id = $1 and seq > $2 order by seq limit $3",
        [planId, seq, limit],
      );
      return rows.map((r): StoredPiece => ({ id: r.id, rev: num(r.rev), seq: num(r.seq), iv: r.iv, ct: r.ct }));
    },

    async plans(userId) {
      const { rows } = await sql.query<{ plan_id: string; updated_at: string; label: Sealed | null; pieces: string; bytes: string | null }>(
        `select p.plan_id, p.updated_at, p.label, count(s.id) as pieces, sum(s.bytes) as bytes
         from sync_plan p left join sync_piece s on s.plan_id = p.plan_id
         where p.owner = $1 group by p.plan_id order by p.updated_at desc`,
        [userId],
      );
      return rows.map((r) => ({ planId: r.plan_id, updatedAt: num(r.updated_at), pieces: num(r.pieces), bytes: num(r.bytes ?? 0), label: r.label }));
    },

    async userBytes(userId) {
      const { rows } = await sql.query<{ bytes: string | null }>("select sum(s.bytes) as bytes from sync_piece s join sync_plan p on p.plan_id = s.plan_id where p.owner = $1", [userId]);
      return num(rows[0]?.bytes ?? 0);
    },

    async getEnvelope(userId) {
      const { rows } = await sql.query<{ envelope: KeyEnvelope }>("select envelope from sync_key where user_id = $1", [userId]);
      return rows[0]?.envelope ?? null;
    },

    async putEnvelope(userId, e) {
      await sql.query("insert into sync_key (user_id, envelope, updated_at) values ($1, $2::jsonb, $3) on conflict (user_id) do update set envelope = excluded.envelope, updated_at = excluded.updated_at", [userId, JSON.stringify(e), Date.now()]);
    },

    async forget(userId) {
      await sql.tx(async (q) => {
        await q.query("delete from sync_plan where owner = $1", [userId]);
        await q.query("delete from sync_key where user_id = $1", [userId]);
        await q.query("delete from sync_hit where user_id = $1", [userId]);
      });
    },

    async clear(planId) {
      // under the plan's lock, so no push is half written meanwhile
      await sql.tx(async (q) => {
        await q.query("select 1 from sync_plan where plan_id = $1 for update", [planId]);
        await q.query("delete from sync_piece where plan_id = $1", [planId]);
      });
    },

    async hit(userId, win) {
      const { rows } = await sql.query<{ n: number }>(
        "insert into sync_hit (user_id, win, n) values ($1, $2, 1) on conflict (user_id, win) do update set n = sync_hit.n + 1 returning n",
        [userId, win],
      );
      // old windows go now and then
      if (Math.random() < 0.01) await sql.query("delete from sync_hit where win < $1", [win - 60]);
      return num(rows[0].n);
    },
  };
}
