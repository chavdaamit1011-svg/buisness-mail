import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { simpleParser } from "mailparser";
import { isDatabaseConfigured, query } from "../config/db";
import type { DeliveryStatusType, TrackingEventItem } from "@/app/types/mail";

export type EngagementClassification =
  | "human_unverified"
  | "automated"
  | "suspected_automated"
  | "unknown"
  | "system";

export type TrackingSource = "smtp" | "dsn" | "pixel" | "mdn" | "click" | "onebox";

export interface TrackingBroadcastPayload {
  senderEmail: string;
  recipientEmail?: string;
  trackingId: string;
  eventType: DeliveryStatusType;
  status: DeliveryStatusType;
  event: TrackingEventItem;
  updatedFields: Record<string, unknown>;
}

const globalForTracking = globalThis as unknown as {
  __oneboxTrackingBus?: EventEmitter;
  __oneboxTrackingSchemaReady?: boolean;
};

export const trackingEventBus: EventEmitter =
  globalForTracking.__oneboxTrackingBus ||
  (() => {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalForTracking.__oneboxTrackingBus = emitter;
    return emitter;
  })();

export function hashTrackingToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateTrackingToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString("base64url");
  return { token, tokenHash: hashTrackingToken(token) };
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function classifyUserAgent(uaRaw: string | null | undefined): EngagementClassification {
  const ua = (uaRaw || "").trim();
  if (!ua) return "unknown";

  if (
    /barracuda|proofpoint|mimecast|symantec|fireeye|safelinks|defender|atrack|urlscan|virustotal|headless|phantomjs|puppeteer|playwright|curl\/|wget\/|python-requests|go-http-client|bot\b|crawler|spider|scanner|slackbot|discordbot|twitterbot|linkedinbot|facebookexternalhit/i.test(
      ua
    )
  ) {
    return "automated";
  }

  if (/googleimageproxy|ggpht\.com|yahoo!?\s*mail|outlook|applemail|cfnetwork/i.test(ua)) {
    return "suspected_automated";
  }

  if (/mozilla\/5\.0|applewebkit|chrome\/|safari\/|firefox\/|edg\//i.test(ua)) {
    return "human_unverified";
  }

  return "unknown";
}

export async function ensureTrackingTables(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (globalForTracking.__oneboxTrackingSchemaReady) return;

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

  await query(`
    ALTER TABLE sent_mail_tracking
      ADD COLUMN IF NOT EXISTS internal_message_id TEXT,
      ADD COLUMN IF NOT EXISTS token_hash TEXT,
      ADD COLUMN IF NOT EXISTS smtp_response TEXT,
      ADD COLUMN IF NOT EXISTS dsn_status TEXT,
      ADD COLUMN IF NOT EXISTS bounce_reason TEXT,
      ADD COLUMN IF NOT EXISTS mdn_received_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS click_count INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS first_clicked_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_clicked_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_opened_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS open_classification TEXT,
      ADD COLUMN IF NOT EXISTS tracking_enabled BOOLEAN NOT NULL DEFAULT TRUE;
  `).catch(() => null);

  await query(`
    CREATE INDEX IF NOT EXISTS idx_sent_mail_tracking_sender_sent
      ON sent_mail_tracking (LOWER(sender_email), sent_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sent_mail_tracking_msgid
      ON sent_mail_tracking (message_id);
    CREATE INDEX IF NOT EXISTS idx_sent_mail_tracking_token_hash
      ON sent_mail_tracking (token_hash);
  `).catch(() => null);

  await query(`
    CREATE TABLE IF NOT EXISTS email_tracking_events (
      event_id TEXT PRIMARY KEY,
      tracking_id TEXT NOT NULL,
      message_id TEXT,
      recipient_email TEXT NOT NULL,
      event_type TEXT NOT NULL,
      source TEXT NOT NULL,
      classification TEXT NOT NULL DEFAULT 'system',
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE INDEX IF NOT EXISTS idx_email_tracking_events_tid
      ON email_tracking_events (tracking_id, received_at DESC);
  `).catch(() => null);

  await query(`
    CREATE TABLE IF NOT EXISTS email_link_tracking (
      link_id TEXT PRIMARY KEY,
      tracking_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      recipient_email TEXT NOT NULL,
      original_url TEXT NOT NULL,
      click_count INTEGER NOT NULL DEFAULT 0,
      first_clicked_at TIMESTAMPTZ,
      last_clicked_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_email_link_tracking_tid
      ON email_link_tracking (tracking_id);
  `).catch(() => null);

  await query(`
    CREATE TABLE IF NOT EXISTS email_delivery_reports (
      id SERIAL PRIMARY KEY,
      tracking_id TEXT,
      recipient_email TEXT NOT NULL,
      report_type TEXT NOT NULL,
      action TEXT,
      enhanced_status TEXT,
      diagnostic_code TEXT,
      remote_mta TEXT,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_email_delivery_reports_tid
      ON email_delivery_reports (tracking_id, received_at DESC);
  `).catch(() => null);

  globalForTracking.__oneboxTrackingSchemaReady = true;
}

