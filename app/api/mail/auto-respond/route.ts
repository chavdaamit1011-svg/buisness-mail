import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

const AUTOMATED_SENDER_RE =
  /^(noreply|no-reply|donotreply|do-not-reply|mailer-daemon|postmaster|bounce|notifications?|alerts?)@/i;

async function ensureVacationTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS vacation_replies_sent (
      user_email VARCHAR(255) NOT NULL,
      sender_email VARCHAR(255) NOT NULL,
      replied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_email, sender_email)
    )
  `);
}

interface IncomingCandidate {
  id: string;
  senderEmail: string;
  subject?: string;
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
    return NextResponse.json({ ok: true, repliedTo: [] });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const candidates: IncomingCandidate[] = Array.isArray(body?.messages)
      ? body.messages
      : [];
    if (candidates.length === 0) {
      return NextResponse.json({ ok: true, repliedTo: [] });
    }

    const userEmail = session.email.toLowerCase();
    const prefRes = await query<{ extra_json: Record<string, unknown> | null }>(
      `SELECT extra_json FROM user_preferences WHERE LOWER(user_email) = $1 LIMIT 1`,
      [userEmail]
    );
    const extra = prefRes.rows[0]?.extra_json;
    const vacation = (extra?.vacationResponder ?? null) as {
      enabled?: boolean;
      subject?: string;
      message?: string;
      startDate?: string;
      endDate?: string;
    } | null;

    if (!vacation?.enabled) {
      return NextResponse.json({ ok: true, repliedTo: [] });
    }

    const replyMessage = (vacation.message || "").trim();
    const replySubject = (vacation.subject || "Out of Office").trim();
    if (!replyMessage) {
      return NextResponse.json({ ok: true, repliedTo: [] });
    }

    const now = Date.now();
    if (vacation.startDate) {
      const startMs = Date.parse(vacation.startDate);
      if (!Number.isNaN(startMs) && now < startMs) {
        return NextResponse.json({ ok: true, repliedTo: [] });
      }
    }
    if (vacation.endDate) {
      const endMs = Date.parse(vacation.endDate) + 86400_000;
      if (!Number.isNaN(endMs) && now > endMs) {
        return NextResponse.json({ ok: true, repliedTo: [] });
      }
    }

    await ensureVacationTable();
    const resolved = await resolveSessionMailCreds(session);
    const repliedTo: string[] = [];

    const eligible = candidates
      .map((item) => ({
        ...item,
        sender: (item.senderEmail || "").trim().toLowerCase(),
      }))
      .filter(
        (item) =>
          item.sender &&
          item.sender.includes("@") &&
          item.sender !== userEmail &&
          !AUTOMATED_SENDER_RE.test(item.sender) &&
          !item.sender.endsWith(".amazonses.com") &&
          (!item.dateMs || now - item.dateMs <= 86400_000)
      );

    const uniqueSenders = Array.from(new Set(eligible.map((e) => e.sender)));
    if (uniqueSenders.length === 0) {
      return NextResponse.json({ ok: true, repliedTo: [] });
    }

    const recentRes = await query<{ sender_email: string }>(
      `SELECT sender_email
       FROM vacation_replies_sent
       WHERE user_email = $1
         AND sender_email = ANY($2)
         AND replied_at > NOW() - INTERVAL '7 days'`,
      [userEmail, uniqueSenders]
    );
    const recentlyReplied = new Set(
      recentRes.rows.map((r) => r.sender_email.toLowerCase())
    );
    const seenSenders = new Set<string>();

    for (const item of eligible) {
      const sender = item.sender;
      if (seenSenders.has(sender) || recentlyReplied.has(sender)) continue;
      seenSenders.add(sender);

      const origSubject = (item.subject || "").trim();
      const finalSubject = origSubject
        ? `${replySubject}: ${origSubject}`
        : replySubject;

      await sendMailViaSmtp({
        from: session.email,
        to: sender,
        subject: finalSubject,
        text: replyMessage,
        smtpHost: resolved.smtpHost,
        smtpPort: resolved.smtpPort,
        smtpSecure: resolved.smtpSecure,
        smtpUser: resolved.user,
        smtpPass: resolved.pass,
        smtpAccessToken: resolved.accessToken,
        skipImapSentAppend: true,
      });

      await query(
        `INSERT INTO vacation_replies_sent (user_email, sender_email, replied_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (user_email, sender_email) DO UPDATE SET replied_at = NOW()`,
        [userEmail, sender]
      );
      repliedTo.push(sender);
    }

    return NextResponse.json({ ok: true, repliedTo });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to process vacation auto-responder.",
      },
      { status: 500 }
    );
  }
}
