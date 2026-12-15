import { NextRequest, NextResponse } from "next/server";
import {
  decryptMailSecret,
  getSessionFromRequest,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import { downloadImapAttachmentByIndex } from "@/lib/services/imap.service";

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
  const attIndex = Number(req.nextUrl.searchParams.get("attIndex") ?? -1);
  const accountParam = (
    req.nextUrl.searchParams.get("account") || ""
  ).trim().toLowerCase();

  if (!uid || attIndex < 0) {
    return NextResponse.json(
      { ok: false, error: "Missing attachment parameters." },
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
      let decoded;
      try {
        decoded = verifyAuthToken(tok);
      } catch {
        return NextResponse.json(
          { ok: false, error: "Forbidden: invalid account session." },
          { status: 403 }
        );
      }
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
    const file = await downloadImapAttachmentByIndex({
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
      attIndex,
    });

    if (!file) {
      return NextResponse.json(
        { ok: false, error: "Attachment not found." },
        { status: 404 }
      );
    }

    const safeName = file.filename.replace(/[^a-zA-Z0-9._ -]/g, "_");
    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Content-Length": String(file.buffer.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to download attachment.",
      },
      { status: 500 }
    );
  }
}
