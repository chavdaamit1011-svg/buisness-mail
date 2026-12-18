import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";
import {
  classifyUserAgent,
  ensureTrackingTables,
  recordTrackingEvent,
  trackingEventBus,
} from "@/lib/services/tracking.service";

const TRANSPARENT_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  const action = req.nextUrl.searchParams.get("action");

  // 1. Detailed timeline events for a single tracked email
  if (action === "events" && id) {
    const session = getSessionFromRequest(req);
    if (!session?.email) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ ok: true, events: [], reports: [] });
    }
    await ensureTrackingTables();
    const linkedTokens = readAccountTokensCookie(req);
    const senderEmails = Array.from(
      new Set([
        session.email.toLowerCase(),
        ...Object.keys(linkedTokens).map((e) => e.trim().toLowerCase()),
      ])
    ).filter(Boolean);

    const ownerCheck = await query<{ tracking_id: string }>(
      `SELECT tracking_id FROM sent_mail_tracking
       WHERE tracking_id = $1 AND LOWER(sender_email) = ANY($2) LIMIT 1`,
      [id, senderEmails]
    ).catch(() => null);
    if (!ownerCheck?.rows[0]) {
      return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    }

    const [eventsRes, reportsRes] = await Promise.all([
      query<{
        event_id: string;
        tracking_id: string;
        event_type: string;
        source: string;
        classification: string;
        occurred_at: string;
        received_at: string;
        metadata: Record<string, unknown>;
      }>(
        `SELECT event_id, tracking_id, event_type, source, classification, occurred_at, received_at, metadata
         FROM email_tracking_events
         WHERE tracking_id = $1
         ORDER BY occurred_at ASC`,
        [id]
      ).catch(() => null),
      query<{
        id: number;
        report_type: string;
        action: string | null;
        enhanced_status: string | null;
        diagnostic_code: string | null;
        remote_mta: string | null;
        received_at: string;
      }>(
        `SELECT id, report_type, action, enhanced_status, diagnostic_code, remote_mta, received_at
         FROM email_delivery_reports
         WHERE tracking_id = $1
         ORDER BY received_at ASC`,
        [id]
      ).catch(() => null),
    ]);

    return NextResponse.json({
      ok: true,
      events: (eventsRes?.rows || []).map((e) => ({
        eventId: e.event_id,
        trackingId: e.tracking_id,
        eventType: e.event_type,
        source: e.source,
        classification: e.classification,
        occurredAt: e.occurred_at,
        receivedAt: e.received_at,
        metadata: e.metadata || {},
      })),
      reports: reportsRes?.rows || [],
    });
  }

  // 2. Tracking pixel hit from recipient's email client
  if (id && !action) {
    if (isDatabaseConfigured()) {
      await ensureTrackingTables();
      const rowRes = await query<{
        sender_email: string;
        recipient_email: string;
        message_id: string | null;
      }>(
        `SELECT LOWER(sender_email) AS sender_email, LOWER(recipient_email) AS recipient_email, message_id
         FROM sent_mail_tracking WHERE tracking_id = $1 LIMIT 1`,
        [id]
      ).catch(() => null);
      const row = rowRes?.rows[0];

      if (row) {
        const viewerSession = getSessionFromRequest(req);
        const linkedTokens = readAccountTokensCookie(req);
        const viewerEmails = new Set(
          [
            viewerSession?.email?.toLowerCase(),
            ...Object.keys(linkedTokens).map((e) => e.trim().toLowerCase()),
          ].filter((e): e is string => Boolean(e))
        );

        const isSenderSelfOpen =
          viewerEmails.size > 0 &&
          viewerEmails.has(row.sender_email) &&
          !viewerEmails.has(row.recipient_email);

        if (!isSenderSelfOpen) {
          const ua = req.headers.get("user-agent") || "";
          const classification = classifyUserAgent(ua);
          await recordTrackingEvent({
            trackingId: id,
            senderEmail: row.sender_email,
            messageId: row.message_id,
            recipientEmail: row.recipient_email,
            eventType: "opened",
            source: "pixel",
            classification,
            metadata: {
              userAgent: ua.slice(0, 180),
            },
          });
        }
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

  // 3. Authenticated status list for OneBox Sent folder
  if (action === "list") {
    const session = getSessionFromRequest(req);
    if (!session?.email) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ ok: true, items: [] });
    }
    await ensureTrackingTables();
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
      status: string;
      sent_at: string;
      delivered_at: string | null;
      read_at: string | null;
      read_count: number;
      last_opened_at: string | null;
      open_classification: string | null;
      click_count: number;
      first_clicked_at: string | null;
      last_clicked_at: string | null;
      mdn_received_at: string | null;
      bounce_reason: string | null;
      smtp_response: string | null;
    }>(
      `SELECT tracking_id, message_id, recipient_email, subject,
              edited_body, edited_at, status, sent_at, delivered_at, read_at, read_count,
              last_opened_at, open_classification, click_count, first_clicked_at, last_clicked_at,
              mdn_received_at, bounce_reason, smtp_response
       FROM sent_mail_tracking
       WHERE LOWER(sender_email) = ANY($1)
       ORDER BY sent_at DESC
       LIMIT 200`,
      [senderEmails]
    ).catch(() => null);

    const receivedEditsRes = await query<{
      tracking_id: string;
      message_id: string | null;
      sender_email: string;
      recipient_email: string;
      subject: string;
      edited_body: string;
      edited_at: string;
      sent_at: string;
    }>(
      `SELECT tracking_id, message_id, sender_email, recipient_email, subject,
              edited_body, edited_at, sent_at
       FROM sent_mail_tracking
       WHERE LOWER(recipient_email) = ANY($1)
         AND edited_body IS NOT NULL
       ORDER BY edited_at DESC
       LIMIT 100`,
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
        openedAt: r.read_at,
        lastOpenedAt: r.last_opened_at,
        openCount: r.read_count,
        openClassification: r.open_classification,
        clickCount: r.click_count || 0,
        firstClickedAt: r.first_clicked_at,
        lastClickedAt: r.last_clicked_at,
        mdnReceivedAt: r.mdn_received_at,
        bounceReason: r.bounce_reason,
        smtpResponse: r.smtp_response,
      })),
      receivedEdits: (receivedEditsRes?.rows || []).map((r) => ({
        trackingId: r.tracking_id,
        messageId: r.message_id,
        senderEmail: r.sender_email,
        recipientEmail: r.recipient_email,
        subject: r.subject,
        editedBody: r.edited_body,
        editedAt: r.edited_at,
        sentAt: r.sent_at,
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
      await ensureTrackingTables();
      const rowRes = await query<{ tracking_id: string; message_id: string | null }>(
        `SELECT tracking_id, message_id FROM sent_mail_tracking
         WHERE LOWER(sender_email) = $1
           AND LOWER(recipient_email) = $2
           AND ($3 = '' OR LOWER(TRIM(subject)) = $3)
         ORDER BY sent_at DESC
         LIMIT 1`,
        [senderEmail, recipientEmail, subject]
      ).catch(() => null);
      const row = rowRes?.rows[0];
      if (row) {
        await recordTrackingEvent({
          trackingId: row.tracking_id,
          senderEmail,
          messageId: row.message_id,
          recipientEmail,
          eventType: "read_receipt",
          source: "onebox",
          classification: "human_unverified",
        });
      }
    }
    return NextResponse.json({ ok: true });
  }

  if (body?.action !== "edit") {
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  }

  const trackingId = String(body?.trackingId || body?.messageId || "").trim();
  const recipientEmail = String(body?.recipientEmail || "").trim();
  const cleanRecipient = recipientEmail
    .replace(/^.*<([^>]+)>.*$/, "$1")
    .trim()
    .toLowerCase();
  const recipientDomain = cleanRecipient.split("@")[1] || "";
  const subject = String(body?.subject || "").trim();
  const editedBody = String(body?.editedBody || "");

  if (!trackingId || !editedBody.trim()) {
    return NextResponse.json(
      { ok: false, error: "Message identifier and updated text are required." },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  let isOneBoxRecipient = false;
  if (isDatabaseConfigured()) {
    await ensureTrackingTables();
    if (cleanRecipient) {
      const oneboxCheck = await query<{ found: number }>(
        `SELECT 1 AS found FROM virtual_users WHERE LOWER(email) = $1
         UNION ALL
         SELECT 1 AS found FROM virtual_domains WHERE LOWER(name) = $2
         LIMIT 1`,
        [cleanRecipient, recipientDomain]
      ).catch(() => null);
      isOneBoxRecipient = Boolean(oneboxCheck?.rows[0]?.found);
    }

    await query(
      `INSERT INTO sent_mail_tracking (tracking_id, message_id, sender_email, recipient_email, subject, edited_body, edited_at, status, delivered_at)
       VALUES ($1, $1, $2, $3, $4, $5, NOW(), 'delivered', NOW())
       ON CONFLICT (tracking_id) DO UPDATE
       SET edited_body = EXCLUDED.edited_body,
           edited_at = NOW()`,
      [trackingId, session.email.toLowerCase(), cleanRecipient || recipientEmail, subject, editedBody]
    ).catch(() => null);

    trackingEventBus.emit("tracking:event", {
      senderEmail: session.email.toLowerCase(),
      recipientEmail: cleanRecipient || recipientEmail.toLowerCase(),
      trackingId,
      eventType: "delivered",
      status: "delivered",
      event: {
        eventId: `edit-${Date.now()}`,
        trackingId,
        eventType: "delivered",
        source: "onebox",
        classification: "human_unverified",
        occurredAt: nowIso,
        receivedAt: nowIso,
        metadata: { edited: true },
      },
      updatedFields: { editedBody, editedAt: nowIso },
    });
  }

  return NextResponse.json({
    ok: true,
    trackingId,
    editedBody,
    editedAt: nowIso,
    isOneBoxRecipient,
  });
}
