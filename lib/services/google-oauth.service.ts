import type { MailAccountProvider, SessionInfo } from "./auth.service";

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
    "email" | "password" | "provider" | "refreshToken" | "accessToken" | "accessTokenExpiresAt"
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

  if (provider === "gmail-oauth") {
    let token = session.accessToken || "";
    const expiresAt = session.accessTokenExpiresAt || 0;
    if ((!token || expiresAt < Date.now() + 60_000) && session.refreshToken) {
      const refreshed = await refreshGoogleAccessToken(session.refreshToken);
      token = refreshed.accessToken;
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
