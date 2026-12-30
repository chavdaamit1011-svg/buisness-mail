import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "../config/db";

const JWT_EXPIRES_IN = "7d";

export type UserRole = "admin" | "owner" | "user";
export type MailAccountProvider =
  | "stalwart"
  | "gmail-app"
  | "gmail-oauth"
  | "yahoo-app"
  | "zoho-app"
  | "outlook-app"
  | "custom-imap";

export interface AuthTokenPayload {
  userId: number;
  email: string;
  role: UserRole;
  sid?: string;
  provider?: MailAccountProvider;
  customImapHost?: string;
  customImapPort?: number;
  customSmtpHost?: string;
  customSmtpPort?: number;
  encryptedPass?: string;
  encryptedRefreshToken?: string;
  encryptedAccessToken?: string;
  accessTokenExpiresAt?: number;
  avatarUrl?: string;
  displayName?: string;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET environment variable must be set in production.");
    }
    return "dev-only-insecure-secret-change-in-env";
  }
  return secret;
}

function getAesKey(): Buffer {
  return crypto.createHash("sha256").update(getJwtSecret()).digest();
}

export function encryptMailSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptMailSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(":");
  if (!ivHex || !tagHex || !dataHex) return "";
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getAesKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  return jwt.verify(token, getJwtSecret()) as AuthTokenPayload;
}

export function readAccountTokensCookie(
  req: NextRequest
): Record<string, string> {
  const raw = req.cookies.get("onebox_accounts")?.value;
  if (!raw) return {};
  try {
    const decoded = jwt.verify(raw, getJwtSecret()) as {
      tokens?: Record<string, string>;
    };
    return decoded?.tokens && typeof decoded.tokens === "object"
      ? decoded.tokens
      : {};
  } catch {
    return {};
  }
}

export function signAccountTokensCookie(
  tokens: Record<string, string>
): string {
  return jwt.sign({ tokens }, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function getStoredAccounts(
  req: NextRequest
): Array<{
  email: string;
  role: UserRole;
  provider: MailAccountProvider;
  token: string;
}> {
  const tokens = readAccountTokensCookie(req);
  const result: Array<{
    email: string;
    role: UserRole;
    provider: MailAccountProvider;
    token: string;
  }> = [];
  for (const [email, token] of Object.entries(tokens)) {
    try {
      const decoded = verifyAuthToken(token);
      const effectiveRole: UserRole =
        decoded.role === "owner" || isAdminEmail(decoded.email)
          ? "owner"
          : decoded.role === "admin"
          ? "admin"
          : "user";
      result.push({
        email: decoded.email || email,
        role: effectiveRole,
        provider: decoded.provider || "stalwart",
        token,
      });
    } catch {
      // Skip expired/invalid stored tokens
    }
  }
  return result;
}

export function isAdminEmail(email: string): boolean {
  const raw = process.env.ADMIN_EMAILS || "";
  if (!raw.trim()) return false;
  const allowlist = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.trim().toLowerCase());
}

export interface SessionInfo {
  email: string;
  password: string;
  role: UserRole;
  sid?: string;
  provider: MailAccountProvider;
  customImapHost?: string;
  customImapPort?: number;
  customSmtpHost?: string;
  customSmtpPort?: number;
  refreshToken?: string;
  accessToken?: string;
  accessTokenExpiresAt?: number;
  avatarUrl?: string;
  displayName?: string;
}

export function getSessionFromRequest(
  req: NextRequest
): SessionInfo | null {
  const token = req.cookies.get("smpt_token")?.value;
  if (!token) return null;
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
    const effectiveRole: UserRole =
      decoded.role === "owner" || isAdminEmail(decoded.email)
        ? "owner"
        : decoded.role === "admin"
        ? "admin"
        : "user";
    return {
      email: decoded.email,
      password,
      role: effectiveRole,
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

export function requireOwner(
  req: NextRequest
): { ok: true; email: string; role: "owner" } | { ok: false; response: NextResponse } {
  if (isAdminRequest(req.headers.get("authorization"))) {
    return { ok: true, email: "api-key-owner", role: "owner" };
  }
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      ),
    };
  }
  if (session.role !== "owner") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: OneBox Owner privileges required." },
        { status: 403 }
      ),
    };
  }
  return { ok: true, email: session.email, role: "owner" };
}

export function requireAdmin(
  req: NextRequest
):
  | { ok: true; email: string; role: "admin" | "owner"; domain: string }
  | { ok: false; response: NextResponse } {
  if (isAdminRequest(req.headers.get("authorization"))) {
    return { ok: true, email: "api-key-owner", role: "owner", domain: "" };
  }
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      ),
    };
  }
  if (session.role !== "admin" && session.role !== "owner") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: Domain Admin privileges required." },
        { status: 403 }
      ),
    };
  }
  const domain = session.email.split("@")[1]?.toLowerCase() || "";
  return { ok: true, email: session.email, role: session.role, domain };
}

export function requireOwnerOrAdmin(
  req: NextRequest
):
  | { ok: true; email: string; role: "admin" | "owner"; domain: string }
  | { ok: false; response: NextResponse } {
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      ),
    };
  }
  if (session.role !== "owner" && session.role !== "admin") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Forbidden: Owner privileges required." },
        { status: 403 }
      ),
    };
  }
  const domain = session.email.split("@")[1]?.toLowerCase() || "";
  return { ok: true, email: session.email, role: session.role, domain };
}

