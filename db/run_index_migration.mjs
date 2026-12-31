import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");

function loadEnvLocal() {
  const envPath = path.join(ROOT_DIR, ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
    if (!process.env[key]) process.env[key] = val;
  }
}

async function main() {
  loadEnvLocal();
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const sqlPath = path.join(ROOT_DIR, "db", "migrations", "001_performance_indexes.sql");
  const rawSql = fs.readFileSync(sqlPath, "utf8");
  const statements = rawSql
    .split(";")
    .map((s) =>
      s
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim()
    )
    .filter(Boolean);

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    for (const stmt of statements) {
      const firstLine = stmt.split(/\r?\n/)[0];
      console.log("Running:", firstLine);
      await pool.query(stmt);
    }
    console.log(`Applied ${statements.length} CONCURRENTLY index statements.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Index migration failed:", err.message);
  process.exit(1);
});
