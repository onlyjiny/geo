import "./env";
import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

function make() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  // prepare:false keeps it compatible with Neon's pooled (pgbouncer) connection string.
  return postgres(url, { max: 3, prepare: false, idle_timeout: 20 });
}

export function sql() {
  if (!globalThis.__sql) globalThis.__sql = make();
  return globalThis.__sql;
}
