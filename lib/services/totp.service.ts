import crypto from "crypto";
import os from "node:os";
import { NextRequest } from "next/server";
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

export function getClientIp(req: NextRequest): string {
  const raw =
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "";
  const cleaned = raw.replace(/^::ffff:/i, "").trim();
  if (cleaned && cleaned !== "::1" && cleaned !== "127.0.0.1" && cleaned !== "localhost") {
    return cleaned;
  }
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    if (!ifaces) continue;
    for (const iface of ifaces) {
      if (iface.family === "IPv4" && !iface.internal) {
        return `${iface.address} (Local)`;
      }
    }
  }
  return "127.0.0.1 (Local)";
}

export function parseDeviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  let browser = "Browser";
  const edg = ua.match(/Edg\/(\d+)/i);
  const opr = ua.match(/OPR\/(\d+)/i);
  const chr = ua.match(/Chrome\/(\d+)/i);
  const ffx = ua.match(/Firefox\/(\d+)/i);
  if (edg) browser = `Edge ${edg[1]}`;
  else if (opr) browser = `Opera ${opr[1]}`;
  else if (chr && !/Chromium/i.test(ua)) browser = `Chrome ${chr[1]}`;
  else if (ffx) browser = `Firefox ${ffx[1]}`;
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";

  let osName = "Unknown OS";
  if (/Windows NT 10\.0/i.test(ua)) osName = "Windows 10/11";
  else if (/Windows NT/i.test(ua)) osName = "Windows";
  else if (/iPhone/i.test(ua)) osName = "iPhone (iOS)";
  else if (/iPad/i.test(ua)) osName = "iPad (iPadOS)";
  else if (/Android/i.test(ua)) osName = "Android";
  else if (/Mac OS X/i.test(ua)) osName = "macOS";
  else if (/Linux/i.test(ua)) osName = "Linux";

  return `${browser} · ${osName}`;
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
    CREATE TABLE IF NOT EXISTS user_sessions (
      session_id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      device_label TEXT NOT NULL DEFAULT 'Browser',
      ip_address TEXT NOT NULL DEFAULT 'unknown',
      provider TEXT NOT NULL DEFAULT 'stalwart',
      user_agent TEXT NOT NULL DEFAULT 'unknown',
      revoked BOOLEAN NOT NULL DEFAULT FALSE,
      last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
    CREATE TABLE IF NOT EXISTS login_approval_challenges (
      challenge_id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      target_number INTEGER NOT NULL,
      options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'pending',
      new_device_label TEXT NOT NULL DEFAULT 'Browser',
      new_ip TEXT NOT NULL DEFAULT 'unknown',
      new_user_agent TEXT NOT NULL DEFAULT 'unknown',
      new_provider TEXT NOT NULL DEFAULT 'stalwart',
      payload_token TEXT NOT NULL DEFAULT '',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => null);
}

export async function upsertDeviceSession(input: {
  sessionId: string;
  email: string;
  ipAddress: string;
  userAgent: string;
  provider: string;
}) {
  if (!isDatabaseConfigured()) return;
  await ensureSecurityTables();
  const deviceLabel = parseDeviceLabel(input.userAgent);
  const cleanEmail = input.email.toLowerCase();
  const cleanIp = input.ipAddress.slice(0, 120);

  // Keep 1 active session row per (email, device_label, ip_address)
  await query(
    `DELETE FROM user_sessions
     WHERE LOWER(email) = $1
       AND device_label = $2
       AND ip_address = $3
       AND session_id <> $4`,
    [cleanEmail, deviceLabel, cleanIp, input.sessionId]
  ).catch(() => null);

  await query(
    `INSERT INTO user_sessions (session_id, email, device_label, ip_address, provider, user_agent, revoked, last_active_at)
     VALUES ($1, $2, $3, $4, $5, $6, FALSE, NOW())
     ON CONFLICT (session_id) DO UPDATE
     SET device_label = EXCLUDED.device_label,
         ip_address = EXCLUDED.ip_address,
         provider = EXCLUDED.provider,
         user_agent = EXCLUDED.user_agent,
         revoked = FALSE,
         last_active_at = NOW()`,
    [
      input.sessionId,
      cleanEmail,
      deviceLabel,
      cleanIp,
      input.provider,
      input.userAgent.slice(0, 300),
    ]
  ).catch(() => null);
}

export async function isSessionRevoked(sessionId: string): Promise<boolean> {
  if (!isDatabaseConfigured() || !sessionId) return false;
  await ensureSecurityTables();
  const res = await query<{ revoked: boolean }>(
    `SELECT revoked FROM user_sessions WHERE session_id = $1 LIMIT 1`,
    [sessionId]
  ).catch(() => null);
  return Boolean(res?.rows[0]?.revoked);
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
