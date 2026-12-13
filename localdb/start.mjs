// Local dev DB: real PostgreSQL binaries from npm, data kept in <repo>/.localdb.
// Connection: postgresql://postgres:postgres@127.0.0.1:54329/postgres
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.localdb");
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: 54329,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

if (!existsSync(path.join(dataDir, "PG_VERSION"))) await pg.initialise();
await pg.start();
console.log("PostgreSQL ready on 127.0.0.1:54329 (data: .localdb)");

const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
