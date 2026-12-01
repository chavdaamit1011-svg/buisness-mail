import nodemailer from "nodemailer";
import { isDatabaseConfigured, query } from "../config/db";
import { checkAndIncrementDailyLimit } from "../config/redis";

export interface SendMailInput {
  from: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  html?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpSecure?: boolean;
}

export async function sendMailViaSmtp(input: SendMailInput) {
  const host = input.smtpHost || process.env.SMTP_HOST || "localhost";
  const port = Number(input.smtpPort || process.env.SMTP_PORT || 1025);
  const secure =
    input.smtpSecure ?? (process.env.SMTP_SECURE === "true" || port === 465);
  const user = input.smtpUser || process.env.SMTP_USER || "";
  const pass = input.smtpPass || process.env.SMTP_PASS || "";

  const warmup = await checkAndIncrementDailyLimit(input.from);
  if (!warmup.allowed) {
    throw new Error(
      `Daily IP warm-up limit reached (${warmup.sentToday}/${warmup.limit}).`
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  const info = await transporter.sendMail({
    from: input.from,
    to: input.to,
    cc: input.cc || undefined,
    subject: input.subject,
    text: input.text,
    html: input.html || undefined,
  });

  if (isDatabaseConfigured()) {
    await query(
      `INSERT INTO mail_logs (sender, recipient, subject, message_id, status)
       VALUES ($1, $2, $3, $4, 'sent')`,
      [input.from, input.to, input.subject, info.messageId]
    ).catch(() => {
      // Non-fatal if mail_logs table is not yet migrated
    });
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
