/**
 * The little the server needs from Postgres: queries and transactions. On
 * Vercel it's a `pg` pool on Neon (`db.ts`); in tests, PGlite (Postgres in
 * memory), so the same SQL runs in both.
 */
export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** runs `fn` in a transaction (committed when it returns, rolled back when it throws) */
  tx<R>(fn: (q: Sql) => Promise<R>): Promise<R>;
}

/** The tables sync keeps (Better Auth's are made by its own migration, `migrate.ts`). */
export const SYNC_SCHEMA = `
create table if not exists sync_plan (
  plan_id text primary key,
  owner text not null,
  label jsonb,
  updated_at bigint not null
);
create index if not exists sync_plan_owner on sync_plan (owner);

create sequence if not exists sync_seq;
create table if not exists sync_piece (
  plan_id text not null references sync_plan (plan_id) on delete cascade,
  id text not null,
  rev double precision not null,
  seq bigint not null,
  iv text not null,
  ct text not null,
  bytes integer not null,
  primary key (plan_id, id)
);
create index if not exists sync_piece_seq on sync_piece (plan_id, seq);

create table if not exists sync_key (
  user_id text primary key,
  envelope jsonb not null,
  updated_at bigint not null
);

create table if not exists sync_hit (
  user_id text not null,
  win bigint not null,
  n integer not null,
  primary key (user_id, win)
);
`;
