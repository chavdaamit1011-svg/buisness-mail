import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  decryptMailSecret,
  encryptMailSecret,
  getSessionFromRequest,
  getUserPermissions,
  type SessionInfo,
  verifyAuthToken,
} from "@/lib/services/auth.service";

export const API_KEY_FEATURES = [
  { id: "mail_read", label: "Read Mail", description: "Inbox, Sent, Attachments, Search" },
  { id: "mail_send", label: "Send & Actions", description: "Send Email, Schedule, Read/Trash/Archive" },
  { id: "mail_drafts", label: "Drafts", description: "Create, Edit & Delete Drafts" },
  { id: "mail_tracking", label: "Mail Tracking", description: "Delivery, Open & Click Tracking" },
  { id: "labels", label: "Labels", description: "Read & Manage Mail Labels" },
  { id: "whatsapp", label: "WhatsApp", description: "WhatsApp Chats & Messaging" },
  { id: "unified", label: "Unified Messenger", description: "WhatsApp + Email Linked Timeline" },
] as const;

export type ApiKeyFeature = (typeof API_KEY_FEATURES)[number]["id"];

export interface ApiKeyDeviceRecord {
  id: number;
  apiKeyId: number;
  deviceId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  lastEndpoint: string;
  requestCount: number;
  isRevoked: boolean;
  firstSeenAt: string;
  lastUsedAt: string;
}

export interface ApiKeyRecord {
  id: number;
  name: string;
  keyPrefix: string;
  rawKey: string | null;
  boundEmail: string;
  hasStoredSecret: boolean;
  maxDevices: number;
  allowedFeatures: ApiKeyFeature[];
  isActive: boolean;
  createdBy: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  activeDeviceCount: number;
  devices: ApiKeyDeviceRecord[];
}

export interface ApiSessionResolution {
  session: SessionInfo | null;
  viaApiKey: boolean;
  apiKeyId?: number;
  deviceId?: string;
  error?: string;
  status?: number;
}

function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey.trim()).digest("hex");
}

function normalizeFeatures(raw: unknown): ApiKeyFeature[] {
  const all = API_KEY_FEATURES.map((f) => f.id);
  const valid = new Set<string>(all);
  if (!Array.isArray(raw)) return [...all];
  return Array.from(
    new Set(raw.map((v) => String(v)).filter((v): v is ApiKeyFeature => valid.has(v)))
  );
}

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

