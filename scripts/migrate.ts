// Makes or updates the server's tables (accounts and sync) on DATABASE_URL:
//   npm run db:migrate              (reads .env.local, e.g. after `vercel env pull .env.local`)
import { existsSync } from "node:fs";
import { migrate } from "../src/server/migrate";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { server } = await import("../src/server/db");
const s = server();
await migrate(s.sql, s.auth);
await s.pool.end();
console.log("Tables are up to date.");
