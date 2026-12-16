import crypto from "crypto";
import { isDatabaseConfigured, query } from "../config/db";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(length = 20): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpCode(secret: string, counterOffset = 0): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + counterOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secret: string, token: string): boolean {
  const clean = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  for (const offset of [-1, 0, 1]) {
    if (generateTotpCode(secret, offset) === clean) {
      return true;
    }
  }
  return false;
}

export async function ensureSecurityTables() {
  if (!isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS login_activity_logs (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT 'unknown',
      user_agent TEXT NOT NULL DEFAULT 'unknown',
      provider TEXT NOT NULL DEFAULT 'password',
      status TEXT NOT NULL DEFAULT 'success',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_2fa (
      email TEXT PRIMARY KEY,
      secret TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS user_account_extras (
      email TEXT PRIMARY KEY,
      aliases_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      disposables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      delegates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => null);
}

export async function recordLoginActivity(input: {
  email: string;
  ipAddress: string;
  userAgent: string;
  provider: string;
  status: "success" | "failed";
}) {
  if (!isDatabaseConfigured()) return;
  await ensureSecurityTables();
  await query(
    `INSERT INTO login_activity_logs (email, ip_address, user_agent, provider, status)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      input.email.toLowerCase(),
      input.ipAddress.slice(0, 120),
      input.userAgent.slice(0, 300),
      input.provider,
      input.status,
    ]
  ).catch(() => null);
}