export async function ensureApiKeyTables(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      key_prefix VARCHAR(32) NOT NULL,
      key_hash VARCHAR(64) NOT NULL UNIQUE,
      key_enc TEXT,
      bound_email VARCHAR(255) NOT NULL DEFAULT '*',
      bound_password_enc TEXT,
      max_devices INTEGER NOT NULL DEFAULT 3,
      allowed_features JSONB NOT NULL DEFAULT '["mail_read","mail_send","mail_drafts","mail_tracking","labels"]'::jsonb,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by VARCHAR(255) NOT NULL DEFAULT '',
      expires_at TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS key_enc TEXT`).catch(() => null);
  await query(`
    CREATE TABLE IF NOT EXISTS api_key_devices (
      id SERIAL PRIMARY KEY,
      api_key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
      device_id VARCHAR(160) NOT NULL,
      device_name VARCHAR(160) NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      ip_address VARCHAR(64) NOT NULL DEFAULT '',
      last_endpoint VARCHAR(255) NOT NULL DEFAULT '',
      request_count INTEGER NOT NULL DEFAULT 1,
      is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (api_key_id, device_id)
    )
  `);
}

export async function createApiKey(input: {
  name: string;
  boundEmail?: string;
  boundPassword?: string;
  maxDevices?: number;
  allowedFeatures?: string[];
  expiresAt?: string | null;
  createdBy: string;
}): Promise<{ record: ApiKeyRecord; rawKey: string }> {
  await ensureApiKeyTables();
  const rawKey = crypto.randomBytes(32).toString("hex");
  const keyPrefix = rawKey.slice(0, 10);
  const keyHash = hashApiKey(rawKey);
  const keyEnc = encryptMailSecret(rawKey);
  const boundEmail = (input.boundEmail || "*").trim().toLowerCase() || "*";
  const boundPasswordEnc =
    input.boundPassword && boundEmail !== "*"
      ? encryptMailSecret(input.boundPassword)
      : null;
  const maxDevices = Math.max(1, Math.min(100, Number(input.maxDevices || 3)));
  const features = normalizeFeatures(input.allowedFeatures);
  const expiresAt = input.expiresAt ? new Date(input.expiresAt).toISOString() : null;

  const res = await query<{
    id: number;
    name: string;
    key_prefix: string;
    bound_email: string;
    bound_password_enc: string | null;
    max_devices: number;
    allowed_features: unknown;
    is_active: boolean;
    created_by: string;
    expires_at: string | null;
    last_used_at: string | null;
    created_at: string;
  }>(
    `INSERT INTO api_keys
       (name, key_prefix, key_hash, key_enc, bound_email, bound_password_enc, max_devices, allowed_features, is_active, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, TRUE, $9, $10)
     RETURNING id, name, key_prefix, bound_email, bound_password_enc, max_devices, allowed_features, is_active, created_by, expires_at, last_used_at, created_at`,
    [
      input.name.trim(),
      keyPrefix,
      keyHash,
      keyEnc,
      boundEmail,
      boundPasswordEnc,
      maxDevices,
      JSON.stringify(features),
      input.createdBy,
      expiresAt,
    ]
  );

  const row = res.rows[0];
  return {
    rawKey,
    record: {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      rawKey,
      boundEmail: row.bound_email,
      hasStoredSecret: Boolean(row.bound_password_enc),
      maxDevices: row.max_devices,
      allowedFeatures: normalizeFeatures(row.allowed_features),
      isActive: row.is_active,
      createdBy: row.created_by,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      activeDeviceCount: 0,
      devices: [],
    },
  };
}

export async function listApiKeys(): Promise<ApiKeyRecord[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureApiKeyTables();

  const [keysRes, devRes] = await Promise.all([
    query<{
      id: number;
      name: string;
      key_prefix: string;
      key_enc: string | null;
      bound_email: string;
      bound_password_enc: string | null;
      max_devices: number;
      allowed_features: unknown;
      is_active: boolean;
      created_by: string;
      expires_at: string | null;
      last_used_at: string | null;
      created_at: string;
    }>(
      `SELECT id, name, key_prefix, key_enc, bound_email, bound_password_enc, max_devices, allowed_features, is_active, created_by, expires_at, last_used_at, created_at
       FROM api_keys
       ORDER BY created_at DESC`
    ),
    query<{
      id: number;
      api_key_id: number;
      device_id: string;
      device_name: string;
      user_agent: string;
      ip_address: string;
      last_endpoint: string;
      request_count: number;
      is_revoked: boolean;
      first_seen_at: string;
      last_used_at: string;
    }>(
      `SELECT id, api_key_id, device_id, device_name, user_agent, ip_address, last_endpoint, request_count, is_revoked, first_seen_at, last_used_at
       FROM api_key_devices
       ORDER BY last_used_at DESC`
    ),
  ]);

  const devicesByKey = new Map<number, ApiKeyDeviceRecord[]>();
  for (const d of devRes.rows) {
    const list = devicesByKey.get(d.api_key_id) || [];
    list.push({
      id: d.id,
      apiKeyId: d.api_key_id,
      deviceId: d.device_id,
      deviceName: d.device_name,
      userAgent: d.user_agent,
      ipAddress: d.ip_address,
      lastEndpoint: d.last_endpoint,
      requestCount: d.request_count,
      isRevoked: d.is_revoked,
      firstSeenAt: d.first_seen_at,
      lastUsedAt: d.last_used_at,
    });
    devicesByKey.set(d.api_key_id, list);
  }

  return keysRes.rows.map((row) => {
    const devices = devicesByKey.get(row.id) || [];
    let rawKey: string | null = null;
    if (row.key_enc) {
      try {
        rawKey = decryptMailSecret(row.key_enc);
      } catch {
        rawKey = null;
      }
    }
    return {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      rawKey,
      boundEmail: row.bound_email,
      hasStoredSecret: Boolean(row.bound_password_enc),
      maxDevices: row.max_devices,
      allowedFeatures: normalizeFeatures(row.allowed_features),
      isActive: row.is_active,
      createdBy: row.created_by,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
      activeDeviceCount: devices.filter((d) => !d.isRevoked).length,
      devices,
    };
  });
}

export async function updateApiKey(
  id: number,
  patch: {
    name?: string;
    boundEmail?: string;
    boundPassword?: string;
    maxDevices?: number;
    allowedFeatures?: string[];
    isActive?: boolean;
    expiresAt?: string | null;
  }
): Promise<void> {
  await ensureApiKeyTables();
  const updates: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (typeof patch.name === "string" && patch.name.trim()) {
    updates.push(`name = $${idx++}`);
    params.push(patch.name.trim());
  }
  if (typeof patch.boundEmail === "string") {
    updates.push(`bound_email = $${idx++}`);
    params.push(patch.boundEmail.trim().toLowerCase() || "*");
  }
  if (typeof patch.boundPassword === "string" && patch.boundPassword) {
    updates.push(`bound_password_enc = $${idx++}`);
    params.push(encryptMailSecret(patch.boundPassword));
  }
  if (typeof patch.maxDevices === "number" && Number.isFinite(patch.maxDevices)) {
    updates.push(`max_devices = $${idx++}`);
    params.push(Math.max(1, Math.min(100, patch.maxDevices)));
  }
  if (Array.isArray(patch.allowedFeatures)) {
    updates.push(`allowed_features = $${idx++}::jsonb`);
    params.push(JSON.stringify(normalizeFeatures(patch.allowedFeatures)));
  }
  if (typeof patch.isActive === "boolean") {
    updates.push(`is_active = $${idx++}`);
    params.push(patch.isActive);
  }
  if (patch.expiresAt !== undefined) {
    updates.push(`expires_at = $${idx++}`);
    params.push(patch.expiresAt ? new Date(patch.expiresAt).toISOString() : null);
  }

  if (updates.length === 0) return;
  params.push(id);
  await query(
    `UPDATE api_keys SET ${updates.join(", ")} WHERE id = $${idx}`,
    params
  );
}

export async function deleteApiKey(id: number): Promise<void> {
  await ensureApiKeyTables();
  await query(`DELETE FROM api_keys WHERE id = $1`, [id]);
}

export async function setApiKeyDeviceRevoked(
  apiKeyId: number,
  deviceId: string,
  revoked: boolean
): Promise<void> {
  await ensureApiKeyTables();
  await query(
    `UPDATE api_key_devices SET is_revoked = $3 WHERE api_key_id = $1 AND device_id = $2`,
    [apiKeyId, deviceId, revoked]
  );
}

export async function removeApiKeyDevice(
  apiKeyId: number,
  deviceId: string
): Promise<void> {
  await ensureApiKeyTables();
  await query(
    `DELETE FROM api_key_devices WHERE api_key_id = $1 AND device_id = $2`,
    [apiKeyId, deviceId]
  );
}

function decodeBearerUserToken(authHeader: string | null): SessionInfo | null {
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token || !token.startsWith("eyJ")) return null;
  try {
    const decoded = verifyAuthToken(token);
    const password = decoded.encryptedPass
      ? decryptMailSecret(decoded.encryptedPass)
      : "";
    const refreshToken = decoded.encryptedRefreshToken
      ? decryptMailSecret(decoded.encryptedRefreshToken)
      : undefined;
    const accessToken = decoded.encryptedAccessToken
      ? decryptMailSecret(decoded.encryptedAccessToken)
      : undefined;
    return {
      email: decoded.email,
      password,
      role: "user", // External API tokens never elevate to admin/owner portal privileges
      sid: decoded.sid,
      provider: decoded.provider || "stalwart",
      customImapHost: decoded.customImapHost,
      customImapPort: decoded.customImapPort,
      customSmtpHost: decoded.customSmtpHost,
      customSmtpPort: decoded.customSmtpPort,
      refreshToken,
      accessToken,
      accessTokenExpiresAt: decoded.accessTokenExpiresAt,
      avatarUrl: decoded.avatarUrl,
      displayName: decoded.displayName,
    };
  } catch {
    return null;
  }
}

function readEmbedCookie(req: NextRequest): { apiKey: string; deviceId: string } | null {
  const raw = req.cookies.get("onebox_embed_ctx")?.value;
  if (!raw) return null;
  try {
    const decoded = JSON.parse(decryptMailSecret(raw)) as {
      apiKey?: string;
      deviceId?: string;
    };
    if (decoded?.apiKey && decoded?.deviceId) {
      return { apiKey: decoded.apiKey, deviceId: decoded.deviceId };
    }
  } catch {
    // ignore invalid embed cookie
  }
  return null;
}

export function encodeEmbedCookie(apiKey: string, deviceId: string): string {
  return encryptMailSecret(JSON.stringify({ apiKey, deviceId }));
}

export async function verifyEmbedApiKey(
  req: NextRequest,
  rawApiKey: string,
  explicitDeviceId?: string,
  explicitDeviceName?: string
): Promise<{
  ok: boolean;
  apiKeyId?: number;
  deviceId?: string;
  allowedFeatures?: ApiKeyFeature[];
  error?: string;
  status?: number;
}> {
  if (!isDatabaseConfigured()) {
    return { ok: false, error: "Database is required for API key authentication.", status: 503 };
  }
  await ensureApiKeyTables();
  const keyHash = hashApiKey(rawApiKey);
  const keyRes = await query<{
    id: number;
    max_devices: number;
    allowed_features: unknown;
    is_active: boolean;
    expires_at: string | null;
  }>(
    `SELECT id, max_devices, allowed_features, is_active, expires_at
     FROM api_keys
     WHERE key_hash = $1
     LIMIT 1`,
    [keyHash]
  );
  const keyRow = keyRes.rows[0];
  if (!keyRow || !keyRow.is_active) {
    return { ok: false, error: "Invalid or disabled API key.", status: 401 };
  }
  if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "API key has expired.", status: 401 };
  }

  const ua = (req.headers.get("user-agent") || "unknown").slice(0, 300);
  const ip = getClientIp(req);
  const cleanDevId = (explicitDeviceId || "").trim().slice(0, 160);
  const deviceId =
    cleanDevId ||
    `fp-${crypto.createHash("sha256").update(`${ip}::${ua}`).digest("hex").slice(0, 20)}`;
  const deviceName = (
    explicitDeviceName?.trim() ||
    cleanDevId ||
    ua.split(" ")[0] ||
    "Embedded Browser"
  ).slice(0, 160);

  const existingDevRes = await query<{ id: number; is_revoked: boolean }>(
    `SELECT id, is_revoked FROM api_key_devices WHERE api_key_id = $1 AND device_id = $2 LIMIT 1`,
    [keyRow.id, deviceId]
  );
  const existingDev = existingDevRes.rows[0];
  if (existingDev?.is_revoked) {
    return { ok: false, error: "This device has been revoked by the administrator.", status: 403 };
  }
  if (!existingDev) {
    const countRes = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM api_key_devices WHERE api_key_id = $1 AND is_revoked = FALSE`,
      [keyRow.id]
    );
    const activeCount = Number(countRes.rows[0]?.cnt || 0);
    if (activeCount >= keyRow.max_devices) {
      return {
        ok: false,
        error: `Device limit reached (max ${keyRow.max_devices} device${keyRow.max_devices === 1 ? "" : "s"}). Ask Admin to revoke an unused device.`,
        status: 403,
      };
    }
  }

  await query(
    `INSERT INTO api_key_devices (api_key_id, device_id, device_name, user_agent, ip_address, last_endpoint, request_count, first_seen_at, last_used_at)
     VALUES ($1, $2, $3, $4, $5, '/embed', 1, NOW(), NOW())
     ON CONFLICT (api_key_id, device_id) DO UPDATE SET
       device_name = CASE WHEN EXCLUDED.device_name <> '' THEN EXCLUDED.device_name ELSE api_key_devices.device_name END,
       user_agent = EXCLUDED.user_agent,
       ip_address = EXCLUDED.ip_address,
       last_endpoint = '/embed',
       request_count = api_key_devices.request_count + 1,
       last_used_at = NOW()`,
    [keyRow.id, deviceId, deviceName, ua, ip]
  ).catch(() => null);
  await query(`UPDATE api_keys SET last_used_at = NOW() WHERE id = $1`, [keyRow.id]).catch(
    () => null
  );

  return {
    ok: true,
    apiKeyId: keyRow.id,
    deviceId,
    allowedFeatures: normalizeFeatures(keyRow.allowed_features),
  };
}