export function isAdminRequest(authHeader: string | null): boolean {
  const adminKey = process.env.ADMIN_API_KEY;
  if (!adminKey) return false;
  if (!authHeader) return false;
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (token === adminKey) return true;
  try {
    const decoded = verifyAuthToken(token);
    return decoded.role === "owner" || decoded.role === "admin";
  } catch {
    return false;
  }
}

export interface UserPermissions {
  role: UserRole;
  domain: string;
  canAccessAdmin: boolean;
  canAccessOwner: boolean;
  isSuperOwner: boolean;
  allowWhatsapp: boolean;
  allowUnified: boolean;
}

const globalForPermSchema = globalThis as unknown as {
  __oneboxPermSchemaReady?: boolean;
};

export async function ensureUserPermissionColumns(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (globalForPermSchema.__oneboxPermSchemaReady) return;
  await query(`
    ALTER TABLE virtual_users
      ADD COLUMN IF NOT EXISTS can_access_admin BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS can_access_owner BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS allow_whatsapp BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS allow_unified BOOLEAN NOT NULL DEFAULT TRUE;
  `).catch(() => null);

  const ownerEmail = (process.env.MAIL_OWNER_EMAIL || "test@test.kalpitevolution.in")
    .trim()
    .toLowerCase();
  await query(
    `UPDATE virtual_users
     SET can_access_admin = TRUE, can_access_owner = TRUE
     WHERE LOWER(email) = $1`,
    [ownerEmail]
  ).catch(() => null);

  globalForPermSchema.__oneboxPermSchemaReady = true;
}

export async function getUserPermissions(
  email: string,
  fallbackRole: UserRole = "user"
): Promise<UserPermissions> {
  const cleanEmail = (email || "").trim().toLowerCase();
  const domain = cleanEmail.split("@")[1] || "";
  const superEmail = (process.env.MAIL_OWNER_EMAIL || "test@test.kalpitevolution.in")
    .trim()
    .toLowerCase();
  const isPrimarySuper = Boolean(cleanEmail && cleanEmail === superEmail);

  if (!isDatabaseConfigured() || !cleanEmail) {
    const canAdmin = isPrimarySuper || fallbackRole === "admin";
    const canOwner = isPrimarySuper || fallbackRole === "owner" || canAdmin;
    return {
      role: fallbackRole,
      domain,
      canAccessAdmin: canAdmin,
      canAccessOwner: canOwner,
      isSuperOwner: isPrimarySuper,
      allowWhatsapp: true,
      allowUnified: true,
    };
  }

  await ensureUserPermissionColumns();
  const res = await query<{
    role: string;
    can_access_admin: boolean;
    can_access_owner: boolean;
    allow_whatsapp: boolean;
    allow_unified: boolean;
  }>(
    `SELECT role, can_access_admin, can_access_owner, allow_whatsapp, allow_unified
     FROM virtual_users
     WHERE LOWER(email) = $1
     LIMIT 1`,
    [cleanEmail]
  ).catch(() => null);

  const row = res?.rows[0];
  const dbRole: UserRole =
    row?.role === "admin" || row?.role === "owner" || row?.role === "user"
      ? row.role
      : fallbackRole;

  if (isPrimarySuper) {
    return {
      role: dbRole,
      domain,
      canAccessAdmin: true,
      canAccessOwner: true,
      isSuperOwner: true,
      allowWhatsapp: true,
      allowUnified: true,
    };
  }

  // A domain-only owner (role === 'owner' on e.g. jalpari.co.in)
  // does NOT get Admin Portal access unless explicitly granted can_access_admin.
  const canAccessAdmin = Boolean(row?.can_access_admin) || dbRole === "admin";
  const canAccessOwner =
    Boolean(row?.can_access_owner) || dbRole === "owner" || canAccessAdmin;

  return {
    role: dbRole,
    domain,
    canAccessAdmin,
    canAccessOwner,
    isSuperOwner: canAccessAdmin && canAccessOwner,
    allowWhatsapp: row ? Boolean(row.allow_whatsapp) : true,
    allowUnified: row ? Boolean(row.allow_unified) : true,
  };
}

export async function requirePortalAccess(
  req: NextRequest,
  portal: "admin" | "owner"
): Promise<
  | { ok: true; email: string; perms: UserPermissions }
  | { ok: false; response: NextResponse }
> {
  if (isAdminRequest(req.headers.get("authorization"))) {
    return {
      ok: true,
      email: "api-key-admin",
      perms: {
        role: "admin",
        domain: "",
        canAccessAdmin: true,
        canAccessOwner: true,
        isSuperOwner: true,
        allowWhatsapp: true,
        allowUnified: true,
      },
    };
  }
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Authentication required." },
        { status: 401 }
      ),
    };
  }
  const perms = await getUserPermissions(session.email, session.role);
  const allowed = portal === "admin" ? perms.canAccessAdmin : perms.canAccessOwner;
  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error:
            portal === "admin"
              ? "Forbidden: Super Admin access required."
              : "Forbidden: Domain Owner access required.",
        },
        { status: 403 }
      ),
    };
  }
  return { ok: true, email: session.email, perms };
}
