import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import {
  classifyUserAgent,
  ensureTrackingTables,
  hashTrackingToken,
  isSafeHttpUrl,
  recordTrackingEvent,
} from "@/lib/services/tracking.service";

export async function GET(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "public", "click");
  if (limitRes) return limitRes;

  const rawToken = req.nextUrl.searchParams.get("t")?.trim() || "";
  if (!rawToken) {
    return NextResponse.json({ ok: false, error: "Missing link token" }, { status: 400 });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Tracking store unavailable" }, { status: 503 });
  }

  await ensureTrackingTables();
  const tokenHash = hashTrackingToken(rawToken);
  const linkRes = await query<{
    link_id: string;
    tracking_id: string;
    recipient_email: string;
    original_url: string;
  }>(
    `SELECT link_id, tracking_id, recipient_email, original_url
     FROM email_link_tracking
     WHERE token_hash = $1
     LIMIT 1`,
    [tokenHash]
  ).catch(() => null);

  const link = linkRes?.rows[0];
  if (!link || !isSafeHttpUrl(link.original_url)) {
    return NextResponse.json({ ok: false, error: "Invalid or expired link" }, { status: 404 });
  }

  const ua = req.headers.get("user-agent") || "";
  const classification = classifyUserAgent(ua);

  await query(
    `UPDATE email_link_tracking
     SET click_count = click_count + 1,
         first_clicked_at = COALESCE(first_clicked_at, NOW()),
         last_clicked_at = NOW()
     WHERE link_id = $1`,
    [link.link_id]
  ).catch(() => null);

  await recordTrackingEvent({
    trackingId: link.tracking_id,
    recipientEmail: link.recipient_email,
    eventType: "clicked",
    source: "click",
    classification,
    metadata: {
      linkId: link.link_id,
      url: link.original_url,
      userAgent: ua.slice(0, 180),
    },
  });

  return NextResponse.redirect(link.original_url, { status: 302 });
}
