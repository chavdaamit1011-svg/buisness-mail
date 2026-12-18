import { NextRequest } from "next/server";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";
import {
  trackingEventBus,
  type TrackingBroadcastPayload,
} from "@/lib/services/tracking.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return new Response("Unauthorized", { status: 401 });
  }

  const linkedTokens = readAccountTokensCookie(req);
  const authorizedEmails = new Set(
    [
      session.email.toLowerCase(),
      ...Object.keys(linkedTokens).map((e) => e.trim().toLowerCase()),
    ].filter(Boolean)
  );

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendEvent = (eventName: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream closed
        }
      };

      sendEvent("connected", {
        ok: true,
        accounts: Array.from(authorizedEmails),
        ts: new Date().toISOString(),
      });

      const onTrackingEvent = (payload: TrackingBroadcastPayload) => {
        const matchSender = authorizedEmails.has(payload.senderEmail.toLowerCase());
        const matchRecipient =
          payload.recipientEmail &&
          authorizedEmails.has(payload.recipientEmail.toLowerCase());
        if (!matchSender && !matchRecipient) return;
        sendEvent("tracking:updated", payload);
      };

      trackingEventBus.on("tracking:event", onTrackingEvent);

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive\n\n`));
        } catch {
          // Stream closed
        }
      }, 25000);

      cleanup = () => {
        clearInterval(keepAlive);
        trackingEventBus.off("tracking:event", onTrackingEvent);
      };

      req.signal.addEventListener("abort", () => {
        cleanup?.();
        try {
          controller.close();
        } catch {
          // Ignore
        }
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
