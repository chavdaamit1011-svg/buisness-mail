import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { isDatabaseConfigured, query } from "../config/db";
import {
  checkAndIncrementDailyLimit,
  checkAndIncrementHourlyLimit,
} from "../config/redis";
import { appendSentMessage } from "./imap.service";

export async function ensureSentTrackingTable() {
  if (!isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS sent_mail_tracking (
      tracking_id TEXT PRIMARY KEY,
      message_id TEXT,
      sender_email TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      edited_body TEXT,
      edited_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'sent',
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      delivered_at TIMESTAMPTZ,
      read_at TIMESTAMPTZ,
      read_count INTEGER NOT NULL DEFAULT 0
    );
  `).catch(() => null);
}

export interface MailAttachmentInput {
  filename: string;
  content: string; // base64
  contentType?: string;
}

export interface SendMailInput {
  from: string;
  replyTo?: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text: string;
  html?: string;
  confidentialExpiresAt?: string;
  requestReadReceipt?: boolean;
  attachments?: MailAttachmentInput[];
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpAccessToken?: string;
  smtpSecure?: boolean;
  skipImapSentAppend?: boolean;
  dsnId?: string;
  messageId?: string;
  groupMeta?: {
    id?: number;
    name: string;
    senderEmail?: string;
    memberCount?: number;
  };
}

export async function sendMailViaSmtp(input: SendMailInput) {
  const host = input.smtpHost || process.env.SMTP_HOST || "mail.kalpitevolution.in";
  const port = Number(input.smtpPort || process.env.SMTP_PORT || 587);
  const secure =
    input.smtpSecure ?? (process.env.SMTP_SECURE === "true" || port === 465);
  const user = input.smtpUser || process.env.SMTP_USER || "";
  const pass = input.smtpPass || process.env.SMTP_PASS || "";
  const accessToken = input.smtpAccessToken || "";

  const senderEmailOnly =
    input.from.match(/<([^>]+)>/)?.[1]?.trim() || input.from.trim();
  const warmup = await checkAndIncrementDailyLimit(senderEmailOnly);
  if (!warmup.allowed) {
    throw new Error(
      `Daily IP warm-up limit reached (${warmup.sentToday}/${warmup.limit}).`
    );
  }
  const hourly = await checkAndIncrementHourlyLimit(senderEmailOnly);
  if (!hourly.allowed) {
    throw new Error(
      `Hourly send limit reached (${hourly.sentThisHour}/${hourly.limit}/hr). Please wait before sending more emails.`
    );
  }

  const formattedAttachments = (input.attachments || []).map((att) => ({
    filename: att.filename,
    content: Buffer.from(att.content, "base64"),
    contentType: att.contentType || undefined,
  }));

  const extraHeaders: Record<string, string> = {};
  if (input.confidentialExpiresAt) {
    extraHeaders["X-OneBox-Confidential-Expires"] = input.confidentialExpiresAt;
  }
  if (input.requestReadReceipt && input.from) {
    extraHeaders["Disposition-Notification-To"] = input.from;
    extraHeaders["Return-Receipt-To"] = input.from;
  }
  if (input.groupMeta?.name) {
    extraHeaders["X-OneBox-Group-Name"] = input.groupMeta.name;
    if (input.groupMeta.id) {
      extraHeaders["X-OneBox-Group-Id"] = String(input.groupMeta.id);
    }
    if (input.groupMeta.senderEmail) {
      extraHeaders["X-OneBox-Group-Sender"] = input.groupMeta.senderEmail;
    }
    if (input.groupMeta.memberCount) {
      extraHeaders["X-OneBox-Group-Members-Count"] = String(
        input.groupMeta.memberCount
      );
    }
  }

  const confidentialFooter = input.confidentialExpiresAt
    ? `<div style="margin-top:16px;padding:10px 12px;border-radius:8px;background:#f3e8ff;color:#4a007e;font-size:12px;"><strong>Confidential Mode:</strong> Expires on ${new Date(
        input.confidentialExpiresAt
      ).toLocaleDateString()}. Forwarding, copying, printing, and downloading are discouraged.</div>`
    : "";

  const mailOptions = {
    from: input.from,
    replyTo: input.replyTo || input.from,
    to: input.to,
    cc: input.cc || undefined,
    bcc: input.bcc || undefined,
    subject: input.subject,
    date: new Date(),
    ...(input.messageId ? { messageId: input.messageId } : {}),
    ...(input.dsnId
      ? {
          dsn: {
            id: input.dsnId,
            ret: "HDRS" as const,
            notify: ["SUCCESS", "FAILURE", "DELAY"] as ("SUCCESS" | "FAILURE" | "DELAY")[],
            recipient: input.to,
          },
        }
      : {}),
    text: input.confidentialExpiresAt
      ? `${input.text}\n\n[Confidential Mode: Expires ${new Date(
          input.confidentialExpiresAt
        ).toLocaleDateString()}]`
      : input.text,
    html: input.html
      ? `${input.html}${confidentialFooter}`
      : confidentialFooter || undefined,
    headers: Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined,
    attachments: formattedAttachments,
  };

  const isInternalHost =
    host === "stalwart" || host === "127.0.0.1" || host === "localhost";
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(isInternalHost
      ? {
          tls: {
            rejectUnauthorized: false,
            servername: "mail.kalpitevolution.in",
          },
        }
      : {}),
    ...(user && accessToken
      ? { auth: { type: "OAuth2", user, accessToken } }
      : user && pass
      ? { auth: { user, pass } }
      : {}),
  });

  const info = await transporter.sendMail(mailOptions);

  // Best-effort append to IMAP Sent folder so Sent stays synced with Roundcube/Phone
  if (!input.skipImapSentAppend && user && (pass || accessToken)) {
    try {
      const composer = new MailComposer({
        ...mailOptions,
        messageId: info.messageId,
      });
      const rawMime = await composer.compile().build();
      await appendSentMessage({ user, pass, accessToken }, rawMime);
    } catch {
      // Non-fatal if Sent folder append fails
    }
  }

  if (isDatabaseConfigured()) {
    await query(
      `INSERT INTO mail_logs (sender, recipient, subject, message_id, status)
       VALUES ($1, $2, $3, $4, 'sent')`,
      [senderEmailOnly, input.to, input.subject, info.messageId]
    ).catch(() => {});
  }

  return {
    messageId: info.messageId,
    response: info.response,
    previewUrl: nodemailer.getTestMessageUrl(info) || null,
    accepted: info.accepted,
    rejected: info.rejected,
    relay: `${host}:${port}`,
    warmup,
  };
}
