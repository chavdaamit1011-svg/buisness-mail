import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";
import { ensureSentTrackingTable } from "@/lib/services/smtp.service";

const TRANSPARENT_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  const action = req.nextUrl.searchParams.get("action");

  // 1. Tracking pixel hit from recipient's email client
  if (id) {
    if (isDatabaseConfigured()) {
      await ensureSentTrackingTable();
      const viewerSession = getSessionFromRequest(req);
      const linkedTokens = readAccountTokensCookie(req);
      const viewerEmails = new Set(
        [
          viewerSession?.email?.toLowerCase(),
          ...Object.keys(linkedTokens).map((e) => e.trim().toLowerCase()),
        ].filter((e): e is string => Boolean(e))
      );

      let skipSelfOpen = false;
      if (viewerEmails.size > 0) {
        const rowRes = await query<{ sender_email: string; recipient_email: string }>(
          `SELECT LOWER(sender_email) AS sender_email, LOWER(recipient_email) AS recipient_email
           FROM sent_mail_tracking WHERE tracking_id = $1 LIMIT 1`,
          [id]
        ).catch(() => null);
        const row = rowRes?.rows[0];
        if (
          row &&
          viewerEmails.has(row.sender_email) &&
          !viewerEmails.has(row.recipient_email)
        ) {
          skipSelfOpen = true;
        }
      }

      if (!skipSelfOpen) {
        await query(
          `UPDATE sent_mail_tracking
           SET status = 'read',
               read_at = COALESCE(read_at, NOW()),
               read_count = read_count + 1
           WHERE tracking_id = $1`,
          [id]
        ).catch(() => null);
      }
    }
    return new NextResponse(TRANSPARENT_GIF, {
      status: 200,
      headers: {
        "Content-Type": "image/gif",
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    });
  }

  // 2. Authenticated status list for OneBox Sent folder
  if (action === "list") {
    const session = getSessionFromRequest(req);
    if (!session?.email) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ ok: true, items: [] });
    }
    await ensureSentTrackingTable();
    const linkedTokens = readAccountTokensCookie(req);
    const senderEmails = Array.from(
      new Set([
        session.email.toLowerCase(),
        ...Object.keys(linkedTokens).map((e) => e.trim().toLowerCase()),
      ])
    ).filter(Boolean);

    const res = await query<{
      tracking_id: string;
      message_id: string | null;
      recipient_email: string;
      subject: string;
      edited_body: string | null;
      edited_at: string | null;
      status: "sent" | "delivered" | "read";
      sent_at: string;
      delivered_at: string | null;
      read_at: string | null;
      read_count: number;
    }>(
      `SELECT tracking_id, message_id, recipient_email, subject,
              edited_body, edited_at, status, sent_at, delivered_at, read_at, read_count
       FROM sent_mail_tracking
       WHERE LOWER(sender_email) = ANY($1)
       ORDER BY sent_at DESC
       LIMIT 200`,
      [senderEmails]
    ).catch(() => null);

    return NextResponse.json({
      ok: true,
      items: (res?.rows || []).map((r) => ({
        trackingId: r.tracking_id,
        messageId: r.message_id,
        recipientEmail: r.recipient_email,
        subject: r.subject,
        editedBody: r.edited_body,
        editedAt: r.edited_at,
        status: r.status,
        sentAt: r.sent_at,
        deliveredAt: r.delivered_at,
        readAt: r.read_at,
        readCount: r.read_count,
      })),
    });
  }

  return NextResponse.json({ ok: false, error: "Missing tracking id" }, { status: 400 });
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));

  if (body?.action === "mark_read") {
    const senderEmail = String(body?.senderEmail || "")
      .replace(/^.*<([^>]+)>.*$/, "$1")
      .trim()
      .toLowerCase();
    const recipientEmail = String(body?.recipientEmail || session.email || "")
      .replace(/^.*<([^>]+)>.*$/, "$1")
      .trim()
      .toLowerCase();
    const subject = String(body?.subject || "").trim().toLowerCase();
    if (
      isDatabaseConfigured() &&
      senderEmail &&
      recipientEmail &&
      senderEmail !== recipientEmail
    ) {
      await ensureSentTrackingTable();
      await query(
        `UPDATE sent_mail_tracking
         SET status = 'read',
             read_at = COALESCE(read_at, NOW()),
             read_count = read_count + 1
         WHERE tracking_id = (
           SELECT tracking_id FROM sent_mail_tracking
           WHERE LOWER(sender_email) = $1
             AND LOWER(recipient_email) = $2
             AND ($3 = '' OR LOWER(TRIM(subject)) = $3)
           ORDER BY sent_at DESC
           LIMIT 1
         )`,
        [senderEmail, recipientEmail, subject]
      ).catch(() => null);
    }
    return NextResponse.json({ ok: true });
  }

  if (body?.action !== "edit") {
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  }

  const trackingId = String(body?.trackingId || body?.messageId || "").trim();
  const recipientEmail = String(body?.recipientEmail || "").trim();
  const subject = String(body?.subject || "").trim();
  const editedBody = String(body?.editedBody || "");

  if (!trackingId || !editedBody.trim()) {
    return NextResponse.json(
      { ok: false, error: "Message identifier and updated text are required." },
      { status: 400 }
    );
  }

  if (isDatabaseConfigured()) {
    await ensureSentTrackingTable();
    await query(
      `INSERT INTO sent_mail_tracking (tracking_id, message_id, sender_email, recipient_email, subject, edited_body, edited_at, status, delivered_at)
       VALUES ($1, $1, $2, $3, $4, $5, NOW(), 'delivered', NOW())
       ON CONFLICT (tracking_id) DO UPDATE
       SET edited_body = EXCLUDED.edited_body,
           edited_at = NOW()`,
      [trackingId, session.email.toLowerCase(), recipientEmail, subject, editedBody]
    ).catch(() => null);
  }

  return NextResponse.json({
    ok: true,
    trackingId,
    editedBody,
    editedAt: new Date().toISOString(),
  });
}
