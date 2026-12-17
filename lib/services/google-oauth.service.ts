import type { NextRequest } from "next/server";
import { isDatabaseConfigured, query } from "../config/db";
import {
  decryptMailSecret,
  encryptMailSecret,
  type MailAccountProvider,
  type SessionInfo,
} from "./auth.service";

let oauthTableEnsured = false;

async function ensureOAuthTable() {
  if (oauthTableEnsured || !isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS oauth_mail_accounts (
      email TEXT PRIMARY KEY,
      encrypted_access_token TEXT,
      encrypted_refresh_token TEXT,
      expires_at BIGINT,
      avatar_url TEXT,
      display_name TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `).catch(() => null);
  oauthTableEnsured = true;
}

export async function saveGoogleOAuthTokens(params: {
  email: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  avatarUrl?: string;
  displayName?: string;
}) {
  if (!isDatabaseConfigured()) return;
  await ensureOAuthTable();
  const cleanEmail = params.email.trim().toLowerCase();
  await query(
    `INSERT INTO oauth_mail_accounts (
       email, encrypted_access_token, encrypted_refresh_token, expires_at, avatar_url, display_name, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (email) DO UPDATE SET
       encrypted_access_token = EXCLUDED.encrypted_access_token,
       encrypted_refresh_token = COALESCE(EXCLUDED.encrypted_refresh_token, oauth_mail_accounts.encrypted_refresh_token),
       expires_at = EXCLUDED.expires_at,
       avatar_url = COALESCE(EXCLUDED.avatar_url, oauth_mail_accounts.avatar_url),
       display_name = COALESCE(EXCLUDED.display_name, oauth_mail_accounts.display_name),
       updated_at = NOW()`,
    [
      cleanEmail,
      encryptMailSecret(params.accessToken),
      params.refreshToken ? encryptMailSecret(params.refreshToken) : null,
      params.expiresAt,
      params.avatarUrl || null,
      params.displayName || null,
    ]
  );
}

export async function getStoredGoogleOAuthAccount(email: string): Promise<{
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  avatarUrl?: string;
  displayName?: string;
} | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureOAuthTable();
  const res = await query<{
    encrypted_access_token: string | null;
    encrypted_refresh_token: string | null;
    expires_at: string | null;
    avatar_url: string | null;
    display_name: string | null;
  }>(
    `SELECT encrypted_access_token, encrypted_refresh_token, expires_at, avatar_url, display_name
     FROM oauth_mail_accounts WHERE email = $1 LIMIT 1`,
    [email.trim().toLowerCase()]
  ).catch(() => null);

  const row = res?.rows[0];
  if (!row) return null;
  return {
    accessToken: row.encrypted_access_token
      ? decryptMailSecret(row.encrypted_access_token)
      : undefined,
    refreshToken: row.encrypted_refresh_token
      ? decryptMailSecret(row.encrypted_refresh_token)
      : undefined,
    expiresAt: row.expires_at ? Number(row.expires_at) : undefined,
    avatarUrl: row.avatar_url || undefined,
    displayName: row.display_name || undefined,
  };
}

export async function updateStoredGoogleProfileMeta(params: {
  email: string;
  avatarUrl?: string | null;
  displayName?: string;
}) {
  if (!isDatabaseConfigured()) return;
  await ensureOAuthTable();
  const cleanEmail = params.email.trim().toLowerCase();
  if ("avatarUrl" in params) {
    await query(
      `INSERT INTO oauth_mail_accounts (email, avatar_url, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (email) DO UPDATE SET
         avatar_url = EXCLUDED.avatar_url,
         updated_at = NOW()`,
      [cleanEmail, params.avatarUrl ?? null]
    );
  }
  if (typeof params.displayName === "string") {
    await query(
      `INSERT INTO oauth_mail_accounts (email, display_name, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (email) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         updated_at = NOW()`,
      [cleanEmail, params.displayName]
    );
  }
}

export function getPublicOrigin(req: NextRequest): string {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "") ||
    "https";
  const host = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim();
  if (host && !/^[0-9a-f]{12}(?::\d+)?$/i.test(host)) {
    return `${proto}://${host}`;
  }
  if (process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    return process.env.NEXT_PUBLIC_APP_URL.trim().replace(/\/+$/, "");
  }
  if (process.env.GOOGLE_REDIRECT_URI?.trim()) {
    try {
      return new URL(process.env.GOOGLE_REDIRECT_URI.trim()).origin;
    } catch {
      // ignore invalid URL
    }
  }
  return req.nextUrl.origin;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getGoogleOAuthConfig(origin?: string) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const redirectUri =
    (process.env.GOOGLE_REDIRECT_URI || "").trim() ||
    `${(origin || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3333").replace(/\/+$/, "")}/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

export async function refreshGoogleAccessToken(
  refreshToken: string
): Promise<{ accessToken: string; expiresAt: number }> {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured on the server.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const data = await res.json();
  if (!res.ok || !data?.access_token) {
    throw new Error(
      data?.error_description || data?.error || "Failed to refresh Google token."
    );
  }

  const expiresInSec = Number(data.expires_in || 3600);
  return {
    accessToken: String(data.access_token),
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export interface ResolvedMailCreds {
  provider: MailAccountProvider;
  user: string;
  pass?: string;
  accessToken?: string;
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
}

export async function resolveSessionMailCreds(
  session: Pick<
    SessionInfo,
    | "email"
    | "password"
    | "provider"
    | "refreshToken"
    | "accessToken"
    | "accessTokenExpiresAt"
    | "customImapHost"
    | "customImapPort"
    | "customSmtpHost"
    | "customSmtpPort"
  >
): Promise<ResolvedMailCreds> {
  const provider = session.provider || "stalwart";

  if (provider === "gmail-app") {
    return {
      provider,
      user: session.email,
      pass: session.password,
      imapHost: "imap.gmail.com",
      imapPort: 993,
      imapSecure: true,
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
      smtpSecure: true,
    };
  }

  if (provider === "yahoo-app") {
    return {
      provider,
      user: session.email,
      pass: session.password,
      imapHost: "imap.mail.yahoo.com",
      imapPort: 993,
      imapSecure: true,
      smtpHost: "smtp.mail.yahoo.com",
      smtpPort: 465,
      smtpSecure: true,
    };
  }

  if (provider === "zoho-app") {
    const isIn = session.email.toLowerCase().endsWith(".in");
    return {
      provider,
      user: session.email,
      pass: session.password,
      imapHost: session.customImapHost || (isIn ? "imap.zoho.in" : "imap.zoho.com"),
      imapPort: session.customImapPort || 993,
      imapSecure: true,
      smtpHost: session.customSmtpHost || (isIn ? "smtp.zoho.in" : "smtp.zoho.com"),
      smtpPort: session.customSmtpPort || 465,
      smtpSecure: true,
    };
  }

  if (provider === "outlook-app") {
    return {
      provider,
      user: session.email,
      pass: session.password,
      imapHost: "outlook.office365.com",
      imapPort: 993,
      imapSecure: true,
      smtpHost: "smtp.office365.com",
      smtpPort: 587,
      smtpSecure: false,
    };
  }

  if (provider === "custom-imap") {
    const imapPort = session.customImapPort || 993;
    const smtpPort = session.customSmtpPort || 465;
    return {
      provider,
      user: session.email,
      pass: session.password,
      imapHost: session.customImapHost,
      imapPort,
      imapSecure: imapPort === 993,
      smtpHost: session.customSmtpHost || session.customImapHost,
      smtpPort,
      smtpSecure: smtpPort === 465,
    };
  }

  if (provider === "gmail-oauth") {
    let token = session.accessToken || "";
    let refreshToken = session.refreshToken || "";
    let expiresAt = session.accessTokenExpiresAt || 0;

    if (!token || !refreshToken) {
      const stored = await getStoredGoogleOAuthAccount(session.email).catch(
        () => null
      );
      if (stored) {
        if (!token && stored.accessToken) token = stored.accessToken;
        if (!refreshToken && stored.refreshToken) {
          refreshToken = stored.refreshToken;
        }
        if (!expiresAt && stored.expiresAt) expiresAt = stored.expiresAt;
      }
    }

    if ((!token || expiresAt < Date.now() + 60_000) && refreshToken) {
      const refreshed = await refreshGoogleAccessToken(refreshToken);
      token = refreshed.accessToken;
      expiresAt = refreshed.expiresAt;
      await saveGoogleOAuthTokens({
        email: session.email,
        accessToken: token,
        expiresAt,
      }).catch(() => null);
    }
    if (!token) {
      throw new Error("Google OAuth session expired. Please sign in with Google again.");
    }
    return {
      provider,
      user: session.email,
      accessToken: token,
      imapHost: "imap.gmail.com",
      imapPort: 993,
      imapSecure: true,
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
      smtpSecure: true,
    };
  }

  return {
    provider: "stalwart",
    user: session.email,
    pass: session.password,
  };
}
