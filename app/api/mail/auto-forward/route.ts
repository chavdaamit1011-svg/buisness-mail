import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

async function ensureAutoForwardTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS auto_forwarded_messages (
      user_email VARCHAR(255) NOT NULL,
      message_id VARCHAR(255) NOT NULL,
      forward_to VARCHAR(255) NOT NULL,
      forwarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_email, message_id, forward_to)
    )
  `);
}

interface ForwardCandidate {
  id: string;
  senderName?: string;
  senderEmail: string;
  subject?: string;
  body?: string;
  snippet?: string;
  timestamp?: string;
  dateMs?: number;
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, forwardedIds: [] });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const candidates: ForwardCandidate[] = Array.isArray(body?.messages)
      ? body.messages
      : [];
    if (candidates.length === 0) {
      return NextResponse.json({ ok: true, forwardedIds: [] });
    }

    const userEmail = session.email.toLowerCase();
    const prefRes = await query<{ extra_json: Record<string, unknown> | null }>(
      `SELECT extra_json FROM user_preferences WHERE LOWER(user_email) = $1 LIMIT 1`,
      [userEmail]
    );
    const extra = prefRes.rows[0]?.extra_json;
    const forwarding = (extra?.autoForwarding ?? null) as {
      enabled?: boolean;
      forwardTo?: string;
      keepCopy?: boolean;
    } | null;

    if (!forwarding?.enabled) {
      return NextResponse.json({ ok: true, forwardedIds: [] });
    }

    const forwardTo = (forwarding.forwardTo || "").trim().toLowerCase();
    if (!forwardTo || !forwardTo.includes("@") || forwardTo === userEmail) {
      return NextResponse.json({ ok: true, forwardedIds: [] });
    }

    const keepCopy = forwarding.keepCopy !== false;
    await ensureAutoForwardTable();
    const resolved = await resolveSessionMailCreds(session);
    const now = Date.now();
    const forwardedIds: string[] = [];

    const eligible = candidates
      .map((item) => ({
        ...item,
        msgId: (item.id || "").trim(),
        sender: (item.senderEmail || "").trim().toLowerCase(),
      }))
      .filter(
        (item) =>
          item.msgId &&
          item.sender &&
          item.sender !== forwardTo &&
          (!item.dateMs || now - item.dateMs <= 86400_000)
      );

    const uniqueMsgIds = Array.from(new Set(eligible.map((e) => e.msgId)));
    if (uniqueMsgIds.length === 0) {
      return NextResponse.json({ ok: true, forwardedIds: [], keepCopy, forwardTo });
    }

    const existingRes = await query<{ message_id: string }>(
      `SELECT message_id
       FROM auto_forwarded_messages
       WHERE user_email = $1 AND forward_to = $2 AND message_id = ANY($3)`,
      [userEmail, forwardTo, uniqueMsgIds]
    );
    const alreadyForwarded = new Set(existingRes.rows.map((r) => r.message_id));

    for (const item of eligible) {
      const msgId = item.msgId;
      if (alreadyForwarded.has(msgId)) continue;
      alreadyForwarded.add(msgId);

      const origSubject = (item.subject || "(No subject)").trim();
      const fwdSubject = /^fwd:/i.test(origSubject)
        ? origSubject
        : `Fwd: ${origSubject}`;
      const senderLabel = item.senderName
        ? `${item.senderName} <${item.senderEmail}>`
        : item.senderEmail;
      const dateStr = item.timestamp || new Date().toUTCString();
      const contentText = (item.body || item.snippet || "").trim();

      const textBody = [
        "---------- Forwarded message ---------",
        `From: ${senderLabel}`,
        `Date: ${dateStr}`,
        `Subject: ${origSubject}`,
        `To: ${session.email}`,
        "",
        contentText,
      ].join("\n");

      await sendMailViaSmtp({
        from: session.email,
        replyTo: item.senderEmail,
        to: forwardTo,
        subject: fwdSubject,
        text: textBody,
        smtpHost: resolved.smtpHost,
        smtpPort: resolved.smtpPort,
        smtpSecure: resolved.smtpSecure,
        smtpUser: resolved.user,
        smtpPass: resolved.pass,
        smtpAccessToken: resolved.accessToken,
        skipImapSentAppend: true,
      });

      await query(
        `INSERT INTO auto_forwarded_messages (user_email, message_id, forward_to, forwarded_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_email, message_id, forward_to) DO NOTHING`,
        [userEmail, msgId, forwardTo]
      );
      forwardedIds.push(msgId);
    }

    return NextResponse.json({
      ok: true,
      forwardedIds,
      keepCopy,
      forwardTo,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to process auto-forwarding.",
      },
      { status: 500 }
    );
  }
}