export async function getEmbedRestrictions(req: NextRequest): Promise<{
  isEmbedded: boolean;
  allowedFeatures?: ApiKeyFeature[];
  revokedError?: string;
}> {
  const ctx = readEmbedCookie(req);
  if (!ctx) return { isEmbedded: false };
  const check = await verifyEmbedApiKey(req, ctx.apiKey, ctx.deviceId);
  if (!check.ok) {
    return { isEmbedded: true, revokedError: check.error || "API key access revoked" };
  }
  return { isEmbedded: true, allowedFeatures: check.allowedFeatures };
}

export async function resolveApiSession(
  req: NextRequest,
  requiredFeature?: ApiKeyFeature
): Promise<ApiSessionResolution> {
  const authHeader = req.headers.get("authorization");
  const headerApiKey = req.headers.get("x-api-key")?.trim() || "";
  const bearerRaw =
    authHeader && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
  const embedCtx = readEmbedCookie(req);
  const rawApiKey =
    headerApiKey ||
    (bearerRaw && !bearerRaw.startsWith("eyJ") ? bearerRaw : "") ||
    embedCtx?.apiKey ||
    "";

  // Normal OneBox browser session (or direct user JWT when no API key is involved)
  if (!rawApiKey) {
    const cookieSession = getSessionFromRequest(req);
    if (cookieSession) {
      return { session: cookieSession, viaApiKey: false };
    }
    const bearerSession = decodeBearerUserToken(authHeader);
    if (bearerSession) {
      return { session: bearerSession, viaApiKey: false };
    }
    return { session: null, viaApiKey: false };
  }

  if (!isDatabaseConfigured()) {
    return {
      session: null,
      viaApiKey: true,
      error: "Database is required for API key authentication.",
      status: 503,
    };
  }

  await ensureApiKeyTables();
  const keyHash = hashApiKey(rawApiKey);
  const keyRes = await query<{
    id: number;
    bound_email: string;
    bound_password_enc: string | null;
    max_devices: number;
    allowed_features: unknown;
    is_active: boolean;
    expires_at: string | null;
  }>(
    `SELECT id, bound_email, bound_password_enc, max_devices, allowed_features, is_active, expires_at
     FROM api_keys
     WHERE key_hash = $1
     LIMIT 1`,
    [keyHash]
  );

  const keyRow = keyRes.rows[0];
  if (!keyRow || !keyRow.is_active) {
    return {
      session: null,
      viaApiKey: true,
      error: "Invalid or revoked API key.",
      status: 401,
    };
  }
  if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() <= Date.now()) {
    return {
      session: null,
      viaApiKey: true,
      error: "API key has expired.",
      status: 401,
    };
  }

  const allowedFeatures = normalizeFeatures(keyRow.allowed_features);
  if (requiredFeature && !allowedFeatures.includes(requiredFeature)) {
    return {
      session: null,
      viaApiKey: true,
      error: `API key does not allow feature '${requiredFeature}'.`,
      status: 403,
    };
  }

  // Device identification & max_devices enforcement
  const ua = (req.headers.get("user-agent") || "unknown").slice(0, 300);
  const ip = getClientIp(req);
  const explicitDeviceId = req.headers.get("x-device-id")?.trim().slice(0, 160) || embedCtx?.deviceId;
  const deviceId =
    explicitDeviceId ||
    `fp-${crypto.createHash("sha256").update(`${ip}::${ua}`).digest("hex").slice(0, 20)}`;
  const deviceName = (
    req.headers.get("x-device-name")?.trim() ||
    explicitDeviceId ||
    ua.split(" ")[0] ||
    "External Device"
  ).slice(0, 160);
  const endpoint = req.nextUrl.pathname.slice(0, 255);

  const existingDevRes = await query<{ id: number; is_revoked: boolean }>(
    `SELECT id, is_revoked FROM api_key_devices WHERE api_key_id = $1 AND device_id = $2 LIMIT 1`,
    [keyRow.id, deviceId]
  );
  const existingDev = existingDevRes.rows[0];
  if (existingDev?.is_revoked) {
    return {
      session: null,
      viaApiKey: true,
      error: "This device has been revoked by the administrator.",
      status: 403,
    };
  }

  if (!existingDev) {
    const countRes = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM api_key_devices WHERE api_key_id = $1 AND is_revoked = FALSE`,
      [keyRow.id]
    );
    const activeCount = Number(countRes.rows[0]?.cnt || 0);
    if (activeCount >= keyRow.max_devices) {
      return {
        session: null,
        viaApiKey: true,
        error: `Device limit reached (max ${keyRow.max_devices} device${keyRow.max_devices === 1 ? "" : "s"}). Ask Admin to revoke an unused device.`,
        status: 403,
      };
    }
  }

  // Resolve user credentials (either from user Bearer token, browser session cookie, or bound account)
  const bearerSession = decodeBearerUserToken(authHeader);
  const cookieSession = getSessionFromRequest(req);
  let resolvedSession: SessionInfo | null = null;

  if (bearerSession) {
    if (
      keyRow.bound_email !== "*" &&
      bearerSession.email.toLowerCase() !== keyRow.bound_email.toLowerCase()
    ) {
      return {
        session: null,
        viaApiKey: true,
        error: `This API key is restricted to ${keyRow.bound_email}.`,
        status: 403,
      };
    }
    resolvedSession = bearerSession;
  } else if (cookieSession) {
    if (
      keyRow.bound_email !== "*" &&
      cookieSession.email.toLowerCase() !== keyRow.bound_email.toLowerCase()
    ) {
      return {
        session: null,
        viaApiKey: true,
        error: `This API key is restricted to ${keyRow.bound_email}.`,
        status: 403,
      };
    }
    resolvedSession = { ...cookieSession, role: "user" };
  } else if (keyRow.bound_email !== "*") {
    const boundEmail = keyRow.bound_email.toLowerCase();
    const password = keyRow.bound_password_enc
      ? decryptMailSecret(keyRow.bound_password_enc)
      : "";
    let provider: SessionInfo["provider"] = "stalwart";
    let refreshToken: string | undefined;
    let accessToken: string | undefined;

    if (!password) {
      const oauthRes = await query<{
        provider: string;
        refresh_token_enc: string | null;
        access_token_enc: string | null;
      }>(
        `SELECT provider, refresh_token_enc, access_token_enc
         FROM oauth_mail_accounts
         WHERE LOWER(email) = LOWER($1)
         LIMIT 1`,
        [boundEmail]
      ).catch(() => ({
        rows: [] as {
          provider: string;
          refresh_token_enc: string | null;
          access_token_enc: string | null;
        }[],
      }));
      const oauthRow = oauthRes.rows[0];
      if (oauthRow) {
        provider = (oauthRow.provider as SessionInfo["provider"]) || "gmail-oauth";
        refreshToken = oauthRow.refresh_token_enc
          ? decryptMailSecret(oauthRow.refresh_token_enc)
          : undefined;
        accessToken = oauthRow.access_token_enc
          ? decryptMailSecret(oauthRow.access_token_enc)
          : undefined;
      }
    } else {
      const domainPart = boundEmail.split("@")[1] || "";
      if (domainPart === "gmail.com" || domainPart === "googlemail.com") {
        provider = "gmail-app";
      } else if (domainPart.startsWith("zoho.") || domainPart.startsWith("zohomail.")) {
        provider = "zoho-app";
      } else if (domainPart.startsWith("yahoo.")) {
        provider = "yahoo-app";
      } else if (domainPart.startsWith("outlook.") || domainPart.startsWith("hotmail.")) {
        provider = "outlook-app";
      }
    }

    if (!password && !refreshToken && !accessToken) {
      return {
        session: null,
        viaApiKey: true,
        error: "User credentials required: sign in via /api/auth/login and pass Authorization: Bearer <token> alongside x-api-key.",
        status: 401,
      };
    }

    resolvedSession = {
      email: boundEmail,
      password,
      role: "user",
      provider,
      refreshToken,
      accessToken,
    };
  } else {
    return {
      session: null,
      viaApiKey: true,
      error: "User Authorization: Bearer <token> is required with this API key.",
      status: 401,
    };
  }

  // Also enforce the user's own account permissions (whatsapp / unified)
  const userPerms = await getUserPermissions(resolvedSession.email, "user");
  if (requiredFeature === "whatsapp" && !userPerms.allowWhatsapp) {
    return {
      session: null,
      viaApiKey: true,
      error: "WhatsApp access is disabled for this user account.",
      status: 403,
    };
  }
  if (requiredFeature === "unified" && !userPerms.allowUnified) {
    return {
      session: null,
      viaApiKey: true,
      error: "Unified Messenger access is disabled for this user account.",
      status: 403,
    };
  }

  // Record device usage (best-effort)
  await query(
    `INSERT INTO api_key_devices (api_key_id, device_id, device_name, user_agent, ip_address, last_endpoint, request_count, first_seen_at, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, NOW(), NOW())
     ON CONFLICT (api_key_id, device_id) DO UPDATE SET
       device_name = CASE WHEN EXCLUDED.device_name <> '' THEN EXCLUDED.device_name ELSE api_key_devices.device_name END,
       user_agent = EXCLUDED.user_agent,
       ip_address = EXCLUDED.ip_address,
       last_endpoint = EXCLUDED.last_endpoint,
       request_count = api_key_devices.request_count + 1,
       last_used_at = NOW()`,
    [keyRow.id, deviceId, deviceName, ua, ip, endpoint]
  ).catch(() => null);

  await query(`UPDATE api_keys SET last_used_at = NOW() WHERE id = $1`, [keyRow.id]).catch(
    () => null
  );

  return {
    session: resolvedSession,
    viaApiKey: true,
    apiKeyId: keyRow.id,
    deviceId,
  };
}

export async function requireApiSession(
  req: NextRequest,
  requiredFeature?: ApiKeyFeature
): Promise<
  | { ok: true; session: SessionInfo; viaApiKey: boolean }
  | { ok: false; response: NextResponse }
> {
  const res = await resolveApiSession(req, requiredFeature);
  if (!res.session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: res.error || "Unauthorized" },
        { status: res.status || 401 }
      ),
    };
  }
  return { ok: true, session: res.session, viaApiKey: res.viaApiKey };
}
