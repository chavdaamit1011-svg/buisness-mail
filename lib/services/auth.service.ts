import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { NextRequest, NextResponse } from "next/server";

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
  return process.env.JWT_SECRET || "dev-only-insecure-secret-change-in-env";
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
