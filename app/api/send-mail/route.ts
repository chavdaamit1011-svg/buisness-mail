import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { validateAttachmentUpload } from "@/lib/validation/upload-safety";
import {
  assertEmailList,
  assertPort,
  assertString,
  parseJsonObject,
  validationError,
} from "@/lib/validation/schemas";
import { requireApiSession } from "@/lib/services/api-key.service";
import {
  decryptMailSecret,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import {
  getPublicOrigin,
  resolveSessionMailCreds,
} from "@/lib/services/google-oauth.service";
import { fetchImapQuota } from "@/lib/services/imap.service";
import {
  ensureSentTrackingTable,
  sendMailViaSmtp,
} from "@/lib/services/smtp.service";
import {
  ensureTrackingTables,
  generateTrackingToken,
  isSafeHttpUrl,
  recordTrackingEvent,
} from "@/lib/services/tracking.service";

export async function POST(req: NextRequest) {
  try {
    const limitRes = await enforceRateLimit(req, "api", "send-mail");
    if (limitRes) return limitRes;

    const auth = await requireApiSession(req, "mail_send");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const parsedBody = await parseJsonObject(req);
    if (!parsedBody.ok) return parsedBody.response;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body = parsedBody.data as Record<string, any>;

    let validatedTo: string;
    let validatedCc: string | undefined;
    let validatedBcc: string | undefined;
    let validatedSubject: string;
    let validatedSmtpHost: string | undefined;
    let validatedSmtpPort: number | undefined;
    try {
      validatedTo = assertEmailList(body.to, "to") || "";
      if (!validatedTo) return validationError("Valid recipient email address is required.");
      validatedCc = assertEmailList(body.cc, "cc");
      validatedBcc = assertEmailList(body.bcc, "bcc");
      validatedSubject =
        assertString(body.subject, "subject", {
          min: 1,
          max: 998,
          allowNewlines: false,
          required: true,
        }) || "";
      validatedSmtpHost =
        assertString(body.smtpHost, "smtpHost", { max: 253 }) || undefined;
      validatedSmtpPort = assertPort(body.smtpPort, "smtpPort");
    } catch (err) {
      return validationError(
        err instanceof Error ? err.message : "Invalid email payload."
      );
    }

    const {
      from,
      text,
      html,
      confidentialExpiresAt,
      groupMeta,
      requestReadReceipt,
      trackingEnabled: rawTrackingEnabled,
      attachments,
      smtpUser,
      smtpPass,
      smtpSecure,
    } = body ?? {};
    const to = validatedTo;
    const cc = validatedCc;
    const bcc = validatedBcc;
    const subject = validatedSubject;
    const smtpHost = validatedSmtpHost;
    const smtpPort = validatedSmtpPort;

    const requestedFromEmail =
      typeof from === "string"
        ? (from.match(/<([^>]+)>/)?.[1] || from).trim().toLowerCase()
        : "";
    let targetSession = session;
    if (
      session &&
      requestedFromEmail &&
      requestedFromEmail.includes("@") &&
      requestedFromEmail !== session.email.toLowerCase()
    ) {
      const tokens = readAccountTokensCookie(req);
      const tok = tokens[requestedFromEmail];
      if (!tok) {
        return NextResponse.json(
          {
            ok: false,
            error: `Account ${requestedFromEmail} is not signed in. Please sign in again.`,
          },
          { status: 403 }
        );
      }
      try {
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
      } catch {
        return NextResponse.json(
          {
            ok: false,
            error: `Session for ${requestedFromEmail} expired. Please sign in again.`,
          },
          { status: 401 }
        );
      }
    }

    const resolvedSession = targetSession
      ? await resolveSessionMailCreds(targetSession)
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
    const validatedAttachments: {
      filename: string;
      content: string;
      contentType: string;
    }[] = [];
    let attachmentBytes = 0;
    if (Array.isArray(attachments)) {
      if (attachments.length > 20) {
        return validationError("Maximum 20 attachments allowed per email.");
      }
      for (const att of attachments) {
        const check = validateAttachmentUpload({
          filename: att?.filename,
          content: att?.content,
          contentType: att?.contentType,
        });
        if (!check.ok) {
          return validationError(check.error);
        }
        attachmentBytes += check.bytes;
        validatedAttachments.push({
          filename: check.filename,
          content: check.content,
          contentType: check.contentType,
        });
      }
    }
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

    const trackingEnabled = rawTrackingEnabled !== false;
    const trackingId = crypto.randomUUID();
    const internalMessageId = crypto.randomUUID();
    const { tokenHash } = generateTrackingToken();
    const senderDomain = resolvedFrom.split("@")[1] || "onebox.local";
    const rfcMessageId = `<${internalMessageId}@${senderDomain}>`;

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
    const trackingPixel =
      trackingEnabled && trackingOrigin
        ? `<img src="${trackingOrigin}/api/mail/track?id=${encodeURIComponent(
            trackingId
          )}" width="1" height="1" alt="" style="border:0;outline:none;text-decoration:none;display:block;width:1px;height:1px;" />`
        : "";

    const linkRowsToInsert: {
      linkId: string;
      tokenHash: string;
      originalUrl: string;
    }[] = [];

    let rawHtml = typeof html === "string" ? html.trim() : "";
    if (trackingEnabled && trackingOrigin && rawHtml) {
      rawHtml = rawHtml.replace(
        /<a\b([^>]*?)\bhref=(["'])(https?:\/\/[^"']+)\2([^>]*)>/gi,
        (fullMatch, before, quote, hrefUrl, after) => {
          if (
            hrefUrl.includes("/api/mail/click") ||
            hrefUrl.includes("/api/mail/track") ||
            !isSafeHttpUrl(hrefUrl)
          ) {
            return fullMatch;
          }
          const { token, tokenHash: linkHash } = generateTrackingToken();
          linkRowsToInsert.push({
            linkId: crypto.randomUUID(),
            tokenHash: linkHash,
            originalUrl: hrefUrl,
          });
          const trackedHref = `${trackingOrigin}/api/mail/click?t=${encodeURIComponent(token)}`;
          return `<a${before}href=${quote}${trackedHref}${quote}${after}>`;
        }
      );
    }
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
      attachments: validatedAttachments.length > 0 ? validatedAttachments : undefined,
      smtpHost: resolvedHost,
      smtpPort: resolvedPort,
      smtpUser: resolvedUser,
      smtpPass: resolvedPass,
      smtpAccessToken: resolvedAccessToken,
      smtpSecure: resolvedSecure,
      skipImapSentAppend:
        resolvedSession?.provider === "gmail-app" ||
        resolvedSession?.provider === "gmail-oauth",
      dsnId: trackingId,
      messageId: rfcMessageId,
      groupMeta:
        groupMeta &&
        typeof groupMeta === "object" &&
        typeof groupMeta.name === "string" &&
        groupMeta.name.trim()
          ? {
              id:
                typeof groupMeta.id === "number" && Number.isFinite(groupMeta.id)
                  ? groupMeta.id
                  : undefined,
              name: groupMeta.name.replace(/[\r\n]+/g, " ").trim().slice(0, 120),
              senderEmail: resolvedFrom,
              memberCount:
                typeof groupMeta.memberCount === "number" &&
                Number.isFinite(groupMeta.memberCount)
                  ? groupMeta.memberCount
                  : undefined,
            }
          : undefined,
    });

    const isAccepted = Array.isArray(result.accepted) && result.accepted.length > 0;
    const isRejected = Array.isArray(result.rejected) && result.rejected.length > 0;
    const deliveryStatus: "sent" | "delivered" | "bounced" = isAccepted
      ? "delivered"
      : isRejected
      ? "bounced"
      : "sent";
    const nowIso = new Date().toISOString();

    if (isDatabaseConfigured()) {
      await ensureSentTrackingTable();
      await ensureTrackingTables();
      await query(
        `INSERT INTO sent_mail_tracking
           (tracking_id, internal_message_id, token_hash, message_id, sender_email, recipient_email, subject, status, smtp_response, tracking_enabled, sent_at, delivered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), $11)`,
        [
          trackingId,
          internalMessageId,
          tokenHash,
          result.messageId || rfcMessageId,
          resolvedFrom.toLowerCase(),
          to.toLowerCase(),
          subject,
          deliveryStatus,
          result.response || null,
          trackingEnabled,
          isAccepted ? nowIso : null,
        ]
      ).catch(() => null);

      for (const linkRow of linkRowsToInsert) {
        await query(
          `INSERT INTO email_link_tracking (link_id, tracking_id, token_hash, recipient_email, original_url)
           VALUES ($1, $2, $3, $4, $5)`,
          [linkRow.linkId, trackingId, linkRow.tokenHash, to.toLowerCase(), linkRow.originalUrl]
        ).catch(() => null);
      }

      await recordTrackingEvent({
        trackingId,
        senderEmail: resolvedFrom.toLowerCase(),
        messageId: result.messageId || rfcMessageId,
        recipientEmail: to.toLowerCase(),
        eventType: deliveryStatus,
        source: "smtp",
        classification: "system",
        metadata: {
          smtpResponse: result.response || "",
          accepted: result.accepted || [],
          rejected: result.rejected || [],
        },
      });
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
    console.error("[send-mail:POST]", err);
    return NextResponse.json(
      {
        ok: false,
        error: "Failed to dispatch email. Please verify recipient and mail server settings.",
      },
      { status: 502 }
    );
  }
}
