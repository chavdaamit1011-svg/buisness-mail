import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { isDatabaseConfigured, query } from "../config/db";
import { checkAndIncrementDailyLimit } from "../config/redis";
import { appendSentMessage } from "./imap.service";

export interface MailAttachmentInput {
  filename: string;
  content: string; // base64
  contentType?: string;
}

export interface SendMailInput {
  from: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachmentInput[];
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpAccessToken?: string;
  smtpSecure?: boolean;
  skipImapSentAppend?: boolean;
}

export async function sendMailViaSmtp(input: SendMailInput) {
  const host = input.smtpHost || process.env.SMTP_HOST || "mail.kalpitevolution.in";
  const port = Number(input.smtpPort || process.env.SMTP_PORT || 587);
  const secure =
    input.smtpSecure ?? (process.env.SMTP_SECURE === "true" || port === 465);
  const user = input.smtpUser || process.env.SMTP_USER || "";
  const pass = input.smtpPass || process.env.SMTP_PASS || "";
  const accessToken = input.smtpAccessToken || "";

  const warmup = await checkAndIncrementDailyLimit(input.from);
  if (!warmup.allowed) {
    throw new Error(
      `Daily IP warm-up limit reached (${warmup.sentToday}/${warmup.limit}).`
    );
  }

  const formattedAttachments = (input.attachments || []).map((att) => ({
    filename: att.filename,
    content: Buffer.from(att.content, "base64"),
    contentType: att.contentType || undefined,
  }));

  const mailOptions = {
    from: input.from,
    to: input.to,
    cc: input.cc || undefined,
    subject: input.subject,
    text: input.text,
    html: input.html || undefined,
    attachments: formattedAttachments,
  };

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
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
      [input.from, input.to, input.subject, info.messageId]
    ).catch(() => {});
  }

  return {
    messageId: info.messageId,
    previewUrl: nodemailer.getTestMessageUrl(info) || null,
    accepted: info.accepted,
    rejected: info.rejected,
    relay: `${host}:${port}`,
    warmup,
  };
}
