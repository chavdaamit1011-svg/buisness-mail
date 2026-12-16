import { NextRequest, NextResponse } from "next/server";
import {
  decryptMailSecret,
  getSessionFromRequest,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import { fetchImapRawMessage } from "@/lib/services/imap.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  const folder = req.nextUrl.searchParams.get("folder") || "INBOX";
  const uid = Number(req.nextUrl.searchParams.get("uid") || 0);
  const download = req.nextUrl.searchParams.get("download") === "1";
  const accountParam = (
    req.nextUrl.searchParams.get("account") || ""
  ).trim().toLowerCase();

  if (!uid) {
    return NextResponse.json(
      { ok: false, error: "Message UID is required." },
      { status: 400 }
    );
  }

  try {
    let targetSession = session;
    if (accountParam && accountParam !== session.email.toLowerCase()) {
      const tokens = readAccountTokensCookie(req);
      const tok = tokens[accountParam];
      if (!tok) {
        return NextResponse.json(
          { ok: false, error: "Forbidden: account is not authenticated." },
          { status: 403 }
        );
      }
      const decoded = verifyAuthToken(tok);
      targetSession = {
        email: decoded.email,
        password: decoded.encryptedPass
          ? decryptMailSecret(decoded.encryptedPass)
          : "",
        role: decoded.role,
        provider: decoded.provider || "stalwart",
        refreshToken: decoded.encryptedRefreshToken
          ? decryptMailSecret(decoded.encryptedRefreshToken)
          : undefined,
        accessToken: decoded.encryptedAccessToken
          ? decryptMailSecret(decoded.encryptedAccessToken)
          : undefined,
        accessTokenExpiresAt: decoded.accessTokenExpiresAt,
      };
    }

    const creds = await resolveSessionMailCreds(targetSession);
    const data = await fetchImapRawMessage({
      creds: {
        host: creds.imapHost,
        port: creds.imapPort,
        secure: creds.imapSecure,
        user: creds.user,
        pass: creds.pass,
        accessToken: creds.accessToken,
      },
      folder: folder === "all-inboxes" ? "INBOX" : folder,
      uid,
    });

    if (!data) {
      return NextResponse.json(
        { ok: false, error: "Original message not found." },
        { status: 404 }
      );
    }

    if (download) {
      const safeName = data.subject
        .replace(/[^a-zA-Z0-9._ -]/g, "_")
        .slice(0, 60);
      return new NextResponse(data.raw, {
        status: 200,
        headers: {
          "Content-Type": "message/rfc822; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeName || "message"}.eml"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return NextResponse.json({
      ok: true,
      headers: data.headers,
      raw: data.raw,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to load raw message.",
      },
      { status: 500 }
    );
  }
}
