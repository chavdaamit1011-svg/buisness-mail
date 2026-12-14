import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { fetchImapQuota } from "@/lib/services/imap.service";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

export async function POST(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    const body = await req.json();
    const {
      from,
      to,
      cc,
      subject,
      text,
      html,
      attachments,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
    } = body ?? {};

    if (!to || typeof to !== "string" || !to.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Valid recipient email address is required." },
        { status: 400 }
      );
    }

    if (!subject || typeof subject !== "string") {
      return NextResponse.json(
        { ok: false, error: "Email subject is required." },
        { status: 400 }
      );
    }

    const resolvedUser = smtpUser || session?.email || process.env.SMTP_USER;
    const resolvedPass = smtpPass || session?.password || process.env.SMTP_PASS;
    const resolvedFrom = from || session?.email || resolvedUser || "noreply@localhost";

    // Real storage quota enforcement before sending (attachments + body)
    const attachmentBytes = Array.isArray(attachments)
      ? attachments.reduce((sum, att) => {
          const b64 = typeof att?.content === "string" ? att.content.length : 0;
          return sum + Math.floor((b64 * 3) / 4);
        }, 0)
      : 0;
    const outgoingBytes =
      Buffer.byteLength(typeof text === "string" ? text : "", "utf8") +
      Buffer.byteLength(typeof html === "string" ? html : "", "utf8") +
      attachmentBytes;

    let dbQuotaMb = 5120;
    if (isDatabaseConfigured() && resolvedUser) {
      const qRes = await query<{ quota_mb: number }>(
        `SELECT quota_mb FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [resolvedUser.toLowerCase()]
      ).catch(() => null);
      if (qRes?.rows[0]?.quota_mb) {
        dbQuotaMb = qRes.rows[0].quota_mb;
      }
    }

    if (resolvedUser && resolvedPass) {
      const quotaInfo = await fetchImapQuota({
        user: resolvedUser,
        pass: resolvedPass,
      }).catch(() => null);

      const effectiveLimitBytes =
        quotaInfo && quotaInfo.limitBytes > 0
          ? Math.min(quotaInfo.limitBytes, dbQuotaMb * 1024 * 1024)
          : dbQuotaMb * 1024 * 1024;
      const usedBytes = quotaInfo?.usedBytes || 0;

      if (usedBytes + outgoingBytes > effectiveLimitBytes) {
        const usedMb = (usedBytes / (1024 * 1024)).toFixed(1);
        const limitMb = (effectiveLimitBytes / (1024 * 1024)).toFixed(0);
        return NextResponse.json(
          {
            ok: false,
            error: `Mailbox storage limit reached (${usedMb} MB / ${limitMb} MB). Delete old emails/attachments or ask your admin to upgrade storage.`,
          },
          { status: 413 }
        );
      }
    }

    const result = await sendMailViaSmtp({
      from: resolvedFrom,
      to,
      cc,
      subject,
      text: typeof text === "string" ? text : "",
      html: typeof html === "string" ? html : undefined,
      attachments: Array.isArray(attachments) ? attachments : undefined,
      smtpHost,
      smtpPort,
      smtpUser: resolvedUser,
      smtpPass: resolvedPass,
      smtpSecure,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to dispatch email.",
      },
      { status: 502 }
    );
  }
}
