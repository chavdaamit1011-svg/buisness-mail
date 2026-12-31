import test from "node:test";
import assert from "node:assert/strict";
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

loadEnvLocal();

test("DB connection and core read queries succeed", async () => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL must be configured");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const u = await pool.query(
      "SELECT id, email, role FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1",
      ["test@test.kalpitevolution.in"]
    );
    assert.ok(Array.isArray(u.rows));

    const d = await pool.query(
      "SELECT id, name, logo_url FROM virtual_domains WHERE LOWER(name) = $1 LIMIT 1",
      ["test.kalpitevolution.in"]
    );
    assert.ok(Array.isArray(d.rows));

    const s = await pool.query(
      `SELECT DISTINCT ON (device_label) session_id, device_label
       FROM user_sessions
       WHERE LOWER(email) = $1 AND revoked = FALSE
       ORDER BY device_label, last_active_at DESC`,
      ["test@test.kalpitevolution.in"]
    );
    assert.ok(Array.isArray(s.rows));

    const t = await pool.query(
      `SELECT tracking_id, status, sent_at
       FROM sent_mail_tracking
       WHERE LOWER(sender_email) = $1
       ORDER BY sent_at DESC
       LIMIT 20`,
      ["test@test.kalpitevolution.in"]
    );
    assert.ok(Array.isArray(t.rows));

    const c = await pool.query(
      `SELECT challenge_id, status
       FROM login_approval_challenges
       WHERE LOWER(email) = $1 AND status = 'pending' AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      ["test@test.kalpitevolution.in"]
    );
    assert.ok(Array.isArray(c.rows));
  } finally {
    await pool.end();
  }
});

test("Core migration and schema files exist", () => {
  assert.ok(fs.existsSync(path.join(ROOT_DIR, "db", "schema.sql")));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, "db", "migrate.mjs")));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, "lib", "config", "rate-limit.ts")));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, "lib", "validation", "schemas.ts")));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, "lib", "validation", "upload-safety.ts")));
});
