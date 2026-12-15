import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import {
  downloadImapAttachment,
  fetchImapStorageBreakdown,
} from "@/lib/services/imap.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  const downloadMode = req.nextUrl.searchParams.get("download") === "1";
  if (downloadMode) {
    const folderPath = req.nextUrl.searchParams.get("folder") || "";
    const uid = Number(req.nextUrl.searchParams.get("uid") || 0);
    const part = req.nextUrl.searchParams.get("part") || "";
    const requestedName = req.nextUrl.searchParams.get("name") || "";

    let creds;
    try {
      creds = await resolveSessionMailCreds(session);
    } catch {
      creds = null;
    }

    if (!creds || (!creds.pass && !creds.accessToken) || !folderPath || !uid || !part) {
      return NextResponse.json(
        { ok: false, error: "Missing attachment parameters." },
        { status: 400 }
      );
    }

    try {
      const file = await downloadImapAttachment({
        creds: {
          host: creds.imapHost,
          port: creds.imapPort,
          secure: creds.imapSecure,
          user: creds.user,
          pass: creds.pass,
          accessToken: creds.accessToken,
        },
        folderPath,
        uid,
        part,
      });
      if (!file) {
        return NextResponse.json(
          { ok: false, error: "Attachment not found." },
          { status: 404 }
        );
      }
      const safeName = (requestedName || file.filename).replace(
        /[^a-zA-Z0-9._ -]/g,
        "_"
      );
      return new NextResponse(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": file.contentType,
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "Content-Length": String(file.buffer.length),
        },
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error:
            err instanceof Error ? err.message : "Failed to download file.",
        },
        { status: 500 }
      );
    }
  }

  let quotaMb = session.provider === "stalwart" ? 5120 : 15360;
  if (isDatabaseConfigured() && session.provider === "stalwart") {
    try {
      const res = await query<{ quota_mb: number }>(
        `SELECT quota_mb FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [session.email.toLowerCase()]
      );
      if (res.rows[0]?.quota_mb) {
        quotaMb = Number(res.rows[0].quota_mb);
      }
    } catch {
      // Fallback to default
    }
  }

  const quotaBytes = quotaMb * 1024 * 1024;

  let creds;
  try {
    creds = await resolveSessionMailCreds(session);
  } catch {
    creds = null;
  }

  if (!creds || (!creds.pass && !creds.accessToken)) {
    return NextResponse.json({
      ok: true,
      storage: {
        quotaMb,
        quotaBytes,
        usedBytes: 0,
        remainingBytes: quotaBytes,
        totalMessages: 0,
        categories: {
          documents: { bytes: 0, count: 0 },
          images: { bytes: 0, count: 0 },
          media: { bytes: 0, count: 0 },
          otherAttachments: { bytes: 0, count: 0 },
          emailsText: { bytes: 0, count: 0 },
        },
        folders: [],
        items: [],
      },
    });
  }

  try {
    const breakdown = await fetchImapStorageBreakdown({
      host: creds.imapHost,
      port: creds.imapPort,
      secure: creds.imapSecure,
      user: creds.user,
      pass: creds.pass,
      accessToken: creds.accessToken,
    });
    const effectiveQuotaBytes =
      session.provider !== "stalwart" && breakdown.limitBytes && breakdown.limitBytes > 0
        ? breakdown.limitBytes
        : quotaBytes;
    const remainingBytes = Math.max(0, effectiveQuotaBytes - breakdown.usedBytes);

    return NextResponse.json({
      ok: true,
      storage: {
        quotaMb,
        quotaBytes: effectiveQuotaBytes,
        usedBytes: breakdown.usedBytes,
        remainingBytes,
        totalMessages: breakdown.totalMessages,
        categories: breakdown.categories,
        folders: breakdown.folders,
        items: breakdown.items,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to scan mailbox storage.",
      },
      { status: 500 }
    );
  }
}
