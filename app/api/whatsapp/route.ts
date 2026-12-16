import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  connectWhatsApp,
  disconnectWhatsApp,
  downloadWhatsAppMedia,
  forwardWhatsAppMessage,
  getWhatsAppState,
  getWhatsAppUnreadSummary,
  hasSavedWhatsAppSession,
  markWhatsAppChatRead,
  sendWhatsAppMedia,
  sendWhatsAppReaction,
  sendWhatsAppText,
  startNewWhatsAppChat,
  toggleArchiveWhatsAppChat,
  togglePinWhatsAppChat,
} from "@/lib/services/whatsapp.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const downloadJid = req.nextUrl.searchParams.get("downloadJid");
    const messageId = req.nextUrl.searchParams.get("messageId");
    if (downloadJid && messageId) {
      const media = await downloadWhatsAppMedia(session.email, downloadJid, messageId).catch(
        () => null
      );
      if (!media) {
        return NextResponse.json({ ok: false, error: "Media not found" }, { status: 404 });
      }
      return new NextResponse(new Uint8Array(media.buffer), {
        headers: {
          "Content-Type": media.mimeType,
          "Content-Disposition": `inline; filename="${encodeURIComponent(media.fileName)}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (req.nextUrl.searchParams.get("summary") === "1") {
      return NextResponse.json({
        ok: true,
        ...getWhatsAppUnreadSummary(session.email),
      });
    }

    const jid = req.nextUrl.searchParams.get("jid");
    if (jid) {
      await markWhatsAppChatRead(session.email, jid);
    }
    let state = getWhatsAppState(session.email, jid);
    if (state.status === "disconnected" && hasSavedWhatsAppSession(session.email)) {
      await connectWhatsApp(session.email).catch(() => null);
      state = getWhatsAppState(session.email, jid);
    }
    return NextResponse.json({ ok: true, ...state });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "WhatsApp error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "connect") {
      await connectWhatsApp(session.email, undefined, Boolean(body?.force));
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
    }

    if (action === "request_pairing_code") {
      const phone = String(body?.phone || "");
      await connectWhatsApp(session.email, phone);
      // Wait briefly for Baileys to emit the pairing code
      for (let i = 0; i < 30; i++) {
        const st = getWhatsAppState(session.email);
        if (st.pairingCode || st.status === "connected" || st.lastError) {
          return NextResponse.json({ ok: true, ...st });
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
    }

    if (action === "disconnect") {
      await disconnectWhatsApp(session.email, false);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
    }

    if (action === "logout") {
      await disconnectWhatsApp(session.email, true);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
    }

    if (action === "start_chat") {
      const chat = startNewWhatsAppChat(session.email, String(body?.phone || ""));
      return NextResponse.json({ ok: true, chat });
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
      await sendWhatsAppText(session.email, jid, text, quotedId);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email, jid) });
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
      await sendWhatsAppMedia(session.email, jid, {
        base64,
        mimeType,
        fileName,
        caption,
      });
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email, jid) });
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
      await sendWhatsAppReaction(session.email, jid, messageId, emoji);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email, jid) });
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
      await togglePinWhatsAppChat(session.email, jid, pin);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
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
      await toggleArchiveWhatsAppChat(session.email, jid, archive);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email) });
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
      await forwardWhatsAppMessage(session.email, fromJid, messageId, toJid);
      return NextResponse.json({ ok: true, ...getWhatsAppState(session.email, toJid) });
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