const STATUS_PRIORITY: Record<string, number> = {
  queued: 1,
  sending: 2,
  sent: 3,
  delivered: 4,
  deferred: 4,
  opened: 5,
  read: 5,
  clicked: 6,
  read_receipt: 7,
  bounced: 8,
  failed: 8,
};

export async function recordTrackingEvent(params: {
  trackingId: string;
  senderEmail?: string;
  messageId?: string | null;
  recipientEmail: string;
  eventType: DeliveryStatusType;
  source: TrackingSource;
  classification?: EngagementClassification;
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
}): Promise<TrackingEventItem | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureTrackingTables();

  const eventId = crypto.randomUUID();
  const occurredAt = params.occurredAt || new Date();
  const receivedAt = new Date();
  const classification = params.classification || "system";

  await query(
    `INSERT INTO email_tracking_events
       (event_id, tracking_id, message_id, recipient_email, event_type, source, classification, occurred_at, received_at, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      eventId,
      params.trackingId,
      params.messageId || null,
      params.recipientEmail.toLowerCase(),
      params.eventType,
      params.source,
      classification,
      occurredAt.toISOString(),
      receivedAt.toISOString(),
      JSON.stringify(params.metadata || {}),
    ]
  ).catch(() => null);

  const curRes = await query<{
    sender_email: string;
    status: string;
  }>(
    `SELECT LOWER(sender_email) AS sender_email, status
     FROM sent_mail_tracking WHERE tracking_id = $1 LIMIT 1`,
    [params.trackingId]
  ).catch(() => null);

  const cur = curRes?.rows[0];
  const senderEmail = params.senderEmail?.toLowerCase() || cur?.sender_email || "";
  const currentPriority = STATUS_PRIORITY[cur?.status || "sent"] || 0;
  const nextPriority = STATUS_PRIORITY[params.eventType] || 0;
  const nextStatus: DeliveryStatusType =
    nextPriority >= currentPriority
      ? params.eventType
      : ((cur?.status as DeliveryStatusType) || params.eventType);

  const updatedFields: Record<string, unknown> = { status: nextStatus };

  if (params.eventType === "delivered") {
    await query(
      `UPDATE sent_mail_tracking
       SET status = $2, delivered_at = COALESCE(delivered_at, $3), smtp_response = COALESCE($4, smtp_response)
       WHERE tracking_id = $1`,
      [
        params.trackingId,
        nextStatus,
        occurredAt.toISOString(),
        typeof params.metadata?.smtpResponse === "string"
          ? params.metadata.smtpResponse
          : null,
      ]
    ).catch(() => null);
    updatedFields.deliveredAt = occurredAt.toISOString();
  } else if (params.eventType === "opened" || params.eventType === "read") {
    await query(
      `UPDATE sent_mail_tracking
       SET status = $2,
           read_at = COALESCE(read_at, $3),
           last_opened_at = $3,
           read_count = read_count + 1,
           open_classification = COALESCE($4, open_classification)
       WHERE tracking_id = $1`,
      [params.trackingId, nextStatus, occurredAt.toISOString(), classification]
    ).catch(() => null);
    updatedFields.openedAt = occurredAt.toISOString();
    updatedFields.openClassification = classification;
  } else if (params.eventType === "clicked") {
    await query(
      `UPDATE sent_mail_tracking
       SET status = $2,
           click_count = click_count + 1,
           first_clicked_at = COALESCE(first_clicked_at, $3),
           last_clicked_at = $3
       WHERE tracking_id = $1`,
      [params.trackingId, nextStatus, occurredAt.toISOString()]
    ).catch(() => null);
    updatedFields.lastClickedAt = occurredAt.toISOString();
  } else if (params.eventType === "read_receipt") {
    await query(
      `UPDATE sent_mail_tracking
       SET status = $2,
           mdn_received_at = COALESCE(mdn_received_at, $3)
       WHERE tracking_id = $1`,
      [params.trackingId, nextStatus, occurredAt.toISOString()]
    ).catch(() => null);
    updatedFields.mdnReceivedAt = occurredAt.toISOString();
  } else if (
    params.eventType === "bounced" ||
    params.eventType === "deferred" ||
    params.eventType === "failed"
  ) {
    const reason =
      typeof params.metadata?.diagnosticCode === "string"
        ? params.metadata.diagnosticCode
        : typeof params.metadata?.error === "string"
        ? params.metadata.error
        : null;
    await query(
      `UPDATE sent_mail_tracking
       SET status = $2,
           dsn_status = COALESCE($3, dsn_status),
           bounce_reason = COALESCE($4, bounce_reason)
       WHERE tracking_id = $1`,
      [
        params.trackingId,
        nextStatus,
        typeof params.metadata?.enhancedStatus === "string"
          ? params.metadata.enhancedStatus
          : null,
        reason,
      ]
    ).catch(() => null);
    if (reason) updatedFields.bounceReason = reason;
  }

  const eventItem: TrackingEventItem = {
    eventId,
    trackingId: params.trackingId,
    eventType: params.eventType,
    source: params.source,
    classification,
    occurredAt: occurredAt.toISOString(),
    receivedAt: receivedAt.toISOString(),
    metadata: params.metadata,
  };

  if (senderEmail) {
    const broadcast: TrackingBroadcastPayload = {
      senderEmail,
      trackingId: params.trackingId,
      eventType: params.eventType,
      status: nextStatus,
      event: eventItem,
      updatedFields,
    };
    trackingEventBus.emit("tracking:event", broadcast);
  }

  return eventItem;
}

export async function processInboundReportMime(rawMime: Buffer | string): Promise<{
  processed: boolean;
  reportType?: "dsn" | "mdn";
  trackingId?: string;
}> {
  if (!isDatabaseConfigured()) return { processed: false };
  await ensureTrackingTables();

  const parsed = await simpleParser(rawMime);
  const contentType = (parsed.headers.get("content-type")?.toString() || "").toLowerCase();
  const rawStr = typeof rawMime === "string" ? rawMime : rawMime.toString("utf8");

  const isDsn =
    contentType.includes("delivery-status") ||
    /Content-Type:\s*message\/delivery-status/i.test(rawStr);
  const isMdn =
    contentType.includes("disposition-notification") ||
    /Content-Type:\s*message\/disposition-notification/i.test(rawStr);

  if (!isDsn && !isMdn) return { processed: false };

  const extractField = (name: string): string => {
    const re = new RegExp(`^${name}:\\s*(.+)$`, "im");
    return rawStr.match(re)?.[1]?.trim() || "";
  };

  const originalEnvId = extractField("Original-Envelope-Id");
  const originalMsgId = extractField("Original-Message-ID");
  const finalRecipientRaw = extractField("Final-Recipient");
  const finalRecipient = finalRecipientRaw.replace(/^rfc822;\s*/i, "").trim().toLowerCase();
  const action = extractField("Action").toLowerCase();
  const enhancedStatus = extractField("Status");
  const diagnosticCode = extractField("Diagnostic-Code");
  const remoteMta = extractField("Remote-MTA").replace(/^dns;\s*/i, "").trim();
  const disposition = extractField("Disposition").toLowerCase();

  let trackingRow: { tracking_id: string; sender_email: string; recipient_email: string } | undefined;

  if (originalEnvId) {
    const r = await query<{ tracking_id: string; sender_email: string; recipient_email: string }>(
      `SELECT tracking_id, sender_email, recipient_email FROM sent_mail_tracking WHERE tracking_id = $1 LIMIT 1`,
      [originalEnvId]
    ).catch(() => null);
    trackingRow = r?.rows[0];
  }

  if (!trackingRow && originalMsgId) {
    const r = await query<{ tracking_id: string; sender_email: string; recipient_email: string }>(
      `SELECT tracking_id, sender_email, recipient_email FROM sent_mail_tracking WHERE message_id = $1 LIMIT 1`,
      [originalMsgId]
    ).catch(() => null);
    trackingRow = r?.rows[0];
  }

  if (!trackingRow && finalRecipient) {
    const r = await query<{ tracking_id: string; sender_email: string; recipient_email: string }>(
      `SELECT tracking_id, sender_email, recipient_email
       FROM sent_mail_tracking
       WHERE LOWER(recipient_email) = $1
       ORDER BY sent_at DESC LIMIT 1`,
      [finalRecipient]
    ).catch(() => null);
    trackingRow = r?.rows[0];
  }

  if (!trackingRow) return { processed: false };

  const reportType: "dsn" | "mdn" = isMdn ? "mdn" : "dsn";

  await query(
    `INSERT INTO email_delivery_reports
       (tracking_id, recipient_email, report_type, action, enhanced_status, diagnostic_code, remote_mta)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      trackingRow.tracking_id,
      finalRecipient || trackingRow.recipient_email,
      reportType,
      action || disposition || null,
      enhancedStatus || null,
      diagnosticCode || null,
      remoteMta || null,
    ]
  ).catch(() => null);

  let eventType: DeliveryStatusType = "delivered";
  if (reportType === "mdn") {
    eventType = disposition.includes("denied") ? "delivered" : "read_receipt";
  } else if (action === "failed" || enhancedStatus.startsWith("5.")) {
    eventType = "bounced";
  } else if (action === "delayed" || enhancedStatus.startsWith("4.")) {
    eventType = "deferred";
  } else if (action === "delivered" || enhancedStatus.startsWith("2.")) {
    eventType = "delivered";
  }

  await recordTrackingEvent({
    trackingId: trackingRow.tracking_id,
    senderEmail: trackingRow.sender_email,
    recipientEmail: finalRecipient || trackingRow.recipient_email,
    eventType,
    source: reportType,
    classification: reportType === "mdn" ? "human_unverified" : "system",
    metadata: {
      action,
      enhancedStatus,
      diagnosticCode,
      remoteMta,
      disposition,
    },
  });

  return {
    processed: true,
    reportType,
    trackingId: trackingRow.tracking_id,
  };
}
