import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  decryptMailSecret,
  encryptMailSecret,
  getSessionFromRequest,
} from "@/lib/services/auth.service";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

async function ensureScheduledTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS scheduled_emails (
      id SERIAL PRIMARY KEY,
      user_email VARCHAR(255) NOT NULL,
      recipient TEXT NOT NULL,
      cc TEXT,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      html TEXT,
      attachments JSONB,
      scheduled_at TIMESTAMPTZ NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      encrypted_pass TEXT,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function processDueScheduledEmails(
  userEmail: string,
  fallbackPass?: string
) {
  const due = await query<{
    id: number;
    recipient: string;
    cc: string | null;
    subject: string;
    body: string;
    html: string | null;
    attachments:
      | {
          filename: string;
          content: string;
          contentType: string;
        }[]
      | null;
    encrypted_pass: string | null;
  }>(
    `SELECT id, recipient, cc, subject, body, html, attachments, encrypted_pass
     FROM scheduled_emails
     WHERE user_email = $1 AND status = 'pending' AND scheduled_at <= NOW()
     ORDER BY scheduled_at ASC
     LIMIT 10`,
    [userEmail]
  );

  for (const row of due.rows) {
    const pass =
      (row.encrypted_pass ? decryptMailSecret(row.encrypted_pass) : "") ||
      fallbackPass ||
      "";
    try {
      await sendMailViaSmtp({
        from: userEmail,
        to: row.recipient,
        cc: row.cc || undefined,
        subject: row.subject,
        text: row.body,
        html: row.html || undefined,
        attachments: Array.isArray(row.attachments) ? row.attachments : undefined,
        smtpUser: userEmail,
        smtpPass: pass || undefined,
      });

      await query(
        `UPDATE scheduled_emails SET status = 'sent', encrypted_pass = NULL WHERE id = $1`,
        [row.id]
      );
    } catch (err) {
      await query(
        `UPDATE scheduled_emails SET status = 'failed', error_message = $1 WHERE id = $2`,
        [err instanceof Error ? err.message : "Failed to send", row.id]
      );
    }
  }
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session || !isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, scheduled: [] });
  }

  try {
    await ensureScheduledTable();
    await processDueScheduledEmails(session.email, session.password);

    const res = await query<{
      id: number;
      user_email: string;
      recipient: string;
      cc: string | null;
      subject: string;
      body: string;
      scheduled_at: string;
      status: string;
    }>(
      `SELECT id, user_email, recipient, cc, subject, body, scheduled_at, status
       FROM scheduled_emails
       WHERE user_email = $1 AND status = 'pending'
       ORDER BY scheduled_at ASC`,
      [session.email]
    );

    const scheduled = res.rows.map((r) => ({
      id: `sched-${r.id}`,
      senderName: r.user_email.split("@")[0] || "Me",
      senderEmail: r.user_email,
      recipientEmail: r.recipient,
      cc: r.cc ? r.cc.split(",").map((x) => x.trim()) : undefined,
      subject: r.subject || "(No subject)",
      snippet: r.body.slice(0, 110),
      body: r.body,
      timestamp: new Date(r.scheduled_at).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
      dateMs: new Date(r.scheduled_at).getTime(),
      folder: "scheduled" as const,
      category: "primary" as const,
      isRead: true,
      isStarred: false,
      isImportant: false,
      labels: [],
      scheduledAt: r.scheduled_at,
    }));

    return NextResponse.json({ ok: true, scheduled });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to load scheduled emails.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureScheduledTable();
    const body = await req.json();
    const to = String(body.to || "").trim();
    const subject = String(body.subject || "").trim() || "(No subject)";
    const text = String(body.body || "");
    const html = body.html ? String(body.html) : null;
    const cc = body.cc ? String(body.cc).trim() : null;
    const scheduledAt = String(body.scheduledAt || "");

    if (!to || !scheduledAt) {
      return NextResponse.json(
        { ok: false, error: "Recipient and scheduled time are required." },
        { status: 400 }
      );
    }

    const encryptedPass = session.password
      ? encryptMailSecret(session.password)
      : null;

    const inserted = await query<{
      id: number;
      scheduled_at: string;
    }>(
      `INSERT INTO scheduled_emails
       (user_email, recipient, cc, subject, body, html, attachments, scheduled_at, encrypted_pass)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9)
       RETURNING id, scheduled_at`,
      [
        session.email,
        to,
        cc,
        subject,
        text,
        html,
        Array.isArray(body.attachments) ? JSON.stringify(body.attachments) : null,
        scheduledAt,
        encryptedPass,
      ]
    );

    const row = inserted.rows[0];
    return NextResponse.json(
      {
        ok: true,
        scheduledEmail: {
          id: `sched-${row.id}`,
          senderName: session.email.split("@")[0] || "Me",
          senderEmail: session.email,
          recipientEmail: to,
          subject,
          snippet: text.slice(0, 110),
          body: text,
          timestamp: new Date(row.scheduled_at).toLocaleString("en-US", {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }),
          dateMs: new Date(row.scheduled_at).getTime(),
          folder: "scheduled",
          category: "primary",
          isRead: true,
          isStarred: false,
          isImportant: false,
          labels: [],
          scheduledAt: row.scheduled_at,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to schedule email.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
      { status: 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureScheduledTable();
    const { id } = await req.json();
    const numericId = Number(String(id || "").replace(/^sched-/, ""));
    if (!Number.isFinite(numericId)) {
      return NextResponse.json(
        { ok: false, error: "Valid scheduled id required." },
        { status: 400 }
      );
    }

    await query(
      `DELETE FROM scheduled_emails WHERE id = $1 AND user_email = $2`,
      [numericId, session.email]
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to cancel scheduled email.",
      },
      { status: 500 }
    );
  }
}
