import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  processInboundReportMime,
  recordTrackingEvent,
} from "@/lib/services/tracking.service";

export async function POST(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "public", "dsn");
  if (limitRes) return limitRes;

  const session = getSessionFromRequest(req);
  const webhookSecret = process.env.ONEBOX_DSN_WEBHOOK_SECRET || "";
  const providedSecret = req.headers.get("x-onebox-dsn-secret") || "";

  const isAuthorizedAdmin = session?.role === "admin";
  const hasValidSecret = Boolean(webhookSecret && providedSecret === webhookSecret);
  if (!isAuthorizedAdmin && !hasValidSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/plain") || contentType.includes("message/rfc822")) {
    const rawMime = await req.text();
    const result = await processInboundReportMime(rawMime);
    return NextResponse.json({ ok: true, ...result });
  }

  const body = await req.json().catch(() => ({}));
  if (typeof body?.rawMime === "string" && body.rawMime.trim()) {
    const result = await processInboundReportMime(body.rawMime);
    return NextResponse.json({ ok: true, ...result });
  }

  const trackingId = String(body?.trackingId || "").trim();
  const recipientEmail = String(body?.recipientEmail || "").trim().toLowerCase();
  const statusRaw = String(body?.status || "").trim().toLowerCase();
  if (!trackingId || !recipientEmail) {
    return NextResponse.json(
      { ok: false, error: "trackingId and recipientEmail are required" },
      { status: 400 }
    );
  }

  const eventType =
    statusRaw === "bounced" || statusRaw === "failed" || statusRaw === "deferred"
      ? statusRaw
      : statusRaw === "read_receipt"
      ? "read_receipt"
      : "delivered";

  const ev = await recordTrackingEvent({
    trackingId,
    recipientEmail,
    eventType,
    source: eventType === "read_receipt" ? "mdn" : "dsn",
    classification: "system",
    metadata: {
      enhancedStatus: body?.enhancedStatus || undefined,
      diagnosticCode: body?.diagnosticCode || undefined,
      remoteMta: body?.remoteMta || undefined,
    },
  });

  return NextResponse.json({ ok: true, event: ev });
}
