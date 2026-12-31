import { NextRequest, NextResponse } from "next/server";
import { validateAttachmentUpload } from "@/lib/validation/upload-safety";
import { requireApiSession } from "@/lib/services/api-key.service";
import {
  getUserPermissions,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";
import {
  auditHistoricalWhatsAppImages,
  checkWhatsAppAccount,
  connectWhatsApp,
  createWhatsAppProfile,
  disconnectWhatsApp,
  downloadWhatsAppMedia,
  forwardWhatsAppMessage,
  getHistoricalMediaRecoveryProgress,
  getWhatsAppState,
  getWhatsAppUnreadSummary,
  hasSavedWhatsAppSession,
  listWhatsAppProfiles,
  markWhatsAppChatRead,
  runHistoricalMediaRecovery,
  syncWhatsAppReadState,
  sendWhatsAppMedia,
  sendWhatsAppReaction,
  sendWhatsAppText,
  syncWhatsAppGroupParticipants,
  toggleArchiveWhatsAppChat,
  togglePinWhatsAppChat,
} from "@/lib/services/whatsapp.service";

function resolveWhatsAppUserKey(
  req: NextRequest,
  primaryEmail: string,
  profileId = "default"
): string {
  if (profileId !== "default") {
    return `${primaryEmail}::${profileId}`;
  }
  if (hasSavedWhatsAppSession(primaryEmail)) return primaryEmail;
  const linked = readAccountTokensCookie(req);
  for (const linkedEmail of Object.keys(linked)) {
    if (
      linkedEmail.toLowerCase() !== primaryEmail.toLowerCase() &&
      hasSavedWhatsAppSession(linkedEmail)
    ) {
      return linkedEmail;
    }
  }
  return primaryEmail;
}

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req, "whatsapp");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const perms = await getUserPermissions(session.email, session.role);
  if (!perms.allowWhatsapp) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp access is disabled for this account." },
      { status: 403 }
    );
  }
  const profileId = req.nextUrl.searchParams.get("profileId") || "default";
  const waUserKey = resolveWhatsAppUserKey(req, session.email, profileId);

  try {
    const downloadJid = req.nextUrl.searchParams.get("downloadJid");
    const messageId = req.nextUrl.searchParams.get("messageId");
    const allowThumb = req.nextUrl.searchParams.get("thumb") === "1";
    if (downloadJid && messageId) {
      const media = await downloadWhatsAppMedia(waUserKey, downloadJid, messageId, {
        allowThumbnailFallback: allowThumb,
      }).catch(() => null);
      if (!media) {
        return NextResponse.json(
          {
            ok: false,
            error: "Original media is unavailable for this message.",
            code: "ORIGINAL_UNAVAILABLE",
          },
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }
      return new NextResponse(new Uint8Array(media.buffer), {
        headers: {
          "Content-Type": media.mimeType,
          "Content-Length": String(media.buffer.length),
          "Content-Disposition": `inline; filename="${encodeURIComponent(media.fileName)}"`,
          "Cache-Control": media.isThumbnail ? "no-store" : "private, max-age=86400",
          ...(media.isThumbnail ? { "X-Wa-Is-Thumbnail": "1" } : {}),
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (req.nextUrl.searchParams.get("summary") === "1") {
      const summary = getWhatsAppUnreadSummary(waUserKey);
      if (summary.status === "disconnected" && hasSavedWhatsAppSession(waUserKey)) {
        void connectWhatsApp(waUserKey).catch(() => null);
      }
      return NextResponse.json({
        ok: true,
        ...summary,
      });
    }

    const profiles = listWhatsAppProfiles(session.email, waUserKey);

    const action = req.nextUrl.searchParams.get("action");
    if (action === "media-audit") {
      const { audit } = auditHistoricalWhatsAppImages(waUserKey);
      const progress = getHistoricalMediaRecoveryProgress(waUserKey);
      return NextResponse.json({ ok: true, audit, progress });
    }

    const jid = req.nextUrl.searchParams.get("jid");
    await syncWhatsAppGroupParticipants(waUserKey, jid);
    if (jid) {
      await markWhatsAppChatRead(waUserKey, jid);
    }
    let state = getWhatsAppState(waUserKey, jid);
    if (
      (state.status === "disconnected" || state.status === "qr") &&
      hasSavedWhatsAppSession(waUserKey)
    ) {
      await connectWhatsApp(waUserKey, undefined, state.status === "qr").catch(() => null);
      state = getWhatsAppState(waUserKey, jid);
    }
    return NextResponse.json({ ok: true, profileId, profiles, ...state });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "WhatsApp error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession(req, "whatsapp");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const perms = await getUserPermissions(session.email, session.role);
  if (!perms.allowWhatsapp) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp access is disabled for this account." },
      { status: 403 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const profileId = String(body?.profileId || "default");
  if (String(body?.action || "") === "create_profile") {
    return NextResponse.json({
      ok: true,
      profile: createWhatsAppProfile(session.email),
      profiles: listWhatsAppProfiles(session.email),
    });
  }
  const waUserKey = resolveWhatsAppUserKey(req, session.email, profileId);

  try {
    const action = String(body?.action || "");

    if (action === "connect") {
      await connectWhatsApp(waUserKey, undefined, Boolean(body?.force));
      for (let i = 0; i < 16; i++) {
        const st = getWhatsAppState(waUserKey);
        if (st.qrDataUrl || st.status === "connected" || st.lastError) {
          return NextResponse.json({
            ok: true,
            profileId,
            profiles: listWhatsAppProfiles(session.email, waUserKey),
            ...st,
          });
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return NextResponse.json({
        ok: true,
        profileId,
        profiles: listWhatsAppProfiles(session.email, waUserKey),
        ...getWhatsAppState(waUserKey),
      });
    }

    if (action === "sync_read") {
      await syncWhatsAppReadState(waUserKey);
      return NextResponse.json({
        ok: true,
        profileId,
        profiles: listWhatsAppProfiles(session.email, waUserKey),
        ...getWhatsAppState(waUserKey),
      });
    }

    if (action === "request_pairing_code") {
      const phone = String(body?.phone || "");
      await connectWhatsApp(waUserKey, phone);
      // Wait briefly for Baileys to emit the pairing code
      for (let i = 0; i < 30; i++) {
        const st = getWhatsAppState(waUserKey);
        if (st.pairingCode || st.status === "connected" || st.lastError) {
          return NextResponse.json({ ok: true, ...st });
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey) });
    }

    if (action === "disconnect") {
      await disconnectWhatsApp(waUserKey, false);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey) });
    }

    if (action === "logout") {
      await disconnectWhatsApp(waUserKey, true);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey) });
    }

    if (action === "check_number") {
      const phone = String(body?.phone || "");
      const check = await checkWhatsAppAccount(waUserKey, phone);
      return NextResponse.json({ ok: true, ...check });
    }

    if (action === "send_text") {
      const jid = String(body?.jid || "");
      const text = String(body?.text || "").trim();
      const quotedId = body?.quotedId ? String(body.quotedId) : undefined;
      if (!jid || !text) {
        return NextResponse.json(
          { ok: false, error: "Recipient and message text are required." },
          { status: 400 }
        );
      }
      await sendWhatsAppText(waUserKey, jid, text, quotedId);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey, jid) });
    }

    if (action === "send_media") {
      const jid = String(body?.jid || "");
      const base64 = String(body?.base64 || "");
      const mimeType = String(body?.mimeType || "application/octet-stream");
      const fileName = String(body?.fileName || "file");
      const caption = body?.caption ? String(body.caption) : undefined;
      if (!jid || !base64) {
        return NextResponse.json(
          { ok: false, error: "Recipient and file content are required." },
          { status: 400 }
        );
      }
      const check = validateAttachmentUpload({
        filename: fileName,
        content: base64,
        contentType: mimeType,
      });
      if (!check.ok) {
        return NextResponse.json(
          { ok: false, error: check.error },
          { status: 400 }
        );
      }
      await sendWhatsAppMedia(waUserKey, jid, {
        base64: check.content,
        mimeType: check.contentType,
        fileName: check.filename,
        caption,
      });
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey, jid) });
    }

    if (action === "react") {
      const jid = String(body?.jid || "");
      const messageId = String(body?.messageId || "");
      const emoji = String(body?.emoji || "");
      if (!jid || !messageId) {
        return NextResponse.json(
          { ok: false, error: "Missing reaction parameters." },
          { status: 400 }
        );
      }
      await sendWhatsAppReaction(waUserKey, jid, messageId, emoji);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey, jid) });
    }

    if (action === "pin_chat") {
      const jid = String(body?.jid || "");
      const pin = Boolean(body?.pin);
      if (!jid) {
        return NextResponse.json(
          { ok: false, error: "Chat JID is required." },
          { status: 400 }
        );
      }
      await togglePinWhatsAppChat(waUserKey, jid, pin);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey) });
    }

    if (action === "archive_chat") {
      const jid = String(body?.jid || "");
      const archive = Boolean(body?.archive);
      if (!jid) {
        return NextResponse.json(
          { ok: false, error: "Chat JID is required." },
          { status: 400 }
        );
      }
      await toggleArchiveWhatsAppChat(waUserKey, jid, archive);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey) });
    }

    if (action === "recover-media") {
      const progress = await runHistoricalMediaRecovery(waUserKey, {
        batchSize: Number(body?.batchSize) || 5,
        delayMs: Number(body?.delayMs) || 800,
        maxPerRun: Number(body?.maxPerRun) || 50,
      });
      const { audit } = auditHistoricalWhatsAppImages(waUserKey);
      return NextResponse.json({ ok: true, progress, audit });
    }

    if (action === "forward") {
      const fromJid = String(body?.fromJid || "");
      const messageId = String(body?.messageId || "");
      const toJid = String(body?.toJid || "");
      if (!fromJid || !messageId || !toJid) {
        return NextResponse.json(
          { ok: false, error: "Missing forward parameters." },
          { status: 400 }
        );
      }
      await forwardWhatsAppMessage(waUserKey, fromJid, messageId, toJid);
      return NextResponse.json({ ok: true, ...getWhatsAppState(waUserKey, toJid) });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[api/whatsapp POST]", err);
    const errObj = err as { message?: string; output?: { payload?: { message?: string } } } | null;
    const msg =
      err instanceof Error
        ? err.message
        : errObj?.message || errObj?.output?.payload?.message || (typeof err === "string" ? err : "WhatsApp connection error");
    const status = msg.toLowerCase().includes("reconnect") ? 503 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
