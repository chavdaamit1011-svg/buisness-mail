import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  getPublicOrigin,
  resolveSessionMailCreds,
} from "@/lib/services/google-oauth.service";
import { fetchImapQuota } from "@/lib/services/imap.service";
import {
  ensureSentTrackingTable,
  sendMailViaSmtp,
} from "@/lib/services/smtp.service";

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
    let dbDisplayName: string | null = null;
    if (isDatabaseConfigured() && resolvedUser) {
      const qRes = await query<{ quota_mb: number; display_name: string | null }>(
        `SELECT quota_mb, display_name FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [resolvedUser.toLowerCase()]
      ).catch(() => null);
      if (qRes?.rows[0]?.quota_mb) {
        dbQuotaMb = qRes.rows[0].quota_mb;
      }
      if (qRes?.rows[0]?.display_name) {
        dbDisplayName = qRes.rows[0].display_name;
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

    const trackingId = crypto.randomUUID();
    const requestOrigin = getPublicOrigin(req);
    const configuredOrigin = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
    const isPublicHttps = (origin: string) =>
      /^https:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\]|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(
        origin
      );
    const trackingOrigin = isPublicHttps(requestOrigin)
      ? requestOrigin
      : isPublicHttps(configuredOrigin)
      ? configuredOrigin
      : "";
    const trackingPixel = trackingOrigin
      ? `<img src="${trackingOrigin}/api/mail/track?id=${encodeURIComponent(
          trackingId
        )}" width="1" height="1" alt="" style="border:0;outline:none;text-decoration:none;display:block;width:1px;height:1px;" />`
      : "";

    const rawHtml = typeof html === "string" ? html.trim() : "";
    const plainText =
      typeof text === "string" && text.trim()
        ? text
        : rawHtml
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    const escapedPlain = plainText
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const innerHtml = rawHtml
      ? `${rawHtml}${trackingPixel}`
      : `<div style="white-space:pre-wrap;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;line-height:1.55;color:#181c1a;">${escapedPlain}</div>${trackingPixel}`;
    const trackedHtml = /<html[\s>]/i.test(innerHtml)
      ? innerHtml
      : `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;color:#181c1a;">${innerHtml}</body></html>`;

    const senderDisplayName = (dbDisplayName || session?.displayName || "").trim();
    const formattedFrom =
      senderDisplayName && !resolvedFrom.includes("<")
        ? `"${senderDisplayName.replace(/"/g, "")}" <${resolvedFrom}>`
        : resolvedFrom;

    const result = await sendMailViaSmtp({
      from: formattedFrom,
      replyTo: resolvedFrom,
      to,
      cc,
      bcc: typeof bcc === "string" ? bcc : undefined,
      subject,
      text: plainText,
      html: trackedHtml,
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

    const deliveryStatus: "sent" | "delivered" =
      Array.isArray(result.accepted) && result.accepted.length > 0
        ? "delivered"
        : "sent";
    const nowIso = new Date().toISOString();

    if (isDatabaseConfigured()) {
      await ensureSentTrackingTable();
      await query(
        `INSERT INTO sent_mail_tracking (tracking_id, message_id, sender_email, recipient_email, subject, status, sent_at, delivered_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)`,
        [
          trackingId,
          result.messageId || null,
          resolvedFrom.toLowerCase(),
          to.toLowerCase(),
          subject,
          deliveryStatus,
          deliveryStatus === "delivered" ? nowIso : null,
        ]
      ).catch(() => null);
    }

    return NextResponse.json({
      ok: true,
      ...result,
      trackingId,
      deliveryStatus,
      sentAt: nowIso,
      deliveredAt: deliveryStatus === "delivered" ? nowIso : undefined,
    });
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
