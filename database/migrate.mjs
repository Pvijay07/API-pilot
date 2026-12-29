import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: resolve(root, ".env") });
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing. Copy .env.example to .env and enter credentials for your PostgreSQL server.");
  process.exit(1);
}
const require = createRequire(import.meta.url);
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

try {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  const version = "001_initial";
  const existing = await pool.query("SELECT 1 FROM schema_migrations WHERE version=$1", [version]);
  if (existing.rowCount) {
    console.log(`${version} already applied`);
  } else {
    const sql = await readFile(resolve(root, "database/migrations/001_initial.sql"), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [version]);
      await client.query("COMMIT");
      console.log(`Applied ${version}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "28P01" || code === "28000") {
    console.error("PostgreSQL rejected the configured credentials. Update DATABASE_URL in .env with the username and password for your local PostgreSQL server.");
  } else if (code === "3D000") {
    console.error("The configured PostgreSQL database does not exist yet. Create it first, or update DATABASE_URL to an existing database.");
  } else if (code === "ECONNREFUSED") {
    console.error("Could not connect to PostgreSQL. Start the service and check DATABASE_URL in .env.");
  } else {
    console.error(error);
  }
  process.exitCode = 1;
} finally { await pool.end(); }
