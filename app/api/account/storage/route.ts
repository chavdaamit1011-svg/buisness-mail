import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { fetchImapStorageBreakdown } from "@/lib/services/imap.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  let quotaMb = 5120;
  if (isDatabaseConfigured()) {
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

  if (!session.password) {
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
      },
    });
  }

  try {
    const breakdown = await fetchImapStorageBreakdown({
      user: session.email,
      pass: session.password,
    });
    const effectiveQuotaBytes = quotaBytes;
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
