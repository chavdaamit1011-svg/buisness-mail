import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { fetchImapInbox } from "@/lib/services/imap.service";

export interface AdminReportItem {
  id: string;
  source: "imap-spam" | "imap-bounce" | "db-log";
  uid?: number;
  folder?: string;
  type: "spam" | "bounce" | "failed" | "sent";
  sender: string;
  recipient: string;
  subject: string;
  snippet: string;
  timestamp: string;
}

export async function GET(req: NextRequest) {
  const reports: AdminReportItem[] = [];
  let spamCount = 0;
  let bounceCount = 0;
  let sentCount = 0;

  // 1. Live IMAP Spam & Bounce Reports (for signed-in session)
  const session = getSessionFromRequest(req);
  if (session?.password) {
    try {
      const [spamMsgs, inboxMsgs] = await Promise.all([
        fetchImapInbox(
          { user: session.email, pass: session.password },
          "spam",
          25
        ),
        fetchImapInbox(
          { user: session.email, pass: session.password },
          "inbox",
          25
        ),
      ]);

      for (const m of spamMsgs) {
        spamCount += 1;
        reports.push({
          id: `spam-${m.uid}`,
          source: "imap-spam",
          uid: m.uid,
          folder: "spam",
          type: "spam",
          sender: m.from,
          recipient: m.to || session.email,
          subject: m.subject,
          snippet: m.snippet,
          timestamp: m.date,
        });
      }

      for (const m of inboxMsgs) {
        const isBounce =
          /mailer-daemon|postmaster/i.test(m.from) ||
          /delivery status notification|failed to deliver/i.test(m.subject);
        if (isBounce) {
          bounceCount += 1;
          reports.push({
            id: `bounce-${m.uid}`,
            source: "imap-bounce",
            uid: m.uid,
            folder: "inbox",
            type: "bounce",
            sender: m.from,
            recipient: m.to || session.email,
            subject: m.subject,
            snippet: m.snippet,
            timestamp: m.date,
          });
        }
      }
    } catch {
      // Non-fatal: continue with DB logs
    }
  }

  // 2. PostgreSQL mail_logs (if configured)
  if (isDatabaseConfigured()) {
    try {
      const res = await query<{
        id: number;
        sender: string;
        recipient: string;
        subject: string | null;
        status: string;
        error_message: string | null;
        created_at: string;
      }>(
        `SELECT id, sender, recipient, subject, status, error_message, created_at
         FROM mail_logs
         ORDER BY created_at DESC
         LIMIT 30`
      );

      for (const row of res.rows) {
        const lowerStatus = (row.status || "").toLowerCase();
        const type: AdminReportItem["type"] =
          lowerStatus === "bounced"
            ? "bounce"
            : lowerStatus === "failed"
            ? "failed"
            : "sent";

        if (type === "bounce" || type === "failed") bounceCount += 1;
        else sentCount += 1;

        reports.push({
          id: `log-${row.id}`,
          source: "db-log",
          type,
          sender: row.sender,
          recipient: row.recipient,
          subject: row.subject || "(No subject)",
          snippet: row.error_message || `Status: ${row.status}`,
          timestamp: row.created_at,
        });
      }
    } catch {
      // Ignore if mail_logs table is empty or unavailable
    }
  }

  return NextResponse.json({
    ok: true,
    authenticated: Boolean(session?.password),
    account: session?.email || null,
    summary: { spamCount, bounceCount, sentCount },
    reports,
  });
}
