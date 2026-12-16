import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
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
      bcc,
      subject,
      text,
      html,
      confidentialExpiresAt,
      requestReadReceipt,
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

    const resolvedSession = session
      ? await resolveSessionMailCreds(session)
      : null;
    const resolvedUser =
      smtpUser || resolvedSession?.user || process.env.SMTP_USER;
    const resolvedPass =
      smtpPass || resolvedSession?.pass || process.env.SMTP_PASS;
    const resolvedAccessToken = smtpPass
      ? undefined
      : resolvedSession?.accessToken;
    const resolvedHost = smtpHost || resolvedSession?.smtpHost;
    const resolvedPort = smtpPort ?? resolvedSession?.smtpPort;
    const resolvedSecure = smtpSecure ?? resolvedSession?.smtpSecure;
    const resolvedFrom =
      from || resolvedSession?.user || resolvedUser || "noreply@localhost";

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

    if (resolvedUser && (resolvedPass || resolvedAccessToken)) {
      const quotaInfo = await fetchImapQuota({
        host: resolvedSession?.imapHost,
        port: resolvedSession?.imapPort,
        secure: resolvedSession?.imapSecure,
        user: resolvedUser,
        pass: resolvedPass,
        accessToken: resolvedAccessToken,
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
      bcc: typeof bcc === "string" ? bcc : undefined,
      subject,
      text: typeof text === "string" ? text : "",
      html: typeof html === "string" ? html : undefined,
      confidentialExpiresAt:
        typeof confidentialExpiresAt === "string"
          ? confidentialExpiresAt
          : undefined,
      requestReadReceipt: Boolean(requestReadReceipt),
      attachments: Array.isArray(attachments) ? attachments : undefined,
      smtpHost: resolvedHost,
      smtpPort: resolvedPort,
      smtpUser: resolvedUser,
      smtpPass: resolvedPass,
      smtpAccessToken: resolvedAccessToken,
      smtpSecure: resolvedSecure,
      skipImapSentAppend:
        resolvedSession?.provider === "gmail-app" ||
        resolvedSession?.provider === "gmail-oauth",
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
