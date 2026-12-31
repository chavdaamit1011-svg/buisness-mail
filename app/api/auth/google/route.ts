import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import {
  getGoogleOAuthConfig,
  getPublicOrigin,
  isGoogleOAuthConfigured,
} from "@/lib/services/google-oauth.service";

export async function GET(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "auth", "google");
  if (limitRes) return limitRes;
  const origin = getPublicOrigin(req);

  if (req.nextUrl.searchParams.get("check") === "1") {
    return NextResponse.json({
      ok: true,
      configured: isGoogleOAuthConfigured(),
    });
  }

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", origin)
    );
  }

  const { clientId, redirectUri } = getGoogleOAuthConfig(origin);
  const state = crypto.randomBytes(16).toString("hex");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile https://mail.google.com/",
    access_type: "offline",
    prompt: "consent",
    state,
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const res = NextResponse.redirect(authUrl);
  res.cookies.set("onebox_google_state", state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}
