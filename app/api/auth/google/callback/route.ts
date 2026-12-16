import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/config/db";
import {
  encryptMailSecret,
  readAccountTokensCookie,
  signAccountTokensCookie,
  signAuthToken,
} from "@/lib/services/auth.service";
import {
  getGoogleOAuthConfig,
  getPublicOrigin,
  saveGoogleOAuthTokens,
} from "@/lib/services/google-oauth.service";
import { verifyImapCredentials } from "@/lib/services/imap.service";
import {
  recordLoginActivity,
  upsertDeviceSession,
} from "@/lib/services/totp.service";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  const oauthError = req.nextUrl.searchParams.get("error") || "";
  const expectedState = req.cookies.get("onebox_google_state")?.value || "";

  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(oauthError)}`, origin)
    );
  }

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(
      new URL("/login?error=invalid_google_state", origin)
    );
  }

  const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig(origin);
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", origin)
    );
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData?.access_token) {
      return NextResponse.redirect(
        new URL("/login?error=google_token_failed", origin)
      );
    }

    const accessToken = String(tokenData.access_token);
    const refreshToken = tokenData.refresh_token
      ? String(tokenData.refresh_token)
      : undefined;
    const expiresInSec = Number(tokenData.expires_in || 3600);
    const expiresAt = Date.now() + expiresInSec * 1000;

    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const userInfo = await userRes.json();
    const email = String(userInfo?.email || "").trim().toLowerCase();
    if (!email) {
      return NextResponse.redirect(
        new URL("/login?error=google_email_missing", origin)
      );
    }

    const imapOk = await verifyImapCredentials({
      host: "imap.gmail.com",
      port: 993,
      secure: true,
      user: email,
      accessToken,
    }).catch(() => false);

    if (!imapOk) {
      return NextResponse.redirect(
        new URL("/login?error=google_imap_denied", origin)
      );
    }

    if (isDatabaseConfigured()) {
      await saveGoogleOAuthTokens({
        email,
        accessToken,
        refreshToken,
        expiresAt,
        avatarUrl:
          typeof userInfo?.picture === "string" ? userInfo.picture : undefined,
        displayName:
          typeof userInfo?.name === "string" ? userInfo.name : undefined,
      });
    }

    const sid = crypto.randomUUID();
    const jwtToken = signAuthToken({
      userId: 0,
      email,
      role: "user",
      sid,
      provider: "gmail-oauth",
      // Only embed encrypted tokens in cookie when DB is not configured
      ...(!isDatabaseConfigured()
        ? {
            encryptedAccessToken: encryptMailSecret(accessToken),
            encryptedRefreshToken: refreshToken
              ? encryptMailSecret(refreshToken)
              : undefined,
            accessTokenExpiresAt: expiresAt,
          }
        : {}),
    });

    const ipAddress =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "127.0.0.1";
    const userAgent = req.headers.get("user-agent") || "unknown";

    await Promise.all([
      recordLoginActivity({
        email,
        ipAddress,
        userAgent,
        provider: "google-oauth",
        status: "success",
      }),
      upsertDeviceSession({
        sessionId: sid,
        email,
        ipAddress,
        userAgent,
        provider: "gmail-oauth",
      }),
    ]);

    const res = NextResponse.redirect(new URL("/inbox", origin));
    res.cookies.delete("onebox_google_state");
    res.cookies.set("smpt_token", jwtToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    const existingTokens = readAccountTokensCookie(req);
    existingTokens[email] = jwtToken;
    res.cookies.set(
      "onebox_accounts",
      signAccountTokensCookie(existingTokens),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      }
    );

    return res;
  } catch {
    return NextResponse.redirect(
      new URL("/login?error=google_callback_error", origin)
    );
  }
}
